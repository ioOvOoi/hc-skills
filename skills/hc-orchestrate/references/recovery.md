# 恢复

## Needs you

先用 hc get 和 hc read 确认归属、最新错误和未完成的操作。授权、登录、人工选择交给用户。普通 429 不足以判定额度耗尽。明确 quota reached、quota exhausted 或 insufficient_quota 时执行以下步骤。

1. 先查原报告和替代报告。已有可验收的替代结果就停止旧会话并核对移除结果。不要再次执行任务。
2. 原任务仍需继续时，优先在原 pi 会话切换到已配置且有权使用的备用模型。先核对实际提供方，多个模型组可能共用同一个额度。无可用备用模型时保留现场。
3. 仅在已确认属于自己、输入框为空、没有授权弹窗的 pi 终端操作。用下列方式键入命令。不要通过 hc send 发斜杠命令，它可能包成聊天消息。

~~~powershell
# $id 为原 terminal 地址，$model 为核对过的 provider/id
$keys = "/model $model".ToCharArray() | ForEach-Object { if ($_ -eq ' ') { 'space' } else { [string]$_ } }
hc keys $id @keys
hc read $id
# 核对输入完整后单独提交
hc keys $id enter
hc read $id
~~~

4. 如果命令仍完整留在输入框，确认没有弹窗后再按一次 Enter。检查 pi 新增的 Model 行和底栏提供方，不能采信模型自述。核对工作区和已执行步骤后，用 hc send 让原会话从断点继续并写原报告。用 hc wait 和 hc read 核对本轮结果。手动续跑成功后执行 hc-pi 的 stop <地址> --rm。
5. 只有原会话已不可恢复，或必须更换启动配置时才重派。先确认旧会话不会继续写入。保留报告，按地址关闭被替代的旧会话。


- invalid-jobs 或 bad-path 时先修任务定义或资源路径。dependency 表示上游未交付，先检查 failed。
- blocked 或投递失败时核对返回的 terminal 地址、状态和屏幕。不要替用户确认授权。超时后检查进程和已有产物，禁止盲目重派写入任务。
- run-exit 时保留退出码和诊断。连续两次修复失败后换 debugger 调查，附失败证据。
- 主会话重启后用 hc 核对终端地址、标签、工作目录和报告。没有自动续跑保证。确认归属和输出已保存后再停止终端。
