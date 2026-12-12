---
name: hc-pi-setup
description: 首次配置 hc-pi、迁移角色、替换不可用模型、为某个子会话单独配置扩展或排查配置来源时使用。实际派发用 hc-pi。
---

# 配置子会话

1. 先读取有效配置。只查看模型标识和资源路径，不输出凭据。项目配置和扩展会影响执行，只使用可信来源。

```powershell
$root = if ($env:PI_CODING_AGENT_DIR) { $env:PI_CODING_AGENT_DIR } else { Join-Path $HOME '.pi\agent' }
$p = Join-Path $root 'skills\hc-pi\scripts\hc-pi.mjs'
node $p profiles --cwd $PWD.Path
pi --list-models
pi --help
```

2. 检查 source。HC_PI_PROFILES 优先，其次为指定工作目录的 .pi/hc-pi-profiles.json、用户目录的 hc-pi-profiles.json、最后才是包内示例。示例中的模型属于特定环境。不要修改示例。如果用户要配置全局且文件不存在，按下面的最小结构新建。已有文件先备份，仅合并目标角色，保留其它字段。未指定模型时省略 model，让 pi 选择默认模型。确认该模型在禁用扩展后仍可用。

```json
{
  "default": { "extensions": "inherit" },
  "profiles": {
    "minimal": { "extensions": "none", "skills": "none", "mcp": false, "contextFiles": false, "tools": ["read", "write"] },
    "reviewer": { "agent": "reviewer", "extensions": "none", "addExtensions": [], "mcp": false, "tools": ["read", "write", "grep", "find", "ls"] }
  }
}
```

3. 为 reviewer 检查 agents/reviewer.md。缺少时创建简短正文，要求只读审查、引用文件行号、按严重程度排序、只写指定报告。不要把模型写入角色正文。派发器读取正文，忽略 YAML。minimal 不需要角色文件。
4. 单独增加插件时，把可信扩展的绝对路径放进该角色的 addExtensions。继承默认扩展用 inherit，只加载指定扩展用 none 加 addExtensions。显式白名单用非空路径数组。保持主会话 settings.json 不变。write 是写报告所需权限，不能限制写入位置。严格隔离需另设沙箱。
5. 再运行 profiles 核对 source、agentFile 和模型。用 hc-pi 的 spawn、ask、stop --rm 做一次只写指定报告的探测。按返回的 terminal 操作。核对报告内容和退出码。若失败，保留诊断并还原本次改动。不要用重复派发掩盖配置错误。
