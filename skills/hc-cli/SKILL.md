---
name: hc-cli
description: "在 herdr-core（hc）终端里驱动外部非 pi 的 AI CLI：agy（Antigravity）、codex、gemini、cursor-agent。支持能力探测（probe）、一次性非交互执行（run，默认只读且绕开 OSC 7501 与 32K 命令行限制）、以及交互式 TUI 兜底（spawn / send / read / keys / stop）。仅用于外部 CLI；派给另一个 pi 改用 hc-pi，普通终端或后台服务改用 hc。"
---

# hc-cli

用 `hc` 在独立可见终端里驱动外部 AI CLI（`agy`、`codex`、`gemini`、`cursor-agent`）。脚本零依赖、单目录自包含。

## 为什么和 `hc-pi` 不同

- **不要假设外部 CLI 上报 OSC 7501 状态。** `hc-pi` 依赖 pi 的 `idle/done` 状态上报；外部 CLI 的 `status` 常常恒为 `null`。
- **优先走一次性非交互模式（`run`）。** 进程退出（`ended: true`）加 `exit_code` 是确定信号，还要核对本轮报告。Codex 通过 `--output-last-message` 保存最终答复，其余 CLI 按提示写入指定文件。
- **安全默认只读。** 默认以只读/规划模式运行，绝不默认开启 `--yolo`、`--dangerously-skip-permissions` 或 `--force`；允许修改文件时必须显式传 `--write`。
- **长 prompt 自动落盘。** Windows 命令行约 32K 上限且 `.cmd`/`.ps1` shim 易吞引号；`run` 遇到长文本或多行文本时自动写 UTF-8 文件并让 CLI 读取。

## 前提

- `$env:HC_TERMINAL_ID` 有值，`hc` 和 `node` 在 PATH。
- 目标 CLI 已安装并完成登录（先跑 `probe` 核实）。

## 常用工作流

```powershell
$S = "$env:USERPROFILE\.pi\agent\skills\hc-cli\scripts\hc-cli.mjs"

# 1. 探测本机已装 CLI 与 hc 状态
node $S probe

# 2. 一次性执行（默认只读，推荐）
node $S run agy rev-auth --cwd A:\repo --file A:\briefs\rev.md --out A:\reports --timeout 300
node $S run codex chk-api --cwd A:\repo "审查 src/api 的错误处理，写报告。" --out A:\reports
node $S run gemini sum-doc --cwd A:\repo "总结 README 的架构决策。" --out A:\reports
node $S run cursor-agent plan-ui --cwd A:\repo "列出表单重构方案。" --out A:\reports

# 3. 显式允许编辑（需确认范围）
node $S run codex fix-bug --cwd A:\worktree-1 --write --file A:\briefs\fix.md --out A:\reports

# 4. 交互式 TUI 兜底（需要多轮对话或卡在登录/信任提示时）
node $S spawn agy tui-agy --cwd A:\repo
node $S read tui-agy --lines 80
node $S keys tui-agy enter
node $S send tui-agy "检查当前目录的 git status"
node $S stop tui-agy --rm
```

## 最小原生 `hc` 排障命令

脚本报 `timeout` 或 `exit_code != 0` 时，直接看真实终端：

```powershell
hc ls --all --table
hc read <name>
hc keys <name> ctrl+c
hc kill <name>
hc rm <name>
```

## 文件

- `scripts/hc-cli.mjs`：`probe` / `list` / `run` / `spawn` / `send` / `read` / `keys` / `stop`。
- `references/cli-matrix.md`：`agy`、`codex`、`gemini`、`cursor-agent` 的实测参数、只读/可写映射与已知坑。
- 通用 `hc` 命令见 `hc` skill（或 `hc --skill`）。
