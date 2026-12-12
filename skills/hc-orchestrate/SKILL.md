---
name: hc-orchestrate
description: 主会话处理非简单任务时，先决定是否拆分、选用哪些执行方式及怎样验收。软件工程默认使用 Matt 工作流。涉及规格、开发票依赖、worktree、合并验收、并行调查、独立评审或故障恢复时先读本入口。子会话、简单问答和局部小改跳过。
---

# 多 Agent 编排

管理 pi 子会话时，主动判断是否有命令能解决当前问题。接手、任务切换、上下文紧张、资源变化、异常和收尾时，若已安装 hc-pi，按需读该 Skill 目录中的 `references/commands.md`。先在原会话处理并核对结果。仅安装入口时，缺少执行 Skill 就按当前能力操作。

收到明确的子任务或有 caller_ping 时，只执行分配范围，按约定交报告，禁止递归派发。其余情况由主会话负责决策与验收。

软件工程任务默认先读 [Matt 工作流](references/matt-workflow.md)，从已有需求、规格、任务票或差异进入。多票计划与执行先读[票据调度](references/ticket-execution.md)和[工作树](references/worktree-lifecycle.md)。每票独立工作树，串行合并，集成验证通过才释放下游。交付前按[审核规则](references/review-gates.md)并行检查规范和需求。其他任务使用下面的通用流程。

1. 先确定用户目标、禁止事项和能证明完成的证据。用户指定单独执行时遵从。紧密串行、无法隔离或拆分开销超过收益时直接完成。
2. 默认派发独立调查、可并行实现及交叉评审。主会话保留关键决策，同步推进不依赖返回结果的工作。只读当前步骤需要的资料。
3. 按下表选择参考文件。实际使用某种工具前再读取对应执行 Skill。不要把同一任务同时派给多个后端，独立复核除外。
4. 派发后确认任务已启动。收齐结果后检查原始证据，统一回复用户。区分已完成、未验证和阻塞项。

| 当前问题 | 按需读取 |
| --- | --- |
| 怎样写独立任务 | [派发说明](references/delegation.md) |
| 哪个角色、模型或后端 | [角色路由](references/role-routing.md) |
| 哪些分支可以并行 | [协作流程](references/workflows.md) |
| 多人写代码或需要工作树 | [隔离](references/isolation.md) |
| 判定交付是否可信 | [验收](references/verification.md) |
| 阻塞、超时、失联 | [恢复](references/recovery.md) |
| 限制并发、时间或费用 | [成本](references/cost-control.md) |
