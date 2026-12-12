# 持久管家是否值得引入

建议试行按任务复用的 Flash 执行会话。Astra Low 直接接收用户要求、裁决歧义并验收。先沿用主会话派发规则，等有成本和质量数据再决定是否允许管家派发。

## 一手资料

- [DeepSeek 原型](https://github.com/deepseek-ai/dsh-superagent-prototype) 面向单仓库的 GitHub 和飞书事件。[设计文章](https://x.com/i/article/2116829218935857152) 全文未获取。README 明确区分公开原型、内部实现和设计愿景。以下仅描述原型。
- [设计原则](https://github.com/deepseek-ai/dsh-superagent-prototype/blob/main/docs/000-philosophy.md) 优先节约人的注意力。[领域模型](https://github.com/deepseek-ai/dsh-superagent-prototype/blob/main/docs/001-domain.md) 让任务拥有独立于执行会话的状态。[执行机制](https://github.com/deepseek-ai/dsh-superagent-prototype/blob/main/docs/003-execution.md) 为每票建立执行会话和目录，主会话使用较小工具集。票内追问由执行者处理，越界时交还。没有从中找到指定强弱模型搭配能省钱的证据。
- [RouteLLM](https://lmsys.org/blog/2024-07-01-routellm/) 在约 95% GPT-4 表现下报告 MT-Bench、MMLU、GSM8K 分别节约超过 85%、45%、35%。这是查询路由实验，无法预测长任务成本。
- [Anthropic 的研究系统](https://www.anthropic.com/engineering/multi-agent-research-system) 观察到单 Agent 和多 Agent 分别约消耗普通聊天的 4 倍和 15 倍 Token。分母相同，不可把 15 倍理解为相对单 Agent。
- [多 Agent 扩展研究](https://arxiv.org/abs/2512.08296) 报告相对单 Agent 的表现变化从可拆分金融推理的 +80.8% 到顺序规划的 −70.0%。这是不同任务的极值。

## 证据与实施边界

原型 README 明示 “Some designs discussed in the article are directions for future development and are not implemented in this prototype.” 因此无法确认原文是否推荐常驻管家、模型分级或特定成本目标，也不能据此推断内部部署方式。

本轮仅调研，管家、自动派发和事件唤醒均未实施。未测本机费用。试验时优先取供应商实际扣费。按量估算时，各模型每个独立计费项的 Token 数乘以该项每百万 Token 单价再除以一百万，统一币种后求和。缺单价时只报用量，订阅额度另记。

## 试验方案

简单问题直接回答。单次调查派临时执行者。长任务需要复用证据时，主会话保留一个 Flash 管家。独立复核直接向主会话报告。主会话给管家目标、约束、验收条件和可写范围。管家保存任务编号、版本、进度、证据路径、失败尝试和下一步。同任务可续接，换目标或版本变化先重验。结束时保留记录并关闭进程。

首轮用现有 ask --keep 分段复用。文件和日志留在原处，管家只报结论、反证、证据位置和待裁决问题。主会话独立抽检原始结果。冲突、越权、两次失败或预算触顶时暂停升级。现有同步调用不会自动唤醒主会话。

选阅读调查、顺序修复、跨轮追加需求各三例。同一快照、验收条件和预算下比较 Astra Low 直接执行、按需临时 Flash、按任务复用 Flash。记录所有模型的缓存命中与未命中输入、输出、计费推理、重试、实际费用、耗时和验收结果，避免重复计费。总费用除以通过验收的任务数，失败尝试也计入分子。零通过直接淘汰。若复用组在长任务上没有新增关键遗漏且单位成本和耗时可接受，再扩大试点。样本仅用于筛选。
