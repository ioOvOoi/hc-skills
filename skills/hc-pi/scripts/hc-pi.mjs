#!/usr/bin/env node
// hc-pi：用 hc 启动、派活、收结果、关闭 pi worker。
// 支持 preset（模型/思考/插件/技能/工具/角色提示词）、父子命名、插件开关。
// 零依赖，Windows 可用。所有命令输出 JSON 到 stdout，进度写 stderr。
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = resolve(HERE, "..");
const PRESET_DIR = join(SKILL_ROOT, "presets");
const BRIEF_DIR = join(SKILL_ROOT, "briefs");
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
  const flags = new Set(["keep", "rm", "no-mcp", "no-skills", "no-context-files", "approve", "no-approve", "die-with-parent"]);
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

const log = (m) => process.stderr.write(`hc-pi: ${m}\n`);
const out = (o) => process.stdout.write(`${JSON.stringify(o, null, 2)}\n`);
const die = (m, code = 2) => { log(m); process.exit(code); };

// ---------- preset ----------

function listPresets() {
  if (!existsSync(PRESET_DIR)) return [];
  return readdirSync(PRESET_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const name = f.slice(0, -5);
      let description = "";
      try { description = JSON.parse(readFileSync(join(PRESET_DIR, f), "utf8")).description || ""; } catch { /* 忽略坏文件 */ }
      return { name, description };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function loadPreset(name) {
  if (!name) return {};
  const file = join(PRESET_DIR, `${name}.json`);
  if (!existsSync(file)) die(`未知 preset: ${name}（可选: ${listPresets().map((p) => p.name).join(", ") || "无"}）`);
  const p = JSON.parse(readFileSync(file, "utf8"));
  if (p.brief) {
    p.briefFile = resolve(BRIEF_DIR, p.brief);
    if (!existsSync(p.briefFile)) die(`preset ${name} 的 brief 不存在: ${p.briefFile}`);
  }
  return p;
}

// ---------- 命名 ----------

const NAME_MAX = 32;

function sanitizeName(s) {
  const cleaned = String(s)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/[-.]{2,}/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .replace(/[^a-z0-9]+$/, "");
  return cleaned || "worker";
}

function clip(s, n = NAME_MAX) {
  return s.length > n ? s.slice(0, n).replace(/[-.]+$/, "") : s;
}

let parentCache;
async function parentLabel() {
  if (parentCache) return parentCache;
  const id = process.env.HC_TERMINAL_ID;
  if (id) {
    const g = await hcJson(["get", id, "--json"]);
    const n = g.data?.name;
    if (n) { parentCache = sanitizeName(n).split(".")[0]; return parentCache; }
  }
  parentCache = "main";
  return parentCache;
}

async function buildNames(opt) {
  const parent = opt.parent ? sanitizeName(opt.parent) : await parentLabel();
  const rawRole = opt.role || (opt.preset && opt.preset !== "minimal" ? opt.preset : "");
  const role = rawRole ? sanitizeName(rawRole) : "";
  const slug = opt.slug ? sanitizeName(opt.slug) : "";
  const parts = [parent];
  if (role) parts.push(slug ? `${role}-${slug}` : role);
  else if (slug) parts.push(slug);
  const term = clip(parts.join("."));
  const label = `[${parent}] ${role || opt.preset || "worker"}${slug ? `: ${slug}` : ""}`;
  return { parent, role, slug, term, label };
}

function splitList(v) {
  if (Array.isArray(v)) return v.map((s) => String(s).trim()).filter(Boolean);
  if (typeof v === "string") return v.split(",").map((s) => s.trim()).filter(Boolean);
  return [];
}

// ---------- pi 参数 ----------

function buildPiArgs(n, preset, opt) {
  const args = ["--name", n.label];

  const model = opt.model || preset.model;
  if (model) args.push("--model", model);
  const thinking = opt.thinking || preset.thinking;
  if (thinking) args.push("--thinking", thinking);

  // 插件：inherit（默认）/ none / 路径或 builtin: 列表
  const ext = opt.ext !== undefined ? opt.ext : (opt.extensions !== undefined ? opt.extensions : preset.extensions);
  if (ext === "none") {
    args.push("--no-extensions");
  } else if (ext && ext !== "inherit") {
    const items = splitList(ext);
    if (items.length) {
      args.push("--no-extensions");
      for (const e of items) args.push("-e", e);
    }
  }

  // 技能：inherit / none / 路径列表
  const skills = opt.skills !== undefined ? opt.skills : (opt.skill !== undefined ? opt.skill : preset.skills);
  if (skills === "none" || opt["no-skills"]) {
    args.push("--no-skills");
  } else if (skills && skills !== "inherit") {
    const items = splitList(skills);
    if (items.length) {
      args.push("--no-skills");
      for (const s of items) args.push("--skill", s);
    }
  }

  if (preset.mcp === false || opt["no-mcp"]) args.push("--no-mcp");
  if (preset.contextFiles === false || opt["no-context-files"]) args.push("--no-context-files");
  if (opt.approve) args.push("--approve");
  else if (opt["no-approve"] || preset.approve === false) args.push("--no-approve");
  else if (preset.approve === true) args.push("--approve");

  const tools = splitList(opt.tools || preset.tools);
  if (tools.length) args.push("--tools", tools.join(","));

  const exclude = splitList(opt["exclude-tools"] || preset.excludeTools);
  if (exclude.length) args.push("--exclude-tools", exclude.join(","));

  const brief = preset.briefFile;
  if (brief) args.push("--append-system-prompt", brief);

  if (Array.isArray(preset.extraArgs)) args.push(...preset.extraArgs);
  return args;
}

// ---------- 生命周期 ----------

async function tail(name, lines = 40) {
  const r = await hc(["read", name]);
  return r.stdout.split(/\r?\n/).slice(-lines).join("\n").trim();
}

async function spawn(name, opt, preset = loadPreset(opt.preset)) {
  const n = await buildNames({ ...opt, slug: opt.slug || name });
  const piArgs = buildPiArgs(n, preset, opt);
  const hcArgs = ["run", "--bg", "--name", n.term];
  // hc 默认让子终端随父终端程序结束一起死；长任务要能活过主会话重启。
  // 注意：hc 的 --keep 是「恢复丢失终端」，不是「活过父进程」，别混用。
  if (!opt["die-with-parent"]) hcArgs.push("--outlive-parent");
  if (opt.cwd) hcArgs.push("--cwd", resolve(opt.cwd));
  hcArgs.push("--", "pi", ...piArgs);

  const r = await hcJson(hcArgs);
  if (r.code !== 0) return { ok: false, stage: "run", detail: (r.stderr || r.stdout).trim() };

  // 标签便于 herdr 侧栏筛选（失败不影响主流程）
  await hc(["label", n.term, `role=${n.role || "worker"}`, `parent=${n.parent}`, `preset=${opt.preset || "none"}`]);

  // pi 启动要几秒到几十秒，按小块 wait 直到 idle/done 或超时。
  let left = Number(opt["ready-timeout"] || 180);
  for (;;) {
    const w = await hcJson(["wait", "--json", n.term, "--timeout", String(Math.min(left, 10))]);
    if (w.code !== 0 && !w.data) return { ok: false, stage: "ready", name: n.term, detail: (w.stderr || w.stdout).trim() };
    const st = w.data?.status;
    if (st === "blocked" || st === "error") return { ok: false, stage: "ready", status: st, name: n.term, detail: await tail(n.term) };
    if (w.data?.ended || st === "idle" || st === "done") break;
    left -= 10;
    if (left <= 0) return { ok: false, stage: "ready-timeout", status: st, name: n.term, detail: await tail(n.term) };
  }
  return { ok: true, name: n.term, label: n.label, preset: opt.preset || null, status: "ready" };
}

// 派活：brief 包上「写报告文件」的契约，再 send、wait、读报告。
async function ask(name, brief, opt, preset = loadPreset(opt.preset)) {
  const dir = resolve(opt.out || join(tmpdir(), "hc-pi"));
  mkdirSync(dir, { recursive: true });
  const report = join(dir, `${sanitizeName(name)}.md`);
  const extra = preset.brief ? `\n\n角色要求见系统提示中的 ${preset.brief}。` : "";
  const full = `${brief}${extra}\n\n完成后把最终报告写入文件 ${report}（UTF-8，写完再结束本轮）。不要再派发子任务。`;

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

async function stop(name, opt = {}) {
  const r = await hc(["kill", name]);
  if (opt.rm) await hc(["rm", name]);
  return { ok: r.code === 0, name, removed: Boolean(opt.rm), detail: r.code === 0 ? undefined : (r.stderr || r.stdout).trim() };
}

// 并发池：jobs = [{name, brief, cwd?, preset?, role?, model?, thinking?, extensions?}]
async function fanout(file, opt) {
  const jobs = JSON.parse(readFileSync(file, "utf8"));
  const max = Number(opt.max || 4);
  const results = [];
  let next = 0;

  async function lane() {
    while (next < jobs.length) {
      const j = jobs[next++];
      const o = { ...opt, ...j };
      const preset = loadPreset(j.preset);
      const presetFull = { ...preset, ...j, brief: preset.brief, preset: undefined };
      log(`start ${j.name}`);
      const sp = await spawn(j.name, o, presetFull);
      let res = sp;
      if (sp.ok) res = await ask(sp.name, j.brief, o, presetFull);
      if (!opt.keep) await stop(sp.name || j.name, {});
      results.push({ name: j.name, preset: j.preset || null, ...res });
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
  case "presets": out({ ok: true, presets: listPresets() }); break;
  case "spawn":
    if (!a) die("usage: spawn <name> [--preset P] [--role R] [--cwd D] [--model M] [--thinking T] [--ext none|a,b] [--no-mcp] [--no-skills] [--tools a,b]");
    { const r = await spawn(a, opt); out(r); process.exit(r.ok ? 0 : 1); }
    break;
  case "ask":
    if (!a || !(b || opt.file)) die("usage: ask <name> <brief>|--file F [--out D] [--timeout S]");
    { const r = await ask(a, briefOf(b), opt); out(r); process.exit(r.ok ? 0 : 1); }
    break;
  case "stop":
    if (!a) die("usage: stop <name> [--rm]");
    { const r = await stop(a, opt); out(r); process.exit(r.ok ? 0 : 1); }
    break;
  case "fanout":
    if (!a) die("usage: fanout <jobs.json> [--max 4] [--out D] [--keep]");
    { const r = await fanout(a, opt); out(r); process.exit(r.ok ? 0 : 1); }
    break;
  default:
    die("usage: hc-pi.mjs presets|spawn|ask|stop|fanout ...");
}
