---
name: hc-steward
description: 同一项目持续追加需求、大量阅读或长日志分析时，复用 pi 管家，记录证据、派发受限任务、接续或关闭会话。
---

# 持久管家

主会话保留目标、架构、授权和最终验收。用户显式调用 /skill:hc-steward 时，本任务必须实际 init 或复用档案并 ask，提供 ID、终端与报告。自动选择时简单任务直接处理。组合模式由 mode.mjs 执行 ask，禁止重复派发。开发和排障由主会话核查授权、工作树后按 hc-team 阶段派发，不扩大管家的默认白名单。先核对 hc-pi-setup 里的配置来源和 steward 的模型可用性。任务 ID 用短英文小写、数字或连字符。同一项目和主会话复用同一个 ID，交接时写清项目目录与 ID。

在项目目录执行。先查 status，已有任务跳过 init。

```powershell
$root = if ($env:PI_CODING_AGENT_DIR) { $env:PI_CODING_AGENT_DIR } else { "$HOME\.pi\agent" }
$s = Join-Path $root 'skills\hc-pi\scripts\steward.mjs'
node $s init api-audit '确认接口兼容性，列出路径和行号' --kind review --constraints '只读，不改文件'
node $s ask api-audit '先找出入口并核对调用方' --delegate
node $s status api-audit
node $s events api-audit --after 0 --timeout 15
```

- 仅在确定允许的角色、后端和目录后使用 --delegate。管家只提交请求，脚本检查白名单和数量，最多一批四项。第二轮只汇总。外部 CLI 只读，缺报告视为失败。提示词和工具列表不能提供文件系统隔离。
- 事件等待可放入后台命令，记录 seq 作为下次 --after。等待到期只代表本次观察结束。没有常驻唤醒服务。
- ready 时核对原始报告与命令。用 accept 或 reject 加任务 ID 和证据。连续两次失败、需求冲突、额外权限或费用问题交回主会话裁决。
- blocked 或执行中断先检查 events、报告、终端和未完成写入。确认没有重复执行风险后用 recover 加 ID 和依据，再 ask。不要自动重发写任务。额度问题按 hc-orchestrate 的 recovery.md 处理。
- compact 加 ID 保存摘要并释放空闲终端。另一主会话从同一目录按 ID 接续，原会话应先 compact。close 加 ID 结束任务。档案和报告保留在 pi 配置目录 hc-tasks 下，包含任务内容，避免写入密钥。
