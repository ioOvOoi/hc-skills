---
name: hc-team
description: 用户明确要求工程团队模式，按 Matt 工作流分阶段开发和集成。
disable-model-invocation: true
---

# hc-team

仅用户显式调用时启用，覆盖自动选择，限当前任务。子会话禁止递归。按用户给的 --max N 限并发，默认 4。把任务正文转成临时 JSON 数组，每项只含 name、profile、brief 和可选 cwd，写明目标、权限、范围、验收证据。不要把用户原文拼进命令行。

读取 hc-pi。在项目目录用 PowerShell 设置脚本路径。

```powershell
$root = if ($env:PI_CODING_AGENT_DIR) { $env:PI_CODING_AGENT_DIR } else { "$HOME\.pi\agent" }
$m = Join-Path $root 'skills\hc-pi\scripts\mode.mjs'
```

用户指定 --steward 时，先读 hc-steward，按本任务目标 init 新 ID 或接续同任务 ID。每条下述命令追加 --steward <ID>。管家在 plan 前检查分工，每批后汇总。主会话控制派发。先检查剩余轮数，四阶段至少需要五轮。compact 不重置总轮数。最终验收后按管家流程记录结果并关闭。

启动后立即查终端。每批核对退出码、输出目录的 receipt.json、result.json、原始报告和回收结果。收据只证明本批执行。缺证据或后端不可用时按 hc-orchestrate 的 recovery.md 恢复，报告阻塞，禁止悄悄改成单人。

先读 hc-orchestrate 的 references/matt-workflow.md、ticket-execution.md、worktree-lifecycle.md 和 review-gates.md。固定起点和验收条件。每阶段分别生成任务文件，执行 `node $m team $file --stage plan --max 4`，替换阶段名和用户指定的并发上限。

1. plan 用一个 planner 读取现状，给出票号、依赖和验证命令。核对任务图。
2. build 仅派就绪票，每票一个 worker 或 debugger，cwd 指向主会话从集成提交创建的独立工作树。核对 git worktree list 和各分支。
3. merge 每次一个新 worker 独占集成目录，只合入已核验的提交，跑集成验证。通过才释放下游。重复 build 和 merge 直到全部集成。
4. review 在集成目录并行派至少两个 reviewer，分查规范和需求。修复后复审。逐票核对提交、测试与各阶段收据，清理本次工作树。不得凭单阶段收据宣称全流程通过。
