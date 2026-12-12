import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 用假脚本替换 hc-pi / hc-cli，只验证 dispatch 的参数拼装和结果归一，
// 不接触真实 hc 终端。
const fakeDir = mkdtempSync(join(tmpdir(), 'hc-dispatch-unit-'));
const piFake = join(fakeDir, 'fake-pi.mjs');
const cliFake = join(fakeDir, 'fake-cli.mjs');

writeFileSync(piFake, `
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const args = process.argv.slice(2);
appendFileSync(process.env.TRACE, JSON.stringify({ script: 'pi', args }) + '\\n');
const out = args[args.indexOf('--out') + 1];
const jobs = JSON.parse(readFileSync(args[1], 'utf8'));
appendFileSync(process.env.TRACE, JSON.stringify({ jobs }) + '\\n');
const mode = process.env.SCENARIO;
if (mode === 'garbage') { process.stdout.write('not-json'); process.exit(0); }
if (mode === 'invalid') { process.stdout.write(JSON.stringify({ ok: false, stage: 'invalid-jobs', detail: 'bad' })); process.exit(1); }
if (mode === 'spawnfail') {
  process.stdout.write(JSON.stringify({ ok: false, results: [{ name: jobs[0].name, ok: false, stage: 'ready', detail: '未就绪', terminal: 't9' }] }));
  process.exit(1);
}
const report = join(out, 'pi-report.md');
if (mode === 'success') writeFileSync(report, 'pi 报告正文');
if (mode === 'empty') writeFileSync(report, '  \\n');
const target = mode === 'success' || mode === 'empty' ? report : join(out, 'missing-report.md');
process.stdout.write(JSON.stringify({ ok: true, results: [{ name: jobs[0].name, ok: true, stage: 'done', report: target, terminal: 't-pi' }] }));
`, 'utf8');

writeFileSync(cliFake, `
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const args = process.argv.slice(2);
appendFileSync(process.env.TRACE, JSON.stringify({ script: 'cli', args }) + '\\n');
const out = args[args.indexOf('--out') + 1];
const name = args[2];
const report = join(out, name + '.md');
const mode = process.env.SCENARIO;
if (mode === 'ext-garbage') { process.stdout.write('oops'); process.exit(0); }
if (mode === 'ext-success') writeFileSync(report, '外部报告');
if (mode === 'ext-empty') writeFileSync(report, '   \\n');
const ok = mode !== 'ext-exit';
const result = { ok, stage: ok ? 'done' : 'exit-error', name, report, exitCode: ok ? 0 : 1 };
if (mode === 'ext-success') { result.reportExists = true; result.content = '外部报告'; }
if (mode === 'ext-empty') { result.reportExists = true; result.content = '   \\n'; }
if (mode === 'ext-exit') { result.reportExists = false; result.tail = 'Error: 429'; }
process.stdout.write(JSON.stringify(result));
process.exit(ok ? 0 : 1);
`, 'utf8');

// dispatch 在导入时读取脚本覆盖路径，必须先设环境变量再动态导入。
process.env.HC_PI_SCRIPT = piFake;
process.env.HC_CLI_SCRIPT = cliFake;
const { dispatch, validateJobs } = await import('../skills/hc-pi/scripts/dispatch.mjs');

after(() => rmSync(fakeDir, { recursive: true, force: true }));

let seq = 0;
function freshDir() {
  seq += 1;
  const dir = mkdtempSync(join(tmpdir(), `hc-dispatch-case-${seq}-`));
  process.env.TRACE = join(dir, 'trace.log');
  return dir;
}

function calls(dir) {
  const file = join(dir, 'trace.log');
  return existsSync(file)
    ? readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
    : [];
}

test('pi 请求不能省略角色绕过白名单',()=>{
  assert.throws(()=>validateJobs([{...baseJob,profile:undefined}],basePolicy),/profile/);
});
const basePolicy = { backends: ['pi', 'agy', 'codex', 'gemini', 'cursor-agent'], profiles: ['coder', 'reviewer'], maxWorkers: 4 };
const baseJob = { name: 'sample', backend: 'pi', profile: 'coder', brief: '写报告' };

// ---------- validateJobs ----------

test('validateJobs 通过合法任务并原样返回', () => {
  const jobs = [baseJob, { name: 'ext', backend: 'agy', brief: '只读调查' }];
  assert.equal(validateJobs(jobs, basePolicy), jobs);
});

