# hc-skills

给 pi 用的 `hc`（herdr-core）派发 skill：把任务交给另一个 pi 会话，终端在 Herdr app 里可见、可接管。

## 为什么

`pi-herdr-agents` 这类 subagent 插件做的事，`hc` 已经能直接做：起终端、送文本、等回合、读屏幕、杀进程。少一层扩展就少一层升级和维护成本。

这个仓库只放一层薄封装：

- 一个 `SKILL.md`（按需加载，不占常驻上下文）；
- 一个零依赖的 Node 脚本，负责 `spawn → send → wait → 读报告 → kill` 的固定顺序和超时；
- `install.ps1` 把 skill 装到 `~/.pi/agent/skills/hc-pi`，再往 `APPEND_SYSTEM.md` 加一段短指针。

## 安装

```powershell
git clone https://github.com/ioOvOoi/hc-skills A:\Workspace\hc-skills
cd A:\Workspace\hc-skills
pwsh -File .\install.ps1
```

前提：`hc` 在 PATH，`node` 在 PATH，pi 在 hc 终端里运行（`$env:HC_TERMINAL_ID` 有值）。重开 pi 会话后生效。

## 用法

```powershell
$S = "$env:USERPROFILE\.pi\agent\skills\hc-pi\scripts\hc-pi.mjs"

node $S spawn review-auth --cwd A:\repo
node $S ask review-auth --file A:\brief.md --out A:\reports
node $S fanout A:\jobs.json --max 4 --out A:\reports
node $S stop review-auth
```

`ask` 返回 `ok / stage / report / content`。`stage: done` 只代表报告文件存在，内容仍要自己复核。

## 规则

- 启动用 `hc run --bg`，不用 `hc exec`：前者会解析 `.cmd` shim，后者在 Windows 上启动不了 `pi.cmd`（实测）。
- 任务不放在启动参数里。等 worker 空闲再 `send`，否则 `wait` 会立刻返回。
- 完成不等于 `done`。brief 里强制要求写报告文件；`ok` 只是文件存在。
- 一个 worker 一件事，brief 末尾自动加“不要再派发子任务”。
- 每个 worker 是真实终端，占一个 pane；`--max` 默认 4。

## 文件

```
skills/hc-pi/
├── SKILL.md
├── scripts/hc-pi.mjs
└── references/
    ├── hc-commands.md      # hc 常用命令与已验证的坑
    └── flow.md             # jobs.json / result.json / 错误阶段
install.ps1
```

## 设计来源

思路来自这些公开仓库的评审，代码为独立实现：

- [DeevsDeevs/agent-system](https://github.com/DeevsDeevs/agent-system) — `hc` / `hc-flow`：先 ready 再 send、`flow.mjs` 脚本化派发（Apache-2.0）。
- [arronKler/herdr-skills](https://github.com/arronKler/herdr-skills) — 投递确认状态机、job 持久化、worktree 隔离（MIT）。
- [bext1998/herdr-core-skills](https://github.com/bext1998/herdr-core-skills) — hc 命令规格与 Windows/PowerShell 细节（MIT）。
- [cheahhl814/herdr-lab](https://github.com/cheahhl814/herdr-lab) — “`done` 不算完成”、收据式验证（MIT）。
- [fermat0118/TACT](https://github.com/fermat0118/TACT) — 监督者跨 CLI 派活的协议形状（MIT）。

## License

MIT
