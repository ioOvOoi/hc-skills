# 多票流水线与双路独立盲审（Staged Team）

当任务带有规格文档、前置依赖图（DAG）或跨模块高风险合入要求时，按以下四阶段推进。每阶段以可核验产物放行下一阶段，不把整张依赖图一次性全量派发。

## Stage 1 — Plan（拆票与定界）

1. 先核查现有代码与规格；简单清晰的单票跳过重复规划，复杂多模块变更派 1 名只读 `planner`（推荐 `agy` · `gemini-4-neon` / `claude-opus-5-5` 或 `pi`）。
2. `planner` 产出票据清单：每张票写明**票号、前置阻塞票、独占写入路径、可判定验收命令**。
3. **放行条件**：协调者确认依赖无环、写入路径在同一波次内互不重叠，且需要用户拍板的业务分歧已确认完毕。

## Stage 2 — Isolated Build（按就绪波次并发开发）

1. **就绪判定**：仅当前置票**已合入集成分支并通过集成验证**时，下游票才算就绪（前置票仅调了 `report_done` 但尚未合并时，下游继续等待）。
2. **并发与隔离**：先过 `tern-orchestrate` 的 Argus 负载门禁；每张就绪写票分配独立 worktree（见 [`windows-and-worktrees.md`](windows-and-worktrees.md)）与按票命名的作者 worker（如 `t1-schema`、`t2-api`）。
3. **作者自验**：作者在同一会话内完成编码、运行本票与直接下游测试、在 worktree 分支提交，并在 `report_done` 交回分支名、commit SHA 与测试退出码。同一故障连修 2 次未过即停下交回协调者。

## Stage 3 — Serial Merge & Integration Gate（串行合入过门）

1. 协调者（或独占集成工作区的单个 `integrator` worker）按依赖拓扑顺序**逐票合入**已核验的 commit，绝不让多名 worker 同时对集成分支做 `git merge`。
2. 每合入一票，立即在集成工作区运行最小有效集成测试：
   - **通过**：释放依赖该票的下一波就绪票（新 worktree 必须从**更新后的集成 HEAD** 切出）。
   - **冲突或回归**：保留现场，暂停受影响的下游边，用 `send_to_worker` 唤醒原票作者对齐最新集成基线修复并复测。

## Stage 4 — Dual Blind Verification（双路盲审与交付）

全部票据合入集成分支后，锁定基准 SHA 与当前集成 HEAD（含未提交快照），并行派 **2 名互不共享结论的只读验证员**：

- **`verifier-std`（规范与安全）**：核对仓库 `AGENTS.md`、`CODING_STANDARDS.md`、信任边界校验、错误处理与测试真实性，揪出过度防御分支（`anti-defensive-programming`）或无证据兜底。
- **`verifier-spec`（需求与契约）**：逐条映射用户原始需求与规格验收项，列出遗漏行为、越界修改或未覆盖的边界条件（无原始规格处标明未审原因，不伪造通过）。

验证员可通过 `report_done({ annotations })` 将 P0–P2 问题直接钉在对话原文上，**严禁自行改代码**。协调者复核两条报告、剔除误报后，若有真问题则用 `send_to_worker` 派原作者（或新建专职修复 worker）修补并对新 diff 复验；全部过门后清理已合并的临时 worktree，向用户交付最终 SHA、验证证据与残留风险。
