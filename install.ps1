# 把 hc-skills 仓库下的 skill 装到本机 pi，并更新全局提示指针。
# 用法：
#   pwsh -File .\install.ps1                  # 安装全部（hc / hc-pi / hc-pi-setup / hc-cli）
#   pwsh -File .\install.ps1 -Only hc-pi      # 只装指定 skill（hc-pi/hc-cli 会自动补装 hc 底座）
param(
    [string[]]$Only
)

$ErrorActionPreference = "Stop"

$skillsSrcRoot = Join-Path $PSScriptRoot "skills"
if (-not (Test-Path $skillsSrcRoot)) { throw "找不到 $skillsSrcRoot，请在仓库根目录运行。" }

$available = Get-ChildItem $skillsSrcRoot -Directory | Select-Object -ExpandProperty Name
if ($Only -and $Only.Count -gt 0) {
    $targets = [System.Collections.Generic.List[string]]::new()
    foreach ($n in $Only) {
        if ($available -notcontains $n) { throw "未知 skill: $n（可选: $($available -join ', ')）" }
        if (-not $targets.Contains($n)) { $targets.Add($n) }
    }
    if ($targets.Contains("hc-pi-setup") -and !$targets.Contains("hc-pi")) { $targets.Add("hc-pi") }
    if ($targets.Contains("hc-pi") -and !$targets.Contains("hc-pi-setup")) { $targets.Add("hc-pi-setup") }
    if (($targets.Contains("hc-pi") -or $targets.Contains("hc-cli")) -and (-not $targets.Contains("hc")) -and ($available -contains "hc")) {
        $targets.Insert(0, "hc")
        Write-Host "已自动补装底座 skill: hc"
    }
} else {
    $targets = $available
}

$agentDir = if ($env:PI_CODING_AGENT_DIR) { $env:PI_CODING_AGENT_DIR } else { Join-Path $env:USERPROFILE ".pi\agent" }
$skillsDir = Join-Path $agentDir "skills"
$backupRoot = Join-Path $agentDir "skill-backups"
New-Item -ItemType Directory -Force $skillsDir | Out-Null
New-Item -ItemType Directory -Force $backupRoot | Out-Null

# 清理历史上留在 skills/ 下的 *.bak-* 目录，避免 pi 递归扫描造成同名 skill 冲突。
$staleBaks = Get-ChildItem $skillsDir -Directory -Filter "*.bak-*" -ErrorAction SilentlyContinue
foreach ($sb in $staleBaks) {
    $moved = Join-Path $backupRoot $sb.Name
    if (Test-Path $moved) { $moved = "$moved-" + (Get-Date -Format "HHmmss") }
    Move-Item $sb.FullName $moved
    Write-Host "已移走旧备份目录（防 pi 冲突）: $moved"
}

$ts = Get-Date -Format "yyyyMMddHHmmss"
foreach ($name in $targets) {
    $src = Join-Path $skillsSrcRoot $name
    $dst = Join-Path $skillsDir $name
    if (Test-Path $dst) {
        $bak = Join-Path $backupRoot "$name-$ts"
        Move-Item $dst $bak
        Write-Host "旧版本已备份: $bak"
    }
    Copy-Item $src $dst -Recurse
    Write-Host "已安装: $dst"
}

$profilesDst = Join-Path $agentDir "hc-pi-profiles.json"
$profilesTpl = Join-Path $skillsSrcRoot "hc-pi\profiles.example.json"
if (($targets -contains "hc-pi") -and (Test-Path $profilesTpl) -and (-not (Test-Path $profilesDst))) {
    Copy-Item $profilesTpl $profilesDst
    Write-Host "已初始化对照 map: $profilesDst"
}

# 全局提示：只留 5 行路由指针，完整说明按需由各 skill 加载。
$append = Join-Path $agentDir "APPEND_SYSTEM.md"
$block = @"
<!-- hc-skills:begin -->
## 持久化终端与派发（hc-skills）

在 hc 终端内（``HC_TERMINAL_ID`` 有值）按职责加载对应 skill：
- 后台服务/构建/测试、控制已有终端、跨机 exec/file → ``hc`` skill。
- 首次配置、换模型或设置角色专属插件 → ``hc-pi-setup``。
- 派给另一个 pi → ``hc-pi`` skill。提示词读 ``~/.pi/agent/agents/*.md``，模型与插件/工具开关查 ``~/.pi/agent/hc-pi-profiles.json``（``reviewer`` / ``scout`` / ``reader`` / ``researcher`` / ``worker`` / ``planner`` / ``debugger`` / ``minimal``）。子终端名形如 ``<父>.<角色>-<slug>``，会话名 ``[父] 角色: slug``，侧栏可分辨主从。
- 驱动外部 AI CLI（``agy`` / ``codex`` / ``gemini`` / ``cursor-agent``）→ ``hc-cli`` skill，默认只读。

主会话默认把独立调查、可并行实现和交叉评审派给 ``hc-pi``。先拆成 2–4 个互不重叠的任务，自己同步推进整合与验证。有前置条件用 ``dependsOn``，同一文件只给一个写入者。简单问答、小改或紧密串行任务直接处理。子会话只执行收到的任务，不再派发。主会话读报告后核对原始证据，不能仅凭 done 宣称通过。
<!-- hc-skills:end -->
"@

$utf8NoBom = [Text.UTF8Encoding]::new($false)
if (Test-Path $append) {
    $orig = [IO.File]::ReadAllText($append, $utf8NoBom)
    if ($orig -match "(?s)<!-- hc-skills:begin -->.*?<!-- hc-skills:end -->") {
        $text = [regex]::Replace($orig, "(?s)<!-- hc-skills:begin -->.*?<!-- hc-skills:end -->", { param($m) $block })
    } elseif ($orig -match "(?s)<!-- hc-pi:begin -->.*?<!-- hc-pi:end -->") {
        $text = [regex]::Replace($orig, "(?s)<!-- hc-pi:begin -->.*?<!-- hc-pi:end -->", { param($m) $block })
    } else {
        $text = $orig.TrimEnd() + "`r`n`r`n" + $block + "`r`n"
    }
    if ($text -ne $orig) {
        $bak = "$append.bak-$ts"
        Copy-Item $append $bak
        [IO.File]::WriteAllText($append, $text, $utf8NoBom)
        Write-Host "已更新: $append（备份: $bak）"
    } else {
        Write-Host "无变更，跳过: $append"
    }
} else {
    [IO.File]::WriteAllText($append, $block + "`r`n", $utf8NoBom)
    Write-Host "已创建: $append"
}

Write-Host ""
Write-Host "下一步：重开 pi 会话，确认 skill 列表里出现: $($targets -join ', ')。"
Write-Host "自检 hc-cli：node `"$skillsDir\hc-cli\scripts\hc-cli.mjs`" probe"
