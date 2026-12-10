#!/usr/bin/env node
// hc-pi：用 hc 启动、派活、收结果、关闭 pi worker。零依赖，Windows 可用。
// 用法见 ../SKILL.md。所有命令输出 JSON 到 stdout，进度写 stderr。
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const HC = process.env.HC_BIN || "hc";

function hc(args) {
  return new Promise((done) =>
    execFile(HC, args, { maxBuffer: 16 << 20, windowsHide: true }, (err, stdout, stderr) =>
      done({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout, stderr }),
    ),
  );
}

async function hcJson(args) {
  const r = await hc(args);
  let data = null;
  try { data = JSON.parse(r.stdout); } catch { /* 非 JSON 输出保留原文 */ }
  return { ...r, data };
}

function parse(argv) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) opt[k] = true;
      else { opt[k] = next; i++; }
    } else pos.push(a);
  }
  return { pos, opt };
}

const log = (m) => process.stderr.write(`hc-pi: ${m}\n`);
const out = (o) => process.stdout.write(`${JSON.stringify(o, null, 2)}\n`);
const die = (m, code = 2) => { log(m); process.exit(code); };

// 启动 pi worker 并等到空闲（ready）。任务不放在启动参数里，ready 后再 send。
async function spawn(name, opt) {
  const args = ["run", "--bg", "--name", name];
  if (opt.cwd) args.push("--cwd", resolve(opt.cwd));
  args.push("--", "pi");
  if (opt.model) args.push("--model", opt.model);
  if (opt.thinking) args.push("--thinking", opt.thinking);
  const r = await hcJson(args);
  if (r.code !== 0) return { ok: false, stage: "run", detail: (r.stderr || r.stdout).trim() };
  // pi 启动要几秒到几十秒。按小块 wait，直到状态变成 idle/done 或整段超时。
  let left = Number(opt["ready-timeout"] || 180);
  for (;;) {
    const w = await hcJson(["wait", "--json", name, "--timeout", String(Math.min(left, 10))]);
    const st = w.data?.status;
    if (st === "blocked" || st === "error") return { ok: false, stage: "ready", status: st, detail: await tail(name) };
    if (w.data?.ended || st === "idle" || st === "done") break;
    left -= 10;
    if (left <= 0) return { ok: false, stage: "ready-timeout", status: st, detail: await tail(name) };
  }
  return { ok: true, name, status: "ready" };
}

async function tail(name, lines = 40) {
  const r = await hc(["read", name]);
  return r.stdout.split(/\r?\n/).slice(-lines).join("\n").trim();
}

// 派活：把 brief 包上「完成后把报告写进文件」的契约，再 send、wait、读报告文件。
async function ask(name, brief, opt) {
  const reportDir = resolve(opt.out || join(tmpdir(), "hc-pi"));
  mkdirSync(reportDir, { recursive: true });
  const report = join(reportDir, `${name}.md`);
  const full = `${brief}\n\n完成后把最终报告写入文件 ${report}（UTF-8，写完再结束本轮）。不要再派发子任务。`;
  const s = await hcJson(["send", name, full]);
  if (s.code !== 0) return { ok: false, stage: "send", detail: (s.stderr || s.stdout).trim() };
  const timeout = Number(opt.timeout || 900);
  let left = timeout;
  let w;
  for (;;) {
    w = await hcJson(["wait", "--json", name, "--timeout", String(Math.min(left, 600))]);
    const st = w.data?.status;
    if (st === "blocked") return { ok: false, stage: "blocked", detail: await tail(name), report };
    if (st === "error") return { ok: false, stage: "error", detail: await tail(name), report };
    if (w.data?.ended || st === "idle" || st === "done") break;
    left -= 600;
    if (left <= 0) return { ok: false, stage: "timeout", detail: await tail(name), report };
  }
  const have = existsSync(report);
  return {
    ok: have,
    stage: have ? "done" : "no-report",
    report,
    content: have ? readFileSync(report, "utf8") : undefined,
    detail: have ? undefined : await tail(name),
  };
}

async function stop(name) {
  const r = await hc(["kill", name]);
  return { ok: r.code === 0, name, detail: r.code === 0 ? undefined : (r.stderr || r.stdout).trim() };
}

// 并发池：jobs = [{name, brief, cwd?, model?, thinking?}]
async function fanout(file, opt) {
  const jobs = JSON.parse(readFileSync(file, "utf8"));
  const max = Number(opt.max || 4);
  const results = [];
  let next = 0;
  async function lane() {
    while (next < jobs.length) {
      const j = jobs[next++];
      const o = { ...opt, ...j };
      log(`start ${j.name}`);
      const sp = await spawn(j.name, o);
      let res = sp;
      if (sp.ok) res = await ask(j.name, j.brief, o);
      if (res.ok || !opt.keep) await stop(j.name);
      results.push({ name: j.name, ...res });
      log(`end ${j.name}: ${res.stage || "ok"}`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(max, jobs.length) }, lane));
  const dir = resolve(opt.out || join(tmpdir(), "hc-pi"));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "result.json"), JSON.stringify(results, null, 2));
  return { ok: results.every((r) => r.ok), results: results.map(({ content, ...r }) => r), summary: join(dir, "result.json") };
}

const { pos, opt } = parse(process.argv.slice(2));
const [cmd, a, b] = pos;
const briefOf = (x) => (opt.file ? readFileSync(opt.file, "utf8") : x);

switch (cmd) {
  case "spawn": if (!a) die("usage: spawn <name> [--cwd D] [--model M] [--thinking T]"); { const r = await spawn(a, opt); out(r); process.exit(r.ok ? 0 : 1); } break;
  case "ask": if (!a || !(b || opt.file)) die("usage: ask <name> <brief>|--file F [--out D] [--timeout S]"); { const r = await ask(a, briefOf(b), opt); out(r); process.exit(r.ok ? 0 : 1); } break;
  case "stop": if (!a) die("usage: stop <name>"); { const r = await stop(a); out(r); process.exit(r.ok ? 0 : 1); } break;
  case "fanout": if (!a) die("usage: fanout <jobs.json> [--max 4] [--out D] [--keep]"); { const r = await fanout(a, opt); out(r); process.exit(r.ok ? 0 : 1); } break;
  default: die("usage: hc-pi.mjs spawn|ask|stop|fanout ...");
}
