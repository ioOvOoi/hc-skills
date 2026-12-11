# hc 命令速查（0.1.23 实机验证）

在 hc 终端里，`<t>` 可省略，默认指当前终端。权威定义以本机 `hc --skill` 与 `hc schema` 为准。

| 目的 | 命令 |
|---|---|
| 后台起一个终端并跑程序 | `hc run --bg --name <name> --cwd <dir> -- <cmd> [args]` |
| 前台跑并等它结束 | `hc run <cmd> [args]` |
| 列终端 | `hc ls`（`--all` 含已结束，`--table` 强制表格） |
| 看终端详情 | `hc get <t> --json` |
| 读屏幕与历史 | `hc read <t>` |
| 贴文本并回车 | `hc send <t> "<text>"`（`--if idle` 只在空闲时发） |
| 发按键 | `hc keys <t> enter` / `esc` / `ctrl+c` / `up` |
| 等它停下来 | `hc wait <t> [--timeout s]`（`--json` 拿结构化结果，`--output X` 等输出） |
| 等所有 helper | `hc wait --children all` / `any` |
| 传文件到终端旁 | `hc put <t> <file>` |
| 中断 | `hc interrupt <t>` |
| 结束程序 | `hc kill <t>` |
| 删除已结束终端 | `hc rm <t>` |
| 给终端打标签 | `hc label <t> k=v` |
| 跨机执行与文件 | `hc exec --on <m> <cmd>`、`hc file read\|write\|edit --on <m> <path>` |
| 完整手册与 Schema | `hc --skill`、`hc schema` |

## 已验证的坑（Windows 11，hc 0.1.23）

1. **Shim 解析差异**：`hc run --bg -- pi --version` 退出码 0；`hc exec -- pi` 报 `spawn_failed: cannot start pi`，`hc exec -- pi.ps1` 报 os error 193。启动 `.cmd`/`.ps1` 包装命令只能走 `hc run`。
2. **`wait --json` 结构**：返回 `{terminal, turn, status, ended, exit_code, signal, reason, children}`。程序运行中 `reason: "timeout"`、`ended: false`；非 pi 程序通常不上报 OSC 7501，`status` 恒为 `null`，不能靠 `status === "idle"` 判断完成。
3. **草稿等待**：`hc send` 在人正在输入草稿时会等待（`draft_wait` 默认 60 秒），调用超时预算需留余量。
4. **终端残留**：`hc kill` 后终端变为 `finished` 状态，仍在 `hc ls --all` 列表里；确认日志已读再 `hc rm <t>`。
5. **并发与屏幕空间**：每个终端都是 Herdr app 里一个真实 pane，避免一次起过多终端挤爆界面。
