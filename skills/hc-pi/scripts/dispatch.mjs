#!/usr/bin/env node
// 单份子任务派发：把一个 job 交给 pi 或只读外部 CLI，返回统一结果。
// 多任务的并发与依赖由 schedule.mjs 负责，这里只处理「一票」，避免两套并发逻辑。
// pi 复用 hc-pi fanout（spawn → send → wait → 收报告 → 回收），
// 外部 CLI 复用 hc-cli run，并固定只读：不传 --write，也不传 --model。
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
// 测试或独立安装需要替换脚本位置；默认取仓库内相邻脚本。
const HC_PI = process.env.HC_PI_SCRIPT || join(HERE, "hc-pi.mjs");
const HC_CLI =
  process.env.HC_CLI_SCRIPT ||
  resolve(HERE, "..", "..", "hc-cli", "scripts", "hc-cli.mjs");

const KNOWN_BACKENDS = ["pi", "agy", "codex", "gemini", "cursor-agent"];
// 任务结构必须可枚举：只允许这四项，防止悄悄塞入依赖、路径或调度开关。
const JOB_FIELDS = new Set(["name", "backend", "profile", "brief"]);
const STEWARD = "steward";

// 名字会进入终端名和报告文件名，先禁掉能跳目录的写法；正式清洗仍由两个脚本负责。
function assertSafe(label, value) {
  if (typeof value !== "string" || !value.trim()) throw Error(`${label} 不能为空`);
  if (value.length > 64) throw Error(`${label} 过长（最多 64 字符）`);
  if (/[\\/\0\r\n]/.test(value) || value.includes("..") || value.startsWith("~") || /^[a-zA-Z]:/.test(value)) {
    throw Error(`${label} 含路径逃逸: ${value}`);
  }
}

// 与 hc-pi 保持一致的收敛规则：只留字母、数字、点、下划线、连字符。
function sanitizeName(s) {
  const cleaned = String(s)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/[-.]{2,}/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .replace(/[^a-z0-9]+$/, "");
  return cleaned || "task";
}

