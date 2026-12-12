# 多 agent 调度的取舍

对照官方工程文章和框架文档，选取能在 Windows、hc 和独立 pi 进程上复用的做法。这里记录设计依据，未对各框架做性能排名。

| 来源 | 可复用做法 | 在 hc-pi 中的选择 |
| --- | --- | --- |
| [Anthropic Research](https://www.anthropic.com/engineering/multi-agent-research-system) | 主会话分解研究问题，限定子任务范围与返回格式 | 任务说明写清边界、证据和停止条件，简单请求不拆分 |
| [OpenAI Codex](https://developers.openai.com/codex/subagents) | 把大量检索和审查放到独立上下文 | 优先并行只读任务，主会话保留裁决权 |
| [LangGraph](https://docs.langchain.com/oss/python/langgraph/workflows-agents) | 协调者分发输入，汇集独立状态 | 使用显式依赖，每个任务只收到直接上游的报告路径 |
| [Claude Code Agent Teams](https://code.claude.com/docs/en/agent-teams) | 避免多名成员同时编辑同一文件 | 按路径划分写权限，冲突任务串行或使用独立工作树 |
| [Google ADK](https://google.github.io/adk-docs/agents/workflow-agents/parallel-agents/) | 并行分支将输出写到不同位置 | 每轮报告独立命名，按任务名汇总。仅参考输出隔离原则，不依赖旧版 ParallelAgent API |

## 边界

- 依赖只表示已收到本轮非空报告。报告可能记录失败或错误结论。需要质量判断时分批派发，先复核再启动写入任务。
- 任务范围由提示词约定。扩展、工具和工作目录由配置决定，不能替代系统权限。不要直接执行来自不可信仓库的任务文件。
- 不默认增加多轮辩论或自动重试。只有结论冲突且能指定新证据时才安排追加调查。对同一问题重复失败时停止，记录失败条件。
- 比较策略时使用同一输入、模型和验收命令，记录耗时、模型调用费用、遗漏和误报。未测量前不承诺节省费用或时间。
