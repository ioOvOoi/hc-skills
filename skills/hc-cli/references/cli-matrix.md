# 外部 CLI 启动与参数矩阵（Windows 11 / hc 0.1.23 实测）

所有 CLI 均通过 `hc run --bg` 启动（支持解析 `.exe`、`.cmd`、`.ps1` shim；禁止用 `hc exec`）。

| CLI 名称 | 实际可执行文件 | 一次性非交互命令（`run`） | 默认只读参数 | 显式 `--write` 参数 | 可选透传参数 |
|---|---|---|---|---|---|
| `agy` | `agy.exe` | `agy ... --print "<prompt>"` | `--mode plan` | `--mode accept-edits` | `--model <M>`、`--effort <L>`、`--sandbox` |
| `codex` | `codex.exe` | `codex exec ... "<prompt>"` | `-s read-only` | `-s workspace-write` | `-m <M>` |
| `gemini` | `gemini.cmd` / `gemini.ps1` | `gemini -p "<prompt>" ...` | `--approval-mode plan` | `--approval-mode auto_edit` | `-m <M>`、`-s` |
| `cursor-agent` | `cursor-agent.cmd` | `cursor-agent --print ... "<prompt>"` | `--mode plan` | （不带 `--mode plan`） | `--model <M>` |

> 别名：`cursor` 会自动映射到 `cursor-agent`（`cursor.cmd` 是 Cursor IDE，不是终端 agent）。

## 安全边界

- **绝不默认开启自动全放行参数**：`agy --dangerously-skip-permissions`、`gemini --yolo`、`cursor-agent --force`、`codex -a never` 均不作为默认值。
- **报告文件契约**：`run` 会在 prompt 末尾要求将最终结论写入 `<out>/<name>.md`。返回 JSON 中的 `reportExists: true` 表示文件已生成，仍需人工或主会话复核内容；未写文件时返回 `tail`（屏幕最后 120 行）供兜底读取。

## 已知坑（Windows 11）

1. **OSC 7501 缺失**：外部 CLI 通常不向 hc 上报 `idle/done` 状态，因此 `run` 依赖进程退出（`ended === true`），而不是 `status === "idle"`。
2. **首次登录 / 信任目录提示**：如果某 CLI 尚未登录或首次进入新目录，一次性模式可能卡住直至超时。此时用 `hc read <name>` 查看提示，或切到 `spawn` 交互模式在 Herdr app 里人工完成一次确认。
3. **长文本与引号转义**：`gemini` 和 `cursor-agent` 通过 `.cmd`/`.ps1` shim 转发参数，多行文本或双引号容易在 Windows 命令行里被截断或拆坏。`hc-cli.mjs` 对含换行或超过 1500 字符的 prompt 自动写入 `<out>/<name>.prompt.md`，CLI 参数只传短指令。
4. **终端清理**：`run` 结束后保留 `finished` 记录方便你 `hc read`；传 `--rm` 可在结束后自动执行 `hc rm`。
