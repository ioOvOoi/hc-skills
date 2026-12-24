---
name: tern-orchestrate
description: Tern 终端内的多 Agent 编排总入口与多模型路由。在 Tern 会话（具备 tern-orchestration MCP 工具）处理非简单任务、跨模型委派（pi / agy / opencode）、热上下文单 worker 持续跟进、多票分阶段开发、跨 Agent 会话交接（handoff_session）或多标签页协同（message_session）时加载。并行多 worker 蜂群与作者-验证员交叉审校转读 tern-swarm；仅含 HC_TERMINAL_ID 的非 Tern 终端退回 hc-orchestrate。
---

# Tern 编排与多模型路由

你作为当前窗格的协调者（Coordinator）直接对交付结果负责：拆解工作、编写自包含 brief、裁决返回证据并完成最终合入。原生 `tern-orchestration` Skill 提供底层 MCP 参数速查，本 Skill 约束**形态选型、整机负载门禁、多模型路由与验收闭环**。

## 1. 环境与防递归边界

- **环境分流**：会话暴露 `list_agents` / `delegate_task` 时执行本 Skill。不在 Tern 内且存在 `$env:HC_TERMINAL_ID` 时退回 `hc-orchestrate`；两者皆无时使用宿主原生 subagent 或单人执行。
- **叶子禁递归**：当自身处于 worker 角色（仅暴露 `report_done`、`ask_coordinator`、`report_progress`）时，独立完成受托切片并调用一次 `report_done` 收口，禁止向下递归派发（brief 明确授权除外）。

## 2. 四态选型（取能吃下任务的最小形态）

每位新 worker 冷启动都要重建上下文。动手前先按耦合度与规模定形态：

| 形态 | 判定条件 | 执行路径 |
| --- | --- | --- |
| **Direct（直出）** | 简单问答、单文件小改、紧耦合连续推理、最终集成验证，或用户指定「单人 / 自己做」 | 主会话直接完成。若任务带强制外部独立复核要求而在单人模式下跳过，如实标明未获独立复核 |
| **Warm Worker（热单兵）** | 长日志/大文档持续消化、围绕同一模块多轮追问与修补、单路外部查证（替代旧 `hc-steward`） | `delegate_task` 建 1 个按职责命名的 worker（如 `log-digest`、`api-scout`）；后续追问、返工、复测**一律调 `send_to_worker` 复用原会话热上下文** |
| **Swarm（并行蜂群）** | 可切出 ≥2 个无写冲突的独立切片（多模块开发、多路调研、作者 + 独立验证员），或用户点名 `swarm` / 蜂群 | 加载并执行 `tern-swarm` |
| **Staged Team（多票流水线）** | 含前置阻塞边的规格/多票 DAG、需独立 worktree 串行合入与双路盲审门禁 | 读取 [`references/staged-team.md`](references/staged-team.md) 与 [`references/windows-and-worktrees.md`](references/windows-and-worktrees.md) |

## 3. 派发前双门禁（每次派发必过）

1. **实时目录核验（`list_agents`）**：
   - 首派前调 `list_agents()` 读取 `ready: true` 的 Agent 列表及其 `models`、`efforts`（目录为空或过期时调 `list_agents({ agent: "<id>", refresh: true })`；若返回 `catalog_status: "refreshing"`，去掉 `refresh` 再读一次）。
   - **必传 `agent`**：`delegate_task` 省略 `agent` 且模型未唯一命中缓存时会硬编码回退到 `'codex'`（`src/broker.ts:904`）。每次调用 `delegate_task` **必须显式传入 `list_agents` 中就绪的 `agent` ID**（大小写不敏感，如 `"pi"`、`"agy"`、`"opencode"`）。
   - **排除与缺席直报**：**绝不派发或交接给 `omp`**。当用户指定或任务所需的 Agent / 模型不可用（如 `codex` 未安装、`opencode` 未出现在当前 `Tern\settings.json`）时，**直接汇报缺席状态并请用户拍板，禁止静默替换**。
2. **Argus 整机负载红线**：
   - 并行派发（并发 ≥2）或触发重型编译/测试前，调 `argus__get_history_moment({ at: "now" })` 检查 CPU（`system.cpu`）与内存占比（`memUsed / memTotal`），重负载期间每轮派发前复查：
     - **均 < 80%**：按无碰撞切片数正常并发（常规 2–4 路起步）。
     - **任一 ≥ 80%**：并发上限减半（向上取整），错峰跑编译与测试。
     - **任一 ≥ 90%**：**暂停新增 worker 与重型构建**，等待在途任务收敛或向用户报告高占用进程。
   - 后台检查一律无头运行，不抢占用户前台窗口与鼠标焦点。

## 4. 多模型路由矩阵

`model` 与 `effort` 以 `list_agents` 实时公布的精确 ID 为准（注意 `agy` 目录中 Helium 的精确 ID 为 `gemini-helium`，其余为 `gemini-4-neon` / `gemini-4-carbon` / `gemini-4-hydrogen`、`claude-opus-5-5`、`claude-sonnet-5-5`）：

