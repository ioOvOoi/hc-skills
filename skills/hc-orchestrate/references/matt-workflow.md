# Matt 工程工作流

主会话先读[任务选择](skill-routing.md)，在需要委派时再读[角色分工](agent-routing.md)。用户指定的流程和项目规则优先。简单改动直接完成，非工程任务沿用通用编排。

## 使用 pi Git 安装的原版

1. 先用当前会话可见的 Skill 路径。用户显式执行 /skill:名称 时遵循该命令注入的正文。不要把命令字符串当成已执行的工具调用。
2. 核对本机安装可用 pi list。默认 Git 包根为 ~/.pi/agent/git/github.com/mattpocock/skills，设置 PI_CODING_AGENT_DIR 时替换 ~/.pi/agent。工程 Skill 位于包内 skills/engineering/<名称>/SKILL.md。相对引用从各自 Skill 目录解析。不要修改上游、复制整套正文或强制开启全局自动发现。
3. pi 允许带 disable-model-invocation: true 的 Skill 仅由用户显式调用。未显式调用时按下述本地流程编排，不绕过限制自动读取隐藏正文。缺包或子会话禁用技能时提供具体任务和验收条件，说明实际使用的流程。只有明确要求执行某个缺失命令且无法继续时才报告阻塞。
4. 需要多票实施时读[票据调度](ticket-execution.md)，写入前读[工作树](worktree-lifecycle.md)，交付前读[双路审核](review-gates.md)。发布工单、变更远端和关闭工单遵循用户授权。没有授权时在本地交付草稿。
