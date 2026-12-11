# hc-skills

给 pi 用的 `hc`（herdr-core）三件套 skill：按职责拆分为通用终端底座、pi 派活、外部 AI CLI 调度。所有终端在 Herdr app 里可见、可接管，零第三方依赖，Windows 11 实测可用。

## 三个 Skill

| Skill | 职责 | 什么时候用 | 脚本 |
|---|---|---|---|
| `hc` | 通用持久化终端底座 | 后台跑服务/构建/测试、控制已有终端、跨机 `exec`/`file` | 原生 `hc` 命令 |
| `hc-pi` | pi 派给另一个 pi | 并行、隔离目录、长任务、替代 subagent 插件 | `scripts/hc-pi.mjs` |
| `hc-cli` | pi 驱动外部 AI CLI | 调用 `agy`、`codex`、`gemini`、`cursor-agent` | `scripts/hc-cli.mjs` |

三个 skill 的触发词互斥，各自目录独立自包含，不会互相 import 导致单装报错。

## 安装

```powershell
git clone https://github.com/ioOvOoi/hc-skills A:\Workspace\hc-skills
cd A:\Workspace\hc-skills
pwsh -File .\install.ps1
```

按需只装部分（装 `hc-pi` 或 `hc-cli` 时会自动补装 `hc` 底座）：

```powershell
pwsh -File .\install.ps1 -Only hc-pi
```

- 备份统一写入 `%USERPROFILE%\.pi\agent\skill-backups\`，不留在 `skills/` 目录内，避免被 pi 递归扫描造成同名冲突。
- 全局 `APPEND_SYSTEM.md` 写入路由指针与默认派发策略（超过两个文件/需独立评审/可并行/长任务优先派给 `hc-pi`），安装前自动备份。
- 前提：`hc`、`node` 在 PATH，pi 运行在 hc 终端里（`$env:HC_TERMINAL_ID` 有值）。重开 pi 会话生效。

## 用法速览

### 1. 通用终端（`hc`）

```powershell
hc run --bg --name dev-web --cwd A:\repo -- npm run dev
hc wait dev-web --output "ready" --timeout 60
hc read dev-web
hc kill dev-web
```

### 2. 派给另一个 pi（`hc-pi`）

```powershell
$P = "$env:USERPROFILE\.pi\agent\skills\hc-pi\scripts\hc-pi.mjs"
node $P profiles
node $P spawn auth --profile reviewer --cwd A:\repo
node $P ask main.reviewer-auth --file A:\brief.md --out A:\reports
node $P fanout A:\jobs.json --max 4 --out A:\reports
node $P stop main.reviewer-auth --rm
```

- **三层分离**：角色提示词直接读 `~/.pi/agent/agents/*.md`（或项目 `.pi/agents/*.md`，自动剥离 frontmatter 后通过 `--append-system-prompt` 注入）；模型与插件/工具对照 map 读 `~/.pi/agent/hc-pi-profiles.json`，模型和提示词分开维护。
- **父子命名与保活**：终端名 `<父>.<角色>-<slug>`，pi 会话名 `[父] 角色: slug`（`--name`），标签 `role` / `parent` / `profile`；默认传 `--outlive-parent`，主 pi 重启不杀在跑 worker。
- **按 worker 控制插件（可减、可全禁、可追加默认没有的）**：支持 `--ext inherit|none|a,b`、`--add-ext a,b`、`--no-skills` / `--skill`、`--no-mcp`、`--no-context-files`、`--tools` / `--exclude-tools`、`--approve` / `--no-approve`。

### 3. 驱动外部 CLI（`hc-cli`）

```powershell
$C = "$env:USERPROFILE\.pi\agent\skills\hc-cli\scripts\hc-cli.mjs"
node $C probe
node $C run agy rev-auth --cwd A:\repo "只读审查 auth 模块并写报告。" --out A:\reports
node $C run codex chk-api --cwd A:\repo --file A:\brief.md --out A:\reports
node $C run gemini sum-doc --cwd A:\repo "总结架构文档。" --out A:\reports
node $C run cursor-agent plan-ui --cwd A:\repo "列出重构方案。" --out A:\reports
```

- `hc-cli` **默认只读**（`agy --mode plan`、`codex exec -s read-only`、`gemini --approval-mode plan`、`cursor-agent --mode plan`）；允许修改文件需显式加 `--write`。
- `run` 走一次性非交互模式，以进程退出码判断完成，不依赖外部 CLI 上报 OSC 7501。
- 超过 1500 字符或含换行的 prompt 自动写入 UTF-8 文件，绕开 Windows 32K 命令行限制与 `.cmd`/`.ps1` 引号转义问题。

## 目录结构

```
skills/
├── hc/
│   ├── SKILL.md
│   └── references/hc-commands.md
├── hc-pi/
│   ├── SKILL.md
│   ├── profiles.example.json
│   ├── scripts/hc-pi.mjs
│   └── references/flow.md
└── hc-cli/
    ├── SKILL.md
    ├── scripts/hc-cli.mjs
    └── references/cli-matrix.md
examples/jobs.example.json
install.ps1
```

## 设计来源

思路来自公开仓库评审与多 agent 架构审查，代码为独立实现：

- [DeevsDeevs/agent-system](https://github.com/DeevsDeevs/agent-system) — `hc` / `hc-flow`（Apache-2.0）。
- [arronKler/herdr-skills](https://github.com/arronKler/herdr-skills) — 投递状态机与 job 持久化（MIT）。
- [bext1998/herdr-core-skills](https://github.com/bext1998/herdr-core-skills) — hc 命令规格与 Windows 细节（MIT）。
- [cheahhl814/herdr-lab](https://github.com/cheahhl814/herdr-lab) — 能力探测与收据式验证（MIT）。
- [fermat0118/TACT](https://github.com/fermat0118/TACT) — 跨 CLI 派活协议形状（MIT）。

## License

MIT