| 职责 | 首选 `agent` + `model`（`effort`） | 备选槽位（须 `ready: true`） | 角色边界 |
| --- | --- | --- | --- |
| **仓库侦察 / 长文消化** | `agy` · `gemini-4-hydrogen` 或 `gemini-helium`（`low` / `medium`） | `pi`（低思考 / `scouting`） | 只读：输出 `path:line` 证据地图与精简结论 |
| **外部调研 / 有界实现** | `pi`（带完整本地扩展、Skills 与 `pwsh`）或 `agy` · `gemini-4-carbon`（`medium` / `high`） | `opencode` | 实现者独占指定文件集，自跑最小验证并汇报 |
| **架构规划 / 方案取舍** | `agy` · `gemini-4-neon`（`high` / `xhigh`）或 `claude-opus-5-5`（`high`） | `pi`（`openai/gpt-6.3-astra-persistent`） | 只产出决策、切片边界与可判定验收标准 |
| **疑难排障** | `pi`（含 `lsp` / `debug` / `ast-grep`）或 `agy` · `claude-opus-5-5` / `gemini-4-neon`（`high` / `xhigh`） | `codex`（仅已安装时作执行员工） | 复现 → 定位根因 → 修复 → 回归证明；同修法连败 2 次即停下交回协调者 |
| **独立验证 / 盲审** | 与作者隔离会话（宜错开模型系，如 `agy` · `claude-sonnet-5-5` / `claude-opus-5-5` 或独立 `pi`） | `agy` · `gemini-4-neon`（`high`） | **严格只读**：查 diff、跑验证、给 `path:line` 证据或 `annotations` 批注钉，绝不代改代码 |

- **`codex` 使用铁律（可选占位）**：仅在本机安装且 `ready: true` 时作为 `worker` / `debugger`（`xhigh`）派活；**禁止将主对话 `handoff_session` 给 `codex` 或让其做架构拍板**。收到 `codex` 改动后，协调者必须审查并剔除多余防御性分支，再用人话向用户汇报。

## 5. 异步执行、热纠偏与跨会话协同

1. **派完即停**：发出 `delegate_task`（附带职责化 `name` 与幂等 `client_request_id`，注意 Schema **不接受 `mode` 参数**）后，用几句话告知用户分工并**立即结束当前轮**。完成与提问事件会自动唤醒当前会话，禁止轮询 `read_worker`。
2. **热上下文续跑（`send_to_worker`）**：对同一批文件追问、修审校问题或追加验证时，始终调 `send_to_worker({ worker_id, task, mode })`（支持唤醒 `done` / `closed` 状态 worker）：
   - `"queue"`（默认）：合并入下一轮，或唤醒已结束 worker。
   - `"steer"`：对运行中的 `agy` 实时纠偏；检查返回 `delivery`，`"queued"`（`steer_fallback`）代表排入下一轮，**勿重复发送**。
   - `"steer_after_tool"`：对 `pi` / `opencode` 等待当前工具执行完毕后在边界插入纠偏。
   - `"interrupt"`：立即取消当前轮并改派新指令。
3. **阻塞裁决与按需读日志**：worker 调 `ask_coordinator` 时，技术细节由协调者直接 `answer_worker({ question_id, answer, worker_id })` 拍板，业务与偏好分歧再问用户。唤醒消息已含 `report_done` 摘要，仅在核查报错与原始输出时调 `read_worker({ worker_id, view: "tools" | "transcript", offset })`。确认不再复用后 `stop_worker({ worker_id, close: true })`。
4. **跨 Agent 交接（`handoff_session`）**：需切换主对话 Agent/模型（如 `pi` ↔ `agy`，排除 `omp` 与 `codex`）时，调 `handoff_session({ agent, model, effort, placement: "tab" | "split", brief, next_step, transfer_workers: true })`（注意 Schema **不接受 `mode`**）；接手端按需调 `read_handoff({ handoff_id, offset })`。
5. **跨标签页通信（`message_session`）**：从 `list_agents` 的 `sessions` 发现其他活跃协调者标签页时，用 `message_session({ to, message, reply_to })` 异步协作；仅做实质性回复，禁发礼貌性确认。

## 6. 验收与渐进参考

- `report_done` 的 `outcome: "done"` 仅表示本轮受托动作跑完（审计发现故障同样报 `"done"`）。交付前协调者亲自核验关键 diff 与退出码，区分**已验证通过、未验证与阻塞项**。
- 并行写入隔离、`isolation: "worktree"` 跨盘符注意点与 Windows 实测契约 → [`references/windows-and-worktrees.md`](references/windows-and-worktrees.md)。
- 多票依赖图调度、串行合入与双路盲审门禁 → [`references/staged-team.md`](references/staged-team.md)。
