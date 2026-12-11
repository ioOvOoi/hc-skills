---
name: hc-pi
description: "在 herdr-core（hc）终端里启动、派活、等待、收结果、关闭另一个 pi worker。支持 preset 角色（reviewer/scout/worker/planner/minimal）、父子命名、按 worker 开关插件与技能、工具白名单。用于并行、隔离目录、长任务，或替代 subagent 工具。仅用于 pi 调另一个 pi；普通后台命令改用 hc，调用 agy/codex/gemini/cursor-agent 改用 hc-cli。"
---

# hc-pi

用 `hc` 把任务交给另一个 pi 会话。每个 worker 是 Herdr app 里一个可见终端，人能随时接管。

## 命名：一眼看出主从

- 终端名：`<父>.<角色>-<slug>`，例如 `main.reviewer-auth`。父名取自当前 hc 终端，取不到时为 `main`。
- pi 会话名：`[父] 角色: slug`，例如 `[main] reviewer: auth`。侧栏和标题显示这个。
- 终端还会打标签：`role=reviewer parent=main preset=reviewer`，可用 `hc ls --label` 过滤。

## Preset：角色预设

```powershell
node $S presets        # 列出可用 preset
```

| preset | 模型 | 工具 | 用途 |
|---|---|---|---|
| `reviewer` | `magpie/group/review` | 只读 | 代码/方案评审 |
| `scout` | `magpie/group/scouting` | 只读 | 定位文件、调用点、证据索引 |
| `worker` | `magpie/group/backend` | 全量 | 在 worktree 里实现 |
| `planner` | `magpie/group/planning` | 只读 | 方案与取舍 |
| `minimal` | `deepseek/deepseek-flash` | 只读，无插件/技能/MCP | 快速探测、一次性问答 |

Preset 文件在 skill 的 `presets/*.json`，角色提示词在 `briefs/*.md`。两者都可直接改，改完重装或对 `~/.pi/agent/skills/hc-pi/` 同步。

## 一条任务

```powershell
$S = "$env:USERPROFILE\.pi\agent\skills\hc-pi\scripts\hc-pi.mjs"

# 1. 起 worker（preset 决定模型、工具、插件和角色提示词；--role 可选覆盖，默认取 preset）
node $S spawn review-auth --preset reviewer --cwd A:\repo --ready-timeout 180

# 2. 派活
node $S ask main.reviewer-review-auth --file A:\briefs\review-auth.md --out A:\reports --timeout 900

# 3. 读 content / report；stop 收尾
node $S stop main.reviewer-review-auth --rm
```

`spawn` 返回 `name`（真实终端名），后续命令都用它。`ask` 返回 `ok`、`stage`、`report`、`content`。

## 并行

```json
[
  { "name": "rev-auth", "preset": "reviewer", "cwd": "A:\\repo", "brief": "评审 auth 改动。" },
  { "name": "rev-api",  "preset": "reviewer", "cwd": "A:\\repo", "brief": "评审 api 改动。" }
]
```

```powershell
node $S fanout A:\jobs.json --max 4 --out A:\reports
```

job 里的字段覆盖 preset 同名字段；`preset` 也可以逐个省略。

## 按 worker 控制插件、技能与工具

```powershell
# 全禁插件（等价 pi -ne）：模型别名不可用，必须写真实模型 id
node $S spawn mini --preset minimal --model deepseek/deepseek-flash

# 只留指定插件（-ne 后再 -e）
node $S spawn rev2 --preset reviewer --ext "~/.pi/agent/extensions/model-allowlist.ts,~/.pi/agent/extensions/pi-verifier/index.ts"

# 禁技能发现 / 禁 MCP / 禁 AGENTS.md / 忽略项目信任
node $S spawn w1 --preset worker --no-skills --no-mcp --no-context-files --no-approve

# 工具白名单（自动排除 subagent、edit）
node $S spawn rev3 --preset reviewer --tools "read,grep,find,ls,write,powershell"
```

要点：

- **`--ext none` 会同时禁用 `-e` 之外的所有扩展**（等价于 pi 官方 `-ne` / `--no-extensions`），包括提供 `magpie/group/*` 别名的 model-profile。用别名时不要禁插件。
- preset 里写 `extensions: ["path"]` 与 `--ext "a,b"` 等价，都是先 `--no-extensions` 再逐个 `-e`。
- `tools` 白名单能直接掐掉 `subagent` 工具，防止 worker 再派发；`--ready-timeout` 默认 `180` 秒，`--role` 可覆盖默认角色名。
- 所有参数都对应 pi 官方 CLI 开关：`--name`、`--model`、`--thinking`、`--no-extensions`（`-ne`）、`-e`、`--skill`、`--no-skills`、`--no-mcp`、`--tools`、`--exclude-tools`、`--append-system-prompt`、`--no-context-files`、`--approve`、`--no-approve`。

## 什么时候派发

派发值得，当任务满足任一条：

- 要读或改两个以上文件；
- 结论只需要几段，但取证要翻很多材料；
- 可以和其他工作并行；
- 需要独立评审，避免自己审自己；
- 预计超过几分钟。

不派发：1-2 次 `grep`/`read` 即可答复的简单查询、一句话能答、单文件小改、需要连续对话才能推进的事。

## 规则

- **完成不等于 `done`。** `ok` 只代表报告文件存在，内容自己复核。
- **一个 worker 只做一件事。** brief 末尾自动附加“不要再派发子任务”。
- **名字唯一。** 同名会复用旧终端；先 `hc ls --all` 看。
- **长 brief 用 `--file`。** Windows 命令行约 32K 上限。
- **`hc run` 会解析 `.cmd` shim，`hc exec` 不会。** 启动 pi 只能走 `run`。
- **worker 默认活过父会话**：`spawn` 传 `--outlive-parent`，pi 重启不会杀掉在跑的活。要跟父同死加 `--die-with-parent`。
- **别把 `hc run --keep` 当保活**：它是「用 OSC 7577 恢复丢失终端」，不是「活过父进程」。
- **阻塞先读屏**：`hc read <name>`，必要时 `hc send` 代答，再不行 `hc kill`。

## 文件

- `scripts/hc-pi.mjs`：`presets` / `spawn` / `ask` / `stop` / `fanout`。
- `presets/*.json`：角色预设。
- `briefs/*.md`：角色提示词，通过 `--append-system-prompt` 注入。
- `references/flow.md`：`jobs.json`、`result.json`、`stage` 含义。
