#!/usr/bin/env node
// hc-cli：用 hc 驱动外部非 pi 的 AI CLI（agy / codex / gemini / cursor-agent）。
// 零依赖、单目录自包含、Windows 可用、默认只读。
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const HC = process.env.HC_BIN || "hc";

const ADAPTERS = {
  agy: {
    bin: "agy",
    note: "Antigravity CLI (agy.exe)",
    buildRun(prompt, opt) {
      const a = ["agy", "--mode", opt.write ? "accept-edits" : "plan"];
      if (opt.model) a.push("--model", opt.model);
      if (opt.effort) a.push("--effort", opt.effort);
      if (opt.sandbox) a.push("--sandbox");
      a.push("--print", prompt);
      return a;
    },
    buildSpawn(opt) {
      const a = ["agy", "--mode", opt.write ? "accept-edits" : "plan"];
      if (opt.model) a.push("--model", opt.model);
      if (opt.effort) a.push("--effort", opt.effort);
      if (opt.sandbox) a.push("--sandbox");
      return a;
    },
  },
  codex: {
    bin: "codex",
    note: "OpenAI Codex CLI (codex.exe)",
    buildRun(prompt, opt) {
      const a = ["codex", "exec", "-s", opt.write ? "workspace-write" : "read-only"];
      if (opt.model) a.push("-m", opt.model);
      a.push(prompt);
      return a;
    },
    buildSpawn(opt) {
      const a = ["codex", "-s", opt.write ? "workspace-write" : "read-only"];
      if (opt.model) a.push("-m", opt.model);
      return a;
    },
  },
  gemini: {
    bin: "gemini",
    note: "Google Gemini CLI (gemini.cmd / ps1)",
    buildRun(prompt, opt) {
      const a = ["gemini", "--approval-mode", opt.write ? "auto_edit" : "plan"];
      if (opt.model) a.push("-m", opt.model);
      if (opt.sandbox) a.push("-s");
      a.push("-p", prompt);
      return a;
    },
    buildSpawn(opt) {
      const a = ["gemini", "--approval-mode", opt.write ? "auto_edit" : "plan"];
      if (opt.model) a.push("-m", opt.model);
      if (opt.sandbox) a.push("-s");
      return a;
    },
  },
  "cursor-agent": {
    bin: "cursor-agent",
    note: "Cursor Agent CLI (cursor-agent.cmd; cursor 是 IDE)",
    buildRun(prompt, opt) {
      const a = ["cursor-agent", "--print"];
      if (!opt.write) a.push("--mode", "plan");
      if (opt.model) a.push("--model", opt.model);
      a.push(prompt);
      return a;
    },
    buildSpawn(opt) {
      const a = ["cursor-agent"];
      if (!opt.write) a.push("--mode", "plan");
      if (opt.model) a.push("--model", opt.model);
      return a;
    },
  },
};

const ALIASES = { cursor: "cursor-agent", antigravity: "agy" };

function resolveCli(raw) {
  const key = ALIASES[raw] || raw;
  return ADAPTERS[key] ? { key, adapter: ADAPTERS[key] } : null;
}

function execCmd(bin, args) {
  return new Promise((done) =>
    execFile(bin, args, { maxBuffer: 16 << 20, windowsHide: true }, (err, stdout, stderr) =>
      done({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout, stderr }),
    ),
  );
}

const hc = (args) => execCmd(HC, args);

async function hcJson(args) {
  const r = await hc(args);
  let data = null;
  try { data = JSON.parse(r.stdout); } catch { /* 保留原始文本 */ }
  return { ...r, data };
}

function parse(argv) {
  const pos = [];
  const opt = {};
  const flags = new Set(["write", "sandbox", "rm", "keep"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (flags.has(k) || next === undefined || next.startsWith("--")) opt[k] = true;
      else { opt[k] = next; i++; }
    } else pos.push(a);
  }
  return { pos, opt };
}

const out = (o) => process.stdout.write(`${JSON.stringify(o, null, 2)}\n`);
const die = (m, code = 2) => { process.stderr.write(`hc-cli: ${m}\n`); process.exit(code); };

