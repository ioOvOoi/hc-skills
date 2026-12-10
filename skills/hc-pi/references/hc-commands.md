# hc 命令速查（0.1.23 实机验证）

在 hc 终端里，`<t>` 可省略，默认指当前终端。

| 目的 | 命令 |
|---|---|
| 后台起一个终端并跑程序 | `hc run --bg --name <name> --cwd <dir> -- <cmd> [args]` |
| 前台跑、等它结束 | `hc run <cmd> [args]` |
| 列终端 | `hc ls`（`--all` 含已结束，`--table` 强制表格） |
| 看终端详情 | `hc get <t>` |
| 读屏幕与历史 | `hc read <t>` |
| 贴文本并回车 | `hc send <t> "<text>"`，`--if idle` 只在空闲时发 |
| 按键 | `hc keys <t> enter` / `esc` / `ctrl+c` / `up` |
| 等它停下来 | `hc wait <t> [--timeout ms]`，`--json` 拿结构化结果 |
| 等所有 helper | `hc wait --children all` / `any` |
| 中断 | `hc interrupt <t>` |
| 结束程序 | `hc kill <t>` |
| 删除已结束终端 | `hc rm <t>` |
| 给终端打标签 | `hc label <t> k=v` |
| 跨机执行 | `hc exec --on <machine> <cmd>`、`hc file read/write --on <machine>` |
| API 说明 | `hc schema` |
| 完整手册 | `hc --skill` |

## 已验证的坑（Windows 11，hc 0.1.23）

- `hc run --bg -- pi --version` 成功；`hc exec -- pi` 报 `spawn_failed: cannot start pi`，`hc exec -- pi.ps1` 报 os error 193。**启动 npm shim 只能走 `run`。**
- `hc wait --json` 返回 `{terminal, turn, status, ended, exit_code, signal, reason, children}`。运行中 `status: null`、`reason: "timeout"`；回合结束才 `ended: true`。不要拿 `reason: "timeout"` 当失败，循环等。
- `hc send` 可能等人写完草稿，最长数十秒；超时预算要留。
- `hc kill` 后终端还在列表里（结束态）；清理用 `rm`，但先确认没有未读输出。
- 每个 worker 是真实终端，占用 Herdr 的一个 pane；并发上限按屏幕空间定，默认 4。
