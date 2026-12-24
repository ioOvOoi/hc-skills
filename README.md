# hc-skills（`tern` 分支：纯 Tern 编排与 Agy Swarm 工作流）

面向 Windows + **Tern 终端**（`spiwar/tern-orchestration` ACP 底座）深度重构的多 Agent 编排技能集，通过 **Magpie Library** 统一分发给 `pi`、`agy`（Antigravity）、`opencode`、`claude` 等 Agent。

> 原 Herdr（`hc.exe` / `hc-pi` / `hc-cli`）10 技能 + 脚本版完整保留在 `master` 分支；本 `tern` 分支抛弃 PTY 轮询与手工脚本沉没成本，全部切换为原生 ACP 会话编排。

## 技能分工（最小完备集合）

| Skill | 来源 | 职责 |
| --- | --- | --- |
| `tern-orchestration` | 插件自带（不覆盖） | `tern-orchestration` MCP 12+3 个底层工具参数契约 |
| `tern-visuals` | 插件自带（不覆盖） | Tern 富媒体、图表与 Widget 渲染规范（`managed-by: tern-orchestration`） |
| **`tern-orchestrate`** | 本分支核心入口 | 环境分流（Tern vs Herdr）、四态选型（`Direct` / `Warm Worker` / `Swarm` / `Staged Team`）、`list_agents` + **Argus 80%/90% 负载门禁**、多模型路由（`pi` / `agy` / `opencode`，排除 `omp`，`codex` 仅留干活占位）、热上下文 `send_to_worker` 与 `handoff_session` / `message_session` |
| **`tern-swarm`** | 本分支并行剧本 | 贴合 **Antigravity Swarm** 的并行协作流：按无碰撞所有权切片定规模、职责命名、四段式自包含 Brief、指针式交接（不粘贴长日志）、1:2–4 作者 ↔ 只读验证员分离与两振出局纠偏 |

渐进披露参考（位于 `skills/tern-orchestrate/references/`）：
- [`windows-and-worktrees.md`](skills/tern-orchestrate/references/windows-and-worktrees.md)：`isolation: "worktree"` 行为、`C:\` `%TEMP%` 跨盘符注意事项与 `A:\` 同盘 worktree 替代方案、`broker.ts` 省略 `agent` 回退 `'codex'` 陷阱、权限 `mode` 窗格继承与 Steering 方言差异。
- [`staged-team.md`](skills/tern-orchestrate/references/staged-team.md)：带前置依赖图（DAG）的四阶段流水线（`Plan → Isolated Build → Serial Merge Gate → Dual Blind Verification`）。

## 安装与 Magpie 同步

```powershell
cd A:\Workspace\hc-skills
git switch tern
pwsh -File .\install.ps1
```

只读自检（校验 YAML frontmatter、内部引用、Magpie 同步状态及与本机 `tern-orchestration/src/` 源码契约的一致性）：

```powershell
C:\Users\Zhannan\.bun\bin\bun.exe test .\tests\verify-tern-skills.test.mjs
```

## 目录结构

```text
skills/
├── tern-orchestrate/
│   ├── SKILL.md
│   └── references/
│       ├── staged-team.md
│       └── windows-and-worktrees.md
└── tern-swarm/
    └── SKILL.md
tests/
└── verify-tern-skills.test.mjs
install.ps1
README.md
```

## 设计来源与致谢

- **Tern & `tern-orchestration`**（`spiwar/tern-orchestration` `0.1.0`）— 原生 ACP 多 Agent Broker、实时托盘、内置 Git Worktree、Steering Bridge 与跨 Agent 会话交接底座。
- **Google Antigravity (`agy`) 内置 Swarm 设计** — 协调者短回合休眠、按无写碰撞切片定规模、职责化命名、指针交接与「验证员只报不改、作者热修」的协作纪律。
- **`ioOvOoi/hc-skills`（`master` 分支）** — 多模型能力与成本匹配、Argus 整机负载红线、Matt 分阶段集成门禁与双路独立盲审（`Standards` + `Spec`）。

## License

MIT
