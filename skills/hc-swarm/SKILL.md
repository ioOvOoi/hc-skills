---
name: hc-swarm
description: 用户明确要求蜂群并行调查或只读交叉审核时使用。
disable-model-invocation: true
---

# hc-swarm

仅用户显式调用时启用，覆盖自动选择，限当前任务。子会话禁止递归。按用户给的 --max N 限并发，默认 4。把任务正文转成临时 JSON 数组，每项只含 name、profile、brief 和可选 cwd，写明目标、权限、范围、验收证据。不要把用户原文拼进命令行。

读取 hc-pi。在项目目录用 PowerShell 设置脚本路径。

```powershell
$root = if ($env:PI_CODING_AGENT_DIR) { $env:PI_CODING_AGENT_DIR } else { "$HOME\.pi\agent" }
$m = Join-Path $root 'skills\hc-pi\scripts\mode.mjs'
```

用户指定 --steward 时，先读 hc-steward，按本任务目标 init 新 ID 或接续同任务 ID。每条下述命令追加 --steward <ID>。脚本让管家检查分工并汇总，主会话控制派发。组合模式需要至少两轮可用额度。最终验收后按管家流程记录结果并关闭。

启动后立即查终端。每批核对退出码、输出目录的 receipt.json、result.json、原始报告和回收结果。收据只证明本批执行。缺证据或后端不可用时按 hc-orchestrate 的 recovery.md 恢复，报告阻塞，禁止悄悄改成单人。

准备至少两个独立调查，角色用 scout、reader、researcher、debugger 或 reviewer。运行 `node $m swarm $file --max 4`。脚本追加两名独立审核者。用户指定 --review 时只准备 reviewer，分别检查需求与规范，运行 `node $m swarm $file --review --max 4`。两种路径均要求并发上限至少 2。调查与审核只写报告，工具限制无法提供文件系统隔离。主会话对照原始证据裁决分歧。用户要求实施时，由主会话在调查后落实并重跑审核。
