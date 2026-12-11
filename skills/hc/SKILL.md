---
name: hc
description: "用 herdr-core（hc）操作通用持久化终端：后台跑 dev server、构建、测试、长时间命令（run --bg / wait）、查看或控制已有终端（ls / get / read / send / keys / interrupt / kill / rm / label）、跨机执行与文件传输（exec / file / run --on）。用于普通终端与后台任务；不要用于派发另一个 pi（改用 hc-pi），不要用于调用 agy/codex/gemini/cursor-agent 等外部 AI CLI（改用 hc-cli），也不要用于旧版 herdr 0.9.5 布局控制。"
---

# hc

`hc`（herdr-core）管理可持久存活的终端，人在 Herdr app 里可以直接看到并接管每个终端。完整官方手册随本机版本提供，遇到未列出的子命令先跑 `hc --skill` 或 `hc <cmd> --help`。

## 前提

- 你在 hc 终端里：`$env:HC_TERMINAL_ID` 有值。
- `hc` 在 PATH（`hc --version`，本机实测 0.1.23）。
- 权限边界：`hc` 管终端生命周期（起/读/发/等/杀）；不负责窗口排版。不要混用旧版 `herdr` 0.9.5 命令。

## 常用工作流

### 1. 后台跑服务、构建或长任务

```powershell
# 启动并命名（不要把需要持久运行的服务放前台）
hc run --bg --name dev-web --cwd A:\repo -- npm run dev

# 等待特定输出或进程退出
hc wait dev-web --output "ready on" --timeout 60

# 读最近屏幕输出
hc read dev-web

# 停止并清理
hc kill dev-web
hc rm dev-web
```

### 2. 查看与接管已有终端

```powershell
hc ls --table           # 列出活终端（加 --all 含已结束）
hc get <t> --json       # 查状态、exit_code、foreground 进程
hc read <t>             # 读屏幕与历史
hc send <t> "命令文本"  # 贴文本并回车（--if idle 仅空闲时发）
hc keys <t> ctrl+c      # 发按键：enter / esc / up / ctrl+c
hc interrupt <t>        # 发中断信号
```

### 3. 跨机执行与文件传输

```powershell
hc machine ls
hc exec --on <machine> "uname -a"
hc file read --on <machine> /path/to/file
hc run --bg --on <machine> --name remote-build -- "make test"
```

## Windows 实测要点

- **`hc run` 解析 `.cmd`/`.ps1` shim，`hc exec` 不会。** 启动 npm 全局命令（如 `pi`、`gemini`、`cursor-agent`）必须走 `hc run`，不能走 `hc exec`。
- **`hc wait --json` 超时不等于失败。** 运行中返回 `status: null`、`reason: "timeout"`、`ended: false`；进程或回合结束才返回 `ended: true`。
- **`hc send` 可能等待草稿。** 如果人在终端里打了半截字，`hc send` 会等待草稿超时（默认最长 60 秒）。
- **`hc kill` 不会自动 `rm`。** 结束后的终端留在 `hc ls --all` 里，确认无需再读屏后再 `hc rm <t>`。

## 文件

- `references/hc-commands.md`：完整命令速查与 Windows 实测记录。
