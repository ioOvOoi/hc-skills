import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// 只在测试子进程中替换 hc，捕获完整命令序列，不接触用户终端。
function fakeHc() {
  const { appendFileSync, writeFileSync } = process.getBuiltinModule('fs');
  const child = process.getBuiltinModule('child_process');
  child.execFile = (_, args, options, cb) => {
    appendFileSync(process.env.TRACE, JSON.stringify(args) + '\n');
    const mode = process.env.SCENARIO;
    if (args[0] === 'run' && mode === 'collision') return cb({code:1}, '', 'name exists');
    if (args[0] === 'send' && mode !== 'stale') {
      const path = args.at(-1).split('写入文件 ')[1].split('（UTF-8')[0];
      writeFileSync(path, mode === 'empty' ? '  ' : '新报告');
    }
    const reply = args[0] === 'run' ? {address:'t123'} :
      mode === 'exit' ? {ended:true, reason:'exited', exit_code:1} :
      {ended:true, reason:'status', status:'idle', exit_code:null};
    cb(null, JSON.stringify(reply), '');
  };
  process.getBuiltinModule('module').syncBuiltinESMExports();
}

for (const [mode, stage] of Object.entries({collision:'run', exit:'run-exit', empty:'no-report', stale:'no-report', success:'done'})) {
  test('派发器 ' + mode, t => {
    const dir = mkdtempSync(join(tmpdir(), 'hc-unit-'));
    t.after(() => rmSync(dir, {recursive:true, force:true}));
    const trace = join(dir,'trace'), jobs = join(dir,'jobs.json'), map = join(dir,'map.json');
    writeFileSync(map,'{}');
    writeFileSync(join(dir,'t123.md'),'旧报告');
    writeFileSync(jobs, JSON.stringify([{name:'sample',brief:'写报告'}]));
    const preload = 'data:text/javascript,' + encodeURIComponent('(' + fakeHc.toString() + ')()');
    const cli = fileURLToPath(new URL('../skills/hc-pi/scripts/hc-pi.mjs', import.meta.url));
    const r = spawnSync(process.execPath, ['--import', preload, cli, 'fanout',jobs,'--out',dir,'--parent','root'], {
      encoding:'utf8', env:{...process.env, HC_PI_PROFILES:map, TRACE:trace, SCENARIO:mode}, timeout:10000,
    });
    assert.equal(r.status, mode === 'success' ? 0 : 1, r.stderr);
    assert.equal(JSON.parse(r.stdout).results[0].stage, stage);
    const calls = readFileSync(trace,'utf8').trim().split('\n').map(line => JSON.parse(line));
    const cleanup = calls.filter(([cmd]) => ['kill','rm'].includes(cmd));
    assert.deepEqual(cleanup, mode === 'collision' ? [] : mode === 'exit' ? [['rm','t123']] : [['kill','t123'],['rm','t123']]);
  });
}