test('validateJobs 拒绝未知后端与白名单外后端', () => {
  assert.throws(() => validateJobs([{ ...baseJob, backend: 'nope' }], basePolicy), /未知/);
  assert.throws(() => validateJobs([{ ...baseJob, backend: 'codex' }], { ...basePolicy, backends: ['pi'] }), /不在白名单/);
});

test('validateJobs 拒绝 steward profile，即使 policy 放行也不行', () => {
  assert.throws(
    () => validateJobs([{ ...baseJob, profile: 'steward' }], { ...basePolicy, profiles: ['steward'] }),
    /steward/,
  );
  assert.throws(() => validateJobs([baseJob], { ...basePolicy, profiles: ['steward'] }), /steward/);
});

test('validateJobs 拒绝额外字段', () => {
  assert.throws(() => validateJobs([{ ...baseJob, dependsOn: ['x'] }], basePolicy), /不允许的字段: dependsOn/);
  assert.throws(() => validateJobs([{ ...baseJob, cwd: 'C:/tmp' }], basePolicy), /不允许的字段: cwd/);
});

test('validateJobs 拒绝重复名（忽略大小写与首尾空格）', () => {
  assert.throws(
    () => validateJobs([baseJob, { ...baseJob, name: ' Sample ' }], basePolicy),
    /重复/,
  );
});

test('validateJobs 拒绝路径逃逸的名字与 profile', () => {
  for (const name of ['../evil', 'a/b', 'a\\b', 'C:\\tmp', '~/x']) {
    assert.throws(() => validateJobs([{ ...baseJob, name }], basePolicy), /路径逃逸/, name);
  }
  assert.throws(() => validateJobs([{ ...baseJob, profile: '../agents/x' }], basePolicy), /路径逃逸/);
});

test('validateJobs 拒绝超额任务与非法 policy', () => {
  assert.throws(
    () => validateJobs([baseJob, { ...baseJob, name: 'a' }, { ...baseJob, name: 'b' }], { ...basePolicy, maxWorkers: 2 }),
    /超过 maxWorkers/,
  );
  assert.throws(() => validateJobs([], basePolicy), /非空数组/);
  assert.throws(() => validateJobs([baseJob], { ...basePolicy, maxWorkers: 0 }), /maxWorkers/);
  assert.throws(() => validateJobs([baseJob], { ...basePolicy, backends: ['pi', 'unknown'] }), /未知后端/);
  assert.throws(() => validateJobs([baseJob], undefined), /policy/);
  assert.throws(() => validateJobs([baseJob], { ...basePolicy, profiles: [''] }), /空项/);
});

test('validateJobs 拒绝缺失 brief 与缺失必填字段', () => {
  assert.throws(() => validateJobs([{ ...baseJob, brief: '  ' }], basePolicy), /brief/);
  assert.throws(() => validateJobs([{ backend: 'pi', brief: 'y' }], basePolicy), /name 不能为空/);
  assert.throws(() => validateJobs([{ name: 'x', brief: 'y' }], basePolicy), /backend 不能为空/);
});

// ---------- dispatch：pi ----------

test('dispatch pi 成功时返回正文并从 jobs 文件透传 model/profile', async () => {
  const dir = freshDir();
  process.env.SCENARIO = 'success';
  const r = await dispatch(baseJob, { out: dir, timeout: 42, model: 'gpt-x', cwd: process.cwd() });
  assert.equal(r.ok, true);
  assert.equal(r.stage, 'done');
  assert.equal(r.content, 'pi 报告正文');
  assert.equal(r.terminal, 't-pi');
  assert.equal(existsSync(r.report), true);

  const [call, jobLine] = calls(dir);
  assert.equal(call.script, 'pi');
  assert.equal(call.args[0], 'fanout');
  assert.equal(call.args[2], '--max');
  assert.equal(call.args[3], '1');
  assert.equal(call.args[call.args.indexOf('--out') + 1], dir);
  assert.equal(call.args[call.args.indexOf('--timeout') + 1], '42');
  assert.equal(call.args[call.args.indexOf('--cwd') + 1], process.cwd());
  assert.deepEqual(jobLine.jobs[0], { name: 'sample', brief: '写报告', profile: 'coder', model: 'gpt-x' });
});

