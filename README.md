# hc-skills

给 pi 用的 `hc`（herdr-core）技能集，覆盖通用终端、pi 派发、角色配置和外部 AI CLI 调度。所有终端在 Herdr app 里可见、可接管，零第三方依赖，Windows 11 实测可用。

## 本地执行与持久管家

按 [管家操作](skills/hc-steward/SKILL.md) 建档、接续和验收。按 [成本路由](skills/hc-routing/SKILL.md) 配置允许的模型、单价和预算。派发前检查项目配置来源和工作树。管家角色需要读取文件和写入报告的权限，提示词无法限制写入目录。

可选的 [本地 worker 示例](examples/local-worker.json) 是一个角色对象。按本机 pi 注册信息修改，然后加入配置的 profiles.local-worker。仅在允许本地推理时为派发进程设置 HC_ALLOW_LOCAL=1，并指定该角色。脚本不会启动推理服务。服务探测只确认模型列表，不保证工具调用可用。先在临时目录验证写入、运行和报告，再交给它独立开发任务。不要在游戏期间启用。本开关只约束配置了 localService 的角色。

## 为当前任务指定模式

默认自动选择。以下命令由 pi 加载 Skill，参数由主会话转交脚本。

```text
/skill:hc-swarm --max 6 并行调查性能瓶颈
/skill:hc-swarm --steward --review 只读审核当前改动
/skill:hc-team --steward --max 4 实现接口迁移
/skill:hc-steward 整理构建日志并持续跟进
/skill:hc-solo 独立修复这个拼写错误
```

显式模式由提示词约束。mode.mjs 校验蜂群和团队每批实际执行的终端、报告与回收。团队跨阶段依赖和单人禁派由主会话遵守。

## 十个 Skill

| Skill | 职责 | 什么时候用 | 脚本 |
|---|---|---|---|
| `hc` | 通用持久化终端底座 | 后台跑服务/构建/测试、控制已有终端、跨机 `exec`/`file` | 原生 `hc` 命令 |
| `hc-swarm` | 蜂群 | 调查与交叉审核 | [SKILL.md](skills/hc-swarm/SKILL.md) |
| `hc-team` | 团队 | 分票开发与集成 | [SKILL.md](skills/hc-team/SKILL.md) |
| `hc-solo` | 单人 | 禁止委派 | [SKILL.md](skills/hc-solo/SKILL.md) |
| `hc-steward` | 持久管家 | 同任务复用、派发与恢复 | [SKILL.md](skills/hc-steward/SKILL.md) |
| `hc-routing` | 模型路由 | 成本、升级和降级 | [SKILL.md](skills/hc-routing/SKILL.md) |
| `hc-orchestrate` | 按需编排 | 主会话处理非简单任务 | [SKILL.md](skills/hc-orchestrate/SKILL.md) |
| `hc-pi-setup` | 配置角色和插件 | 初始化、迁移和诊断 | `SKILL.md` |
| `hc-pi` | pi 派给另一个 pi | 并行、隔离目录、长任务、替代 subagent 插件 | `scripts/hc-pi.mjs` |
| `hc-cli` | pi 驱动外部 AI CLI | 调用 `agy`、`codex`、`gemini`、`cursor-agent` | `scripts/hc-cli.mjs` |

任何安装组合都包含 hc-orchestrate。单独安装入口时只提供编排指引，不会安装执行脚本。安装 hc-pi、hc-pi-setup、hc-steward、hc-routing、hc-team 或 hc-swarm 将补齐十个 Skill。首次安装补入缺失的 steward 角色与配置，已有角色保留。参见[调研和试验设计](docs/steward-research.md)。首次使用请先运行 `/skill:hc-pi-setup` 检查本机模型和角色。

## 主动管理 pi 会话

[命令选择与验收](skills/hc-pi/references/commands.md) 按任务状态引导主会话管理原有 pi 子会话。支持按需发现命令、检查消耗、调整推理、压缩上下文和重载资源。由主会话判断执行时机，不启动后台监控。

## 软件工程工作流

[hc-orchestrate](skills/hc-orchestrate/references/matt-workflow.md) 默认按 Matt 的工程方法选择阶段。已有规格或任务票时直接从当前阶段开始。非工程任务沿用通用编排。

支持 pi Git 安装的 `git:github.com/mattpocock/skills`。用 `pi list` 核对来源。带 `disable-model-invocation: true` 的原版命令仍由用户显式启动，例如 `/skill:implement-spec`。未显式启动时采用本地编排规则，不修改上游。

工作树由主会话按授权创建和回收。派发器不会自动执行 Git 操作。开发票须通过集成验证才释放下游，报告依赖只用于证据交接。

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
- `APPEND_SYSTEM.md` 只保留触发规则，更新前备份。新会话按任务读取 `hc-orchestrate`，再选择所需参考文档和执行 Skill。安装器不改标记以外的个人规则。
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
$child = node $P spawn auth --profile reviewer --cwd A:\repo | ConvertFrom-Json
if (!$child.ok) { throw $child.detail }
node $P ask $child.terminal --file A:\brief.md --out A:\reports
node $P fanout A:\jobs.json --max 4 --out A:\reports
# 需要多轮时 ask 加 --keep，最后一轮省略该参数。
```

- **三层分离**：角色提示词直接读 `~/.pi/agent/agents/*.md`（或项目 `.pi/agents/*.md`，自动剥离 frontmatter 后通过 `--append-system-prompt` 注入）；模型与插件/工具对照 map 读 `~/.pi/agent/hc-pi-profiles.json`，模型和提示词分开维护。
- **父子命名与保活**：父对话下按地址管理，pi 会话名 `[Sub]Reviewer.auth`（`--name`），标签 `role` / `parent` / `profile`；默认传 `--outlive-parent`，主 pi 重启不杀在跑 worker。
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

## 并行调查后复核

在仓库根目录执行 `node .\skills\hc-pi\scripts\hc-pi.mjs fanout .\examples\dependencies.json --cwd $PWD.Path --max 2 --out (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))`。scope 与 checks 分别读说明和安装脚本。audit 依赖两份报告，负责找出不一致。主会话核对报告中的行号。详见[设计依据](docs/multi-agent.md)。

## 目录结构

```
skills/
├── hc/
│   ├── SKILL.md
│   └── references/hc-commands.md
├── hc-orchestrate/
│   ├── SKILL.md
│   └── references/
├── hc-pi-setup/SKILL.md
├── hc-pi/
│   ├── SKILL.md
│   ├── profiles.example.json
│   ├── scripts/hc-pi.mjs
│   ├── scripts/schedule.mjs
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
