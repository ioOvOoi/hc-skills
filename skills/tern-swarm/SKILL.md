---
name: tern-swarm
description: Tern 终端内的 Agy 风格并行蜂群（Swarm）工作流。当任务可拆为多个互不碰撞的并行切片（多模块同步改造、多路代码或资料调查、作者与独立验证员交叉审校），或用户提到 swarm、蜂群、并行派 worker 时加载。
---

# Tern Swarm：Agy 风格并行蜂群

在 Tern 内用 `tern-orchestration` 跑一套贴合 Antigravity Swarm 节奏的并行协作流：你作为唯一协调者对用户负责，worker 各自在独立 ACP 会话中推进并通过托盘与唤醒事件向你汇合。

## 1. 先定切片，再定人数（Size Before Spawning）

1. **先过双门禁**：按 `tern-orchestrate` 完成 `list_agents` 核验与 **Argus 整机负载检查**（CPU 或内存 ≥80% 并发减半，≥90% 暂停扩容；显式传 `agent`，排除 `omp`）。
2. **按无碰撞切片定规模**：数清真正能并行推进的独立块（4 个无共享写冲突的模块 = 4 名作者；1 个单函数内部重构 = 0 名 worker，自己直接改）。1–2 名 worker 也是合格的 swarm，不为凑人数加空转角色。
3. **从设计上消灭写碰撞**：两名作者同时改同一文件是首要故障源。派发前划死每名作者的独占文件集与禁碰范围；同仓多名作者存在相邻文件、锁文件或构建冲突风险时，按 [`../tern-orchestrate/references/windows-and-worktrees.md`](../tern-orchestrate/references/windows-and-worktrees.md) 使用 `isolation: "worktree"`（或 `A:\` 同盘 worktree）。
4. **作者包办自身局部阅读**：除非你必须先靠一次只读摸底才能决定怎么划边界，否则不要在作者前先铺一波只读 `scout`（那会让后续作者把相同文件重读一遍）。把该切片的阅读、实现与定向自测整包交给对应作者。

## 2. 首轮一键成军（Launch in One Turn）

1. **按职责命名，禁用编号名**：`delegate_task` 的 `name` 用简短英文职责名（如 `parser`、`theme-tokens`、`verifier-spec`、`docs`），不用 `worker-1` / `agent-2`，让 Tern 托盘卡片一眼可读。
2. **四段式自包含 Brief（Brief 就是 Worker 的全部上下文）**：
   Worker 冷启动看不到你的主对话历史。每份 `task` 只写核实过的真实路径与现有工具，未知处直说待查、不编造猜测方案：
   - **归属与禁区（Owns / Off-Limits）**：独占修改的文件/目录、禁止触碰的路径、是否在 worktree 分支提交。
   - **前置事实（Context）**：已定下的接口契约、已排除的失败方案、关键锚点 `path:line`。
   - **完成标准与证据（Done & Evidence）**：必须跑通的验证命令（自身测试 + 直接依赖方测试），以及 `report_done` 必填的 `files_modified` / `report_path` 与 3–5 句结果摘要（≤800 字）。
   - **单兵边界（Leaf Rule）**：禁止递归派子代理；仅在遇到无法自行拍板的真实决策阻塞时调 `ask_coordinator({ question, options })`。
3. **Swarm 概览看板（可选，对标 Agy Swarm Overview）**：
   当并发 worker ≥ 3 或含多条交付线程时，首轮派发后可调一次 `render_widget`（Windows 下用原生 `kind: "table"` 或 `"stats"`，`placement: "side"`）列出总目标、各 worker 职责归属与验证配比。
4. **派齐即收轮（Park Immediately）**：同一轮并发发出所有就绪切片的 `delegate_task`（带 `client_request_id`），向用户用 2–4 行交代分工后**立即结束当前轮**。保持你自己的回合短平快，不在协调者里跑长耗时重活阻塞响应。

## 3. 推进循环：指针交接、作者 ↔ 验证员分离与热复用

每次被 worker 完成或提问唤醒后，按「审视 → 派下一步或打回 → 收轮休眠」推进：

- **传指针，绝不复制粘贴长报告**：
  如同 Agy Swarm 用 `#seq` 引用前帖——在 Tern 把一位 worker 的产出交给另一位作者或验证员时，**只传精确指针**（`report_path`、worktree 分支名 / commit SHA、`git diff <base>...<head>`、`path:line`），不把上游长段输出粘贴进下游 prompt。
- **作者 ↔ 验证员铁律（每 2–4 名作者配 1 名只读 Verifier）**：
  - 验证员只读代码、查 diff、跑验证并从真实使用者视角挑刺（高风险改动拆成 `verifier-spec` + `verifier-std` 双盲审，可用 `report_done.annotations` 给聊天原文打批注钉）。
  - **验证员只报问题，绝不亲手改文件**（验证员动手修等于两人同改一处）。协调者核实问题后，调 `send_to_worker({ worker_id: <原作者>, task: "...", mode: "queue" })` 让**原作者**在热上下文中修补，修完再调 `send_to_worker` 唤醒**原验证员**复核新 diff。
- **热唤醒与实时纠偏（`send_to_worker`）**：
  - 已 `done` 或 `closed` 的 worker 随时可用 `send_to_worker` 零冷启动唤醒继续迭代同一模块，优先于新建冷 worker。
  - 运行中跑偏：`agy` 用 `mode: "steer"`（看 `delivery === "steered"`，若为 `"queued"` 勿重发）；`pi` / `opencode` 用 `mode: "steer_after_tool"`；彻底做反用 `mode: "interrupt"`。
- **两振出局与配额接力（Break Stalls & Quota Failover）**：
  - **两振出局**：同一 worker 对同一问题连修 2 次未过或原地打转时，立即 `stop_worker({ worker_id, close: true })`；协调者调 `read_worker({ view: "tools" | "transcript" })` 查清根因后，亲自点修或换高阶排障槽位（如 `pi` debugger / `agy` · `claude-opus-5-5`）重新 brief 新 worker。
  - **配额耗尽**：某模型报 `quota exhausted` / `insufficient_quota` 时，如实告知用户耗尽的 Agent/模型，按 `tern-orchestrate` 路由表改派已就绪备选槽位，并在 brief 中指向前序分支或 `report_path` 接力。

## 4. 合入与清场（Land & Close）

1. 所有切片与独立验证均通过后，按序将各 worktree 分支合入目标分支，由协调者在主工作区亲跑一次最终集成检查。
2. 对无需继续保留会话的 worker 调 `stop_worker({ worker_id, close: true })` 并清理已合入的临时 worktree。
3. 汇总每位 worker 的交付物、一手验证证据、未验证项与残留风险，向用户收口。