test('dispatch pi 不把 backend 塞进 jobs 文件', async () => {
  const dir = freshDir();
  process.env.SCENARIO = 'success';
  await dispatch(baseJob, { out: dir });
  const jobLine = calls(dir)[1];
  assert.equal('backend' in jobLine.jobs[0], false);
});

test('dispatch pi 子脚本报成功但报告缺失时判 no-report', async () => {
  const dir = freshDir();
  process.env.SCENARIO = 'noreport';
  const r = await dispatch(baseJob, { out: dir });
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'no-report');
  assert.equal(r.content, undefined);
});

test('dispatch pi 空白报告不算成功', async () => {
  const dir = freshDir();
  process.env.SCENARIO = 'empty';
  const r = await dispatch(baseJob, { out: dir });
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'no-report');
});

test('dispatch pi 启动失败保留阶段与终端', async () => {
  const dir = freshDir();
  process.env.SCENARIO = 'spawnfail';
  const r = await dispatch(baseJob, { out: dir });
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'ready');
  assert.equal(r.terminal, 't9');
  assert.match(r.detail, /未就绪/);
});

test('dispatch pi 顶层校验失败与非法 JSON 都归为失败', async () => {
  const dir = freshDir();
  process.env.SCENARIO = 'invalid';
  let r = await dispatch(baseJob, { out: dir });
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'invalid-jobs');
  assert.equal(r.detail, 'bad');

  process.env.SCENARIO = 'garbage';
  r = await dispatch(baseJob, { out: dir });
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'error');
});

// ---------- dispatch：外部只读 ----------

test('dispatch 外部后端只读运行，报告非空才算成功', async () => {
  const dir = freshDir();
  process.env.SCENARIO = 'ext-success';
  const job = { name: 'research', backend: 'agy', brief: '调查' };
  const r = await dispatch(job, { out: dir, timeout: 7, model: 'ignored-model', cwd: process.cwd() });
  assert.equal(r.ok, true);
  assert.equal(r.stage, 'done');
  assert.equal(r.content, '外部报告');
  assert.match(r.terminal, /^agy-research-[0-9a-f]{8}$/);

  const [call] = calls(dir);
  assert.equal(call.script, 'cli');
  assert.deepEqual(call.args.slice(0, 4), ['run', 'agy', r.terminal, '调查']);
  assert.equal(call.args.includes('--write'), false);
  assert.equal(call.args.includes('--model'), false);
  assert.equal(call.args[call.args.indexOf('--timeout') + 1], '7');
  assert.equal(call.args[call.args.indexOf('--cwd') + 1], process.cwd());
});

test('dispatch 外部只读没写出报告时判 no-report', async () => {
  const dir = freshDir();
  process.env.SCENARIO = 'ext-noreport';
  const r = await dispatch({ name: 'research', backend: 'gemini', brief: '调查' }, { out: dir });
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'no-report');
  assert.match(r.detail, /没有写出报告|空或缺失/);
});

test('dispatch 外部空白报告不算成功', async () => {
  const dir = freshDir();
  process.env.SCENARIO = 'ext-empty';
  const r = await dispatch({ name: 'research', backend: 'codex', brief: '调查' }, { out: dir });
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'no-report');
});

test('dispatch 外部非零退出保留阶段与终端摘录', async () => {
  const dir = freshDir();
  process.env.SCENARIO = 'ext-exit';
  const r = await dispatch({ name: 'research', backend: 'cursor-agent', brief: '调查' }, { out: dir });
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'exit-error');
  assert.match(r.detail, /429/);
});

// ---------- dispatch：输入校验 ----------

test('dispatch 拒绝未知后端且不启动子进程', async () => {
  const dir = freshDir();
  const r = await dispatch({ ...baseJob, backend: 'steward' }, { out: dir });
  assert.equal(r.ok, false);
  assert.equal(r.stage, 'unknown-backend');
  assert.equal(existsSync(join(dir, 'trace.log')), false);
});

test('dispatch 拒绝非法名字、空 brief 与 steward profile', async () => {
  const dir = freshDir();
  let r = await dispatch({ ...baseJob, name: '../x' }, { out: dir });
  assert.equal(r.stage, 'invalid-job');
  r = await dispatch({ ...baseJob, brief: '   ' }, { out: dir });
  assert.equal(r.stage, 'invalid-job');
  r = await dispatch({ ...baseJob, profile: 'steward' }, { out: dir });
  assert.equal(r.stage, 'invalid-job');
});