function seconds(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

// 外层超时比子脚本多留两分钟，让子脚本先按自己的 --timeout 收尾并报出阶段。
function runScript(script, args, timeoutSec) {
  return new Promise((done) => {
    execFile(
      process.execPath,
      [script, ...args],
      { maxBuffer: 16 << 20, windowsHide: true, timeout: (timeoutSec + 120) * 1000 },
      (err, stdout, stderr) => {
        let data = null;
        try { data = JSON.parse(stdout); } catch { /* 非 JSON 输出按失败处理，保留原文 */ }
        done({
          code: err ? (typeof err.code === "number" ? err.code : 1) : 0,
          killed: Boolean(err?.killed),
          stdout,
          stderr,
          data,
        });
      },
    );
  });
}

function failure(stage, detail, extra = {}) {
  return { ok: false, stage, content: undefined, report: undefined, terminal: undefined, ...(detail ? { detail } : {}), ...extra };
}

function body(content) {
  return typeof content === "string" && content.trim() ? content : "";
}

// 统一收口：只认「脚本本身成功 + 报告正文非空」，缺一即失败，避免空输出被当成完成。
function settle({ ok, stage, content, report, terminal, detail }) {
  const text = body(content);
  const passed = Boolean(ok) && Boolean(text);
  let finalStage = stage || (passed ? "done" : "error");
  if (!text && finalStage === "done") finalStage = "no-report";
  return {
    ok: passed,
    stage: finalStage,
    content: text || undefined,
    report,
    terminal,
    ...(passed ? {} : { detail: detail || (text ? "结果未通过校验" : "报告为空或缺失，不能按成功计") }),
  };
}

async function dispatchPi(job, options, outDir) {
  const timeout = seconds(options.timeout, 900);
  const entry = { name: job.name.trim(), brief: job.brief };
  if (job.profile !== undefined) entry.profile = job.profile.trim();
  // model 只对 pi 生效；外部 CLI 的模型由其自身参数决定，不从这里透传。
  if (options.model) entry.model = String(options.model);

  // fanout 每次都会写 result.json，用带 uuid 的 jobs 文件避免并发派发互相覆盖。
  const jobsFile = join(outDir, `dispatch-${sanitizeName(entry.name)}-${randomUUID()}.json`);
  try {
    writeFileSync(jobsFile, JSON.stringify([entry]), "utf8");
  } catch (err) {
    return failure("out", `无法写入 jobs 文件 ${jobsFile}: ${err.message}`);
  }

  const args = ["fanout", jobsFile, "--max", "1", "--out", outDir, "--timeout", String(timeout)];
  if (options.cwd) args.push("--cwd", String(options.cwd));
  const r = await runScript(HC_PI, args, timeout);

  if (!r.data) return failure(r.killed ? "timeout" : "error", (r.stderr || r.stdout).trim());
  const res = Array.isArray(r.data.results) ? r.data.results[0] : null;
  if (!res) return failure(r.data.stage || "error", r.data.detail || "hc-pi 未返回任务结果");

  const report = typeof res.report === "string" ? res.report : undefined;
  // fanout 返回结果时剥掉了正文，只能从报告文件取回。
  const content = report && existsSync(report) ? readFileSync(report, "utf8") : "";
  return settle({
    ok: res.ok,
    stage: res.stage,
    content,
    report,
    terminal: res.terminal,
    detail: res.detail || (res.stage === "done" ? "报告读取失败或清理未完成" : undefined),
  });
}

async function dispatchExternal(job, options, outDir) {
  const backend = job.backend.trim();
  const timeout = seconds(options.timeout, 600);
  // 名字带 uuid：报告路径由终端名推导，唯一化可避免把上一轮遗留的报告算到这一轮。
  const terminalName = `${backend}-${sanitizeName(job.name)}-${randomUUID().slice(0, 8)}`;
  const args = ["run", backend, terminalName, job.brief, "--out", outDir, "--timeout", String(timeout)];
  if (options.cwd) args.push("--cwd", String(options.cwd));
  // 有意不传 --write：外部后端固定只读；--model 也不传，model 仅用于 pi。
  const r = await runScript(HC_CLI, args, timeout);

  if (!r.data) return failure(r.killed ? "timeout" : "error", (r.stderr || r.stdout).trim());
  const data = r.data;
  const report = typeof data.report === "string" ? data.report : undefined;
  const content = typeof data.content === "string"
    ? data.content
    : (report && existsSync(report) ? readFileSync(report, "utf8") : "");
  return settle({
    ok: data.ok,
    stage: data.stage,
    content,
    report,
    terminal: data.name,
    // 只读外部 CLI 经常没有写文件权限：明确说明缺报告，不要用 stdout 截图冒充结果。
    detail: data.ok ? "外部只读 CLI 没有写出报告文件" : (data.tail || undefined),
  });
}

// options = { cwd, out, timeout, model }；model 仅用于 pi。
// job = { name, backend, profile, brief }；backend 为 pi 或只读外部 CLI。
export async function dispatch(job, options = {}) {
  const name = typeof job?.name === "string" ? job.name.trim() : "";
  const backend = typeof job?.backend === "string" ? job.backend.trim() : "";
  const brief = typeof job?.brief === "string" ? job.brief : "";
  const profile = typeof job?.profile === "string" ? job.profile.trim() : "";

  try {
    assertSafe("job.name", name);
    if (profile) assertSafe("job.profile", profile);
  } catch (err) {
    return failure("invalid-job", err.message);
  }
  if (!brief.trim()) return failure("invalid-job", "job.brief 不能为空");
  if (profile.toLowerCase() === STEWARD) return failure("invalid-job", "禁止派发 steward");
  if (!KNOWN_BACKENDS.includes(backend)) {
    return failure("unknown-backend", `不支持的后端: ${backend || "(空)"}；可选 ${KNOWN_BACKENDS.join(", ")}`);
  }

  const outDir = resolve(
    options.out || join(tmpdir(), "hc-dispatch", `${sanitizeName(name)}-${randomUUID().slice(0, 8)}`),
  );
  try {
    mkdirSync(outDir, { recursive: true });
  } catch (err) {
    // out 指向文件或无权限时直接报阶段，避免把 IO 错误抛给不相关的调度层。
    return failure("out", `无法创建输出目录 ${outDir}: ${err.message}`);
  }
  const normalized = { ...job, name, backend, brief };
  return backend === "pi"
    ? dispatchPi(normalized, options, outDir)
    : dispatchExternal(normalized, options, outDir);
}

// policy = { backends, profiles, maxWorkers }：派发前必须整体校验，非法直接抛错。
// 额外字段、重复名、路径逃逸、未知后端、超额以及 steward 都在这里挡住。
export function validateJobs(jobs, policy) {
  if (!Array.isArray(jobs) || jobs.length === 0) throw Error("jobs 必须是非空数组");
  if (!policy || typeof policy !== "object" || Array.isArray(policy)) throw Error("policy 必须是对象");
  if (!Array.isArray(policy.backends) || policy.backends.length === 0) throw Error("policy.backends 必须是非空数组");
  if (!Array.isArray(policy.profiles)) throw Error("policy.profiles 必须是数组（可为空）");
  if (!Number.isSafeInteger(policy.maxWorkers) || policy.maxWorkers < 1) throw Error("policy.maxWorkers 必须是正整数");

  const backends = new Set();
  for (const raw of policy.backends) {
    const backend = typeof raw === "string" ? raw.trim() : "";
    if (!KNOWN_BACKENDS.includes(backend)) throw Error(`policy.backends 含未知后端: ${String(raw)}`);
    if (backend === STEWARD) throw Error("policy.backends 不允许 steward");
    backends.add(backend);
  }

  const profiles = new Set();
  for (const raw of policy.profiles) {
    const profile = typeof raw === "string" ? raw.trim() : "";
    if (!profile) throw Error("policy.profiles 不能含空项");
    if (profile.toLowerCase() === STEWARD) throw Error("policy.profiles 不允许 steward");
    profiles.add(profile);
  }

  if (jobs.length > policy.maxWorkers) {
    throw Error(`任务数 ${jobs.length} 超过 maxWorkers ${policy.maxWorkers}`);
  }

  const seen = new Set();
  jobs.forEach((job, index) => {
    const where = `jobs[${index}]`;
    if (!job || typeof job !== "object" || Array.isArray(job)) throw Error(`${where} 必须是对象`);

    const extra = Object.keys(job).filter((key) => !JOB_FIELDS.has(key));
    if (extra.length) throw Error(`${where} 含不允许的字段: ${extra.join(", ")}`);

    assertSafe(`${where}.name`, job.name);
    assertSafe(`${where}.backend`, job.backend);
    if (typeof job.brief !== "string" || !job.brief.trim()) throw Error(`${where}.brief 不能为空`);

    const name = job.name.trim();
    if (name.toLowerCase() === STEWARD) throw Error(`${where}.name 不允许 steward`);
    // hc 的终端标签会小写化，按小写判重才能提前发现实际冲突。
    if (seen.has(name.toLowerCase())) throw Error(`${where}.name 重复: ${name}`);
    seen.add(name.toLowerCase());

    const backend = job.backend.trim();
    if (!KNOWN_BACKENDS.includes(backend)) throw Error(`${where}.backend 未知: ${backend}`);
    if (!backends.has(backend)) throw Error(`${where}.backend 不在白名单: ${backend}`);

    if (backend === 'pi' && !job.profile) throw Error(where + '.profile 必须指定允许的角色');
    if (job.profile !== undefined) {
      assertSafe(`${where}.profile`, job.profile);
      const profile = job.profile.trim();
      if (profile.toLowerCase() === STEWARD) throw Error(`${where}.profile 不允许 steward`);
      if (!profiles.has(profile)) throw Error(`${where}.profile 不在白名单: ${profile}`);
    }
  });

  return jobs;
}
