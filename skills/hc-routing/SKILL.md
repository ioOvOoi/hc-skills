---
name: hc-routing
description: 选择管家与执行模型、限制费用、判断升级和降级、评估本地模型与云模型时使用。
---

# 选择执行方式

示例映射使用 Magpie 路由组。用 `hc-pi.mjs profiles` 的 `source` 核对当前生效的 `hc-pi-profiles.json`。派发器不读取旧插件的 `model-profile.json`。主会话由 pi 自己的设置选择，map 的 default 只作用于子角色。编排与验收留给主会话。派发时传 profile，避免显式 model 覆盖组映射。

| 角色 | Magpie 组 |
|---|---|
| 未单独配置的角色 | main |
| steward、reader、minimal、scout | scouting |
| researcher | research |
| worker | backend |
| planner | planning |
| reviewer | review |
| debugger | hard |

只有 steward 和 minimal 默认禁用扩展。其他角色继承扩展，用 `pi --list-models group/` 检查动态注册的组。

组内故障切换由 Magpie 处理。管家在后续轮次可从 scouting 升级至 backend。两个组可能共用提供方，不能据此认定额度独立。使用 `pi -ne --list-models group/` 核对无扩展角色的组与全部升级目标。用 `magpie group <组名>` 核对成员顺序和固定推理级别。未取得真实成员计费时保留未知费用，不给混合组套单一价格。

1. 文件检查、计时、依赖、状态和费用交给脚本。管家整理证据。主会话判断高风险取舍和最终结果。
2. 边界清晰的改动交给低成本 worker。在独立工作树一次交付目标、可改路径、测试命令和报告要求。让同一 worker 写代码、运行测试、修复并提交原始结果。两次修复失败就交回主会话。不要把写权限默认放入管家的调查白名单。
3. 本地执行需要用户允许、服务已在线和模型工具调用通过。游戏期间禁用。带 localService 的角色默认返回 local-disabled，只有本次派发进程设置 HC_ALLOW_LOCAL=1 才检查指定端口的模型列表。local-offline 时跳过，不自动启动服务。不要用裸 --model 绕过角色。改用云模型前核对数据外发和费用授权。
4. hc-pi-profiles.json 的 profiles.steward.model 与 fallbackModels 按成本从低到高排列。下一轮 ask 按同项目同 kind 的 accept/reject 历史选模。至少两个样本且通过率达 80% 才比较已知均费。失败升级，成功可降档。切换前保存摘要。不得把模型自报成功记为通过。
5. rates 按完整模型 ID 配置 input、output、cacheRead、cacheWrite 的每百万 Token 美元价。提供方实报优先。knownUSD 只合计已知项，unpriced 另计。预算是轮间检查，无法阻止单次超额。设置 budgetUSD 后禁用委派和未知费用后的继续调用。不要用订阅百分比推算现金成本。主会话和外部执行费用需另行核对。