async function whichBin(name) {
  const cmd = process.platform === "win32" ? "where.exe" : "which";
  const r = await execCmd(cmd, [name]);
  if (r.code !== 0) return null;
  return r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0] || null;
}

async function tail(name, lines = 120) {
  const r = await hc(["read", name]);
  return r.stdout.split(/\r?\n/).slice(-lines).join("\n").trim();
}

async function probe() {
  const hcVer = await hc(["--version"]);
  const clis = {};
  for (const [k, v] of Object.entries(ADAPTERS)) {
    const p = await whichBin(v.bin);
    clis[k] = { installed: Boolean(p), path: p, bin: v.bin, note: v.note };
  }
  return {
    ok: hcVer.code === 0,
    hcTerminalId: process.env.HC_TERMINAL_ID || null,
    hcVersion: hcVer.code === 0 ? hcVer.stdout.trim() : null,
    clis,
  };
}

function listClis() {
  return {
    ok: true,
    clis: Object.entries(ADAPTERS).map(([k, v]) => ({ name: k, bin: v.bin, note: v.note })),
    aliases: ALIASES,
  };
}

// 一次性非交互执行：以进程退出（ended: true）判定完成，不依赖 OSC 7501。
async function runOnce(cliName, termName, brief, opt) {
  const found = resolveCli(cliName);
  if (!found) return { ok: false, stage: "args", detail: `不支持的 CLI: ${cliName}` };
  const dir = resolve(opt.out || join(tmpdir(), "hc-cli"));
  mkdirSync(dir, { recursive: true });
  const report = join(dir, `${termName}.md`);

  const capture = found.key === 'codex';
  const suffix = capture ? ' 请直接回复最终结果，不写文件，不再派发。' : `\n\n完成后请把最终结果写入 UTF-8 文件 ${report}，不要询问确认，不要再派发子任务。`;
  const fullBrief = `${brief}${suffix}`;
  // 长 prompt 或含换行时落盘，避免 Windows 32K 命令行上限及 .cmd/.ps1 引号转义损坏。
  let promptArg = fullBrief;
  let promptFile = null;
  if (fullBrief.length > 1500 || /[\r\n"]/.test(fullBrief)) {
    promptFile = join(dir, `${termName}.prompt.md`);
    writeFileSync(promptFile, fullBrief, "utf8");
    promptArg = capture ? `读取文件 ${promptFile} 按要求回答。` : `读取文件 ${promptFile} 并按其中全部要求执行，将最终结果写入 ${report} 后直接结束。`;
  }

  const cliArgs = found.adapter.buildRun(promptArg, opt);
  if (capture) cliArgs.splice(2,0,'--output-last-message',report);
  const runArgs = ["run", "--bg", "--name", termName];
  if (opt.cwd) runArgs.push("--cwd", resolve(opt.cwd));
  runArgs.push("--", ...cliArgs);

  const started = await hcJson(runArgs);
  if (started.code !== 0) {
    return { ok: false, stage: "run", cli: found.key, detail: (started.stderr || started.stdout).trim() };
  }

  const timeout = Number(opt.timeout || 600);
  let left = timeout;
  let exitCode = null;
  let ended = false;
  let reason = null;

  while (left > 0) {
    const step = Math.min(left, 15);
    const w = await hcJson(["wait", "--json", termName, "--timeout", String(step)]);
    if (w.data?.ended) {
      ended = true;
      exitCode = w.data.exit_code ?? null;
      reason = w.data.reason || "exited";
      break;
    }
    // 兜底检查 get 状态，防止瞬时退出错过事件
    const g = await hcJson(["get", termName, "--json"]);
    if (g.data?.state === "finished") {
      ended = true;
      exitCode = g.data.exit_code ?? null;
      reason = g.data.reason || "exited";
      break;
    }
    left -= step;
  }

  const screen = await tail(termName, Number(opt.lines || 120));
  if (!ended && !opt.keep) await hc(["kill", termName]);
  if (opt.rm) await hc(["rm", termName]);

  const reportExists = existsSync(report);
  const ok = ended && exitCode === 0;
  return {
    ok,
    stage: ended ? (exitCode === 0 ? "done" : "exit-error") : "timeout",
    cli: found.key,
    name: termName,
    mode: opt.write ? "write" : "read-only",
    exitCode,
    reason,
    promptFile,
    report,
    reportExists,
    content: reportExists ? readFileSync(report, "utf8") : undefined,
    tail: screen,
  };
}

// 交互式 TUI 启动（兜底用）
async function spawnTui(cliName, termName, opt) {
  const found = resolveCli(cliName);
  if (!found) return { ok: false, stage: "args", detail: `不支持的 CLI: ${cliName}` };
  const cliArgs = found.adapter.buildSpawn(opt);
  const runArgs = ["run", "--bg", "--name", termName];
  if (opt.cwd) runArgs.push("--cwd", resolve(opt.cwd));
  runArgs.push("--", ...cliArgs);
  const r = await hcJson(runArgs);
  if (r.code !== 0) return { ok: false, stage: "spawn", cli: found.key, detail: (r.stderr || r.stdout).trim() };
  return { ok: true, cli: found.key, name: termName, mode: opt.write ? "write" : "read-only", address: r.data?.address || null };
}

async function sendText(termName, textArg, opt) {
  let msg = textArg;
  if (opt.file) {
    const abs = resolve(opt.file);
    const p = await hc(["put", termName, abs]);
    if (p.code === 0) msg = `请读取刚传入的文件 ${abs} 并按其中要求执行。`;
    else msg = readFileSync(abs, "utf8");
  }
  const r = await hc(["send", termName, msg]);
  return { ok: r.code === 0, name: termName, detail: r.code === 0 ? undefined : (r.stderr || r.stdout).trim() };
}

async function sendKeys(termName, keys) {
  const r = await hc(["keys", termName, ...keys]);
  return { ok: r.code === 0, name: termName, keys, detail: r.code === 0 ? undefined : (r.stderr || r.stdout).trim() };
}

async function stopTerm(termName, opt) {
  const k = await hc(["kill", termName]);
  if (opt.rm) await hc(["rm", termName]);
  return { ok: k.code === 0, name: termName, removed: Boolean(opt.rm), detail: k.code === 0 ? undefined : (k.stderr || k.stdout).trim() };
}

const { pos, opt } = parse(process.argv.slice(2));
const [cmd, a, b, c] = pos;
const briefOf = (x) => (opt.file ? readFileSync(resolve(opt.file), "utf8") : x);

switch (cmd) {
  case "probe": { const r = await probe(); out(r); process.exit(r.ok ? 0 : 1); } break;
  case "list": out(listClis()); break;
  case "run":
    if (!a || !b || !(c || opt.file)) die("usage: run <cli> <name> <prompt>|--file F [--cwd D] [--write] [--model M] [--out D] [--timeout S] [--rm]");
    { const r = await runOnce(a, b, briefOf(c), opt); out(r); process.exit(r.ok ? 0 : 1); }
    break;
  case "spawn":
    if (!a || !b) die("usage: spawn <cli> <name> [--cwd D] [--write] [--model M]");
    { const r = await spawnTui(a, b, opt); out(r); process.exit(r.ok ? 0 : 1); }
    break;
  case "send":
    if (!a || !(b || opt.file)) die("usage: send <name> <text>|--file F");
    { const r = await sendText(a, b, opt); out(r); process.exit(r.ok ? 0 : 1); }
    break;
  case "read":
    if (!a) die("usage: read <name> [--lines 120]");
    out({ ok: true, name: a, tail: await tail(a, Number(opt.lines || 120)) });
    break;
  case "keys":
    if (!a || pos.length < 3) die("usage: keys <name> <key...>");
    { const r = await sendKeys(a, pos.slice(2)); out(r); process.exit(r.ok ? 0 : 1); }
    break;
  case "stop":
    if (!a) die("usage: stop <name> [--rm]");
    { const r = await stopTerm(a, opt); out(r); process.exit(r.ok ? 0 : 1); }
    break;
  default:
    die("usage: hc-cli.mjs probe|list|run|spawn|send|read|keys|stop ...");
}
