---
name: hc-pi
description: "在 herdr-core（hc）终端里启动、派活、等待、收结果、关闭另一个 pi worker。用于并行、隔离目录、长任务，或替代 subagent 工具：spawn → send → wait → 读报告文件 → kill。仅用于 pi 调另一个 pi；普通后台命令或通用终端控制改用 hc，调用 agy/codex/gemini/cursor-agent 等外部 CLI 改用 hc-cli。"
---

# hc-pi

用 `hc` 把任务交给另一个 pi 会话。对方的终端在 Herdr app 里可见，人可以随时接管。

## 前提

- 你在 hc 终端里：`$env:HC_TERMINAL_ID` 有值。
- `hc` 在 PATH（`hc --version`，本机实测 0.1.23）。
- `node` 在 PATH（脚本零依赖，单目录自包含）。

不满足就不要用本 skill，直接在当前会话做。

## 一条任务

```powershell
$S = "$env:USERPROFILE\.pi\agent\skills\hc-pi\scripts\hc-pi.mjs"

# 1. 起 worker。任务不要放在启动参数里，先等它空闲。
node $S spawn review-auth --cwd A:\repo

# 2. 派活。brief 里写清目标、边界、完成条件。
node $S ask review-auth --file A:\briefs\review-auth.md --out A:\reports --timeout 900

# 3. 读返回的 content / report 路径；手动模式完成后记得 stop。
node $S stop review-auth
```

`ask` 返回 JSON：`ok`、`stage`（`done` / `blocked` / `error` / `timeout` / `no-report`）、`report`、`content`。

## 并行

```powershell
# jobs.json: [{"name":"a","brief":"...","cwd":"A:\\repo-a"}, ...]
node $S fanout A:\jobs.json --max 4 --out A:\reports
```

`fanout` 返回每个 worker 的 `stage` 和汇总 `summary`（`result.json`）。默认任务结束就 `hc kill`；加 `--keep` 保留终端。

## 规则

- **完成不等于 `done`。** 必须在 brief 里要求 worker 把报告写入文件，`ok` 只表示文件存在。内容自己复核。
- **一个 worker 只做一件事。** brief 末尾已自动附加“不要再派发子任务”。
- **名字唯一。** 同名会复用旧终端；先 `hc ls --all` 看。
- **长 brief 用 `--file`。** Windows 命令行约 32K 上限。
- **`hc run` 会解析 `.cmd` shim，`hc exec` 不会。** 所以启动 pi 只能走 `run`。
- **阻塞或报错要读屏**，不要重试同一条命令：

  ```powershell
  hc ls --all --table
  hc read <name>
  hc send <name> "继续，按原 brief 收尾"
  hc kill <name>
  hc rm <name>
  ```

## 文件

- `scripts/hc-pi.mjs`：`spawn` / `ask` / `stop` / `fanout`。
- `references/flow.md`：`jobs.json` 与 `result.json` 字段。
- 通用 `hc` 命令速查见 `hc` skill（或直接跑 `hc --skill`）。
