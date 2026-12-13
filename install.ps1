# 把 hc-skills 仓库下的 skill 装到本机 pi，并更新全局提示指针。
# 用法：
#   pwsh -File .\install.ps1                  # 安装全部 Skill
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
    if (!$targets.Contains("hc-orchestrate")) { $targets.Add("hc-orchestrate") }
    if ($targets.Contains("hc-pi-setup") -or $targets.Contains("hc-pi") -or $targets.Contains("hc-steward") -or $targets.Contains("hc-routing") -or $targets.Contains("hc-swarm") -or $targets.Contains("hc-team")) {
        foreach ($n in 'hc-pi','hc-steward','hc-routing','hc-cli','hc-swarm','hc-team','hc-solo') { if (!$targets.Contains($n)) { $targets.Add($n) } }
    }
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

$ts = Get-Date -Format "yyyyMMddHHmmssfffffff"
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

if ($targets -contains 'hc-steward') {
    $roles = Join-Path $agentDir 'agents'
    New-Item -ItemType Directory -Force $roles | Out-Null
    $role = Join-Path $roles 'steward.md'
    if (!(Test-Path $role)) { Copy-Item (Join-Path $PSScriptRoot 'agents\steward.md') $role }
    $map = Get-Content -Raw $profilesDst | ConvertFrom-Json -AsHashtable
    if (!$map.profiles.Contains('steward')) {
        $map.profiles.steward = (Get-Content -Raw $profilesTpl | ConvertFrom-Json -AsHashtable).profiles.steward
        Copy-Item $profilesDst "$profilesDst.bak-$ts"
        $map | ConvertTo-Json -Depth 100 | Set-Content -Encoding utf8NoBOM "$profilesDst.$ts.tmp"
        [IO.File]::Move("$profilesDst.$ts.tmp", $profilesDst, $true)
    }
}

# 仅管理入口，编排策略在 Skill 内按需加载。
$append = Join-Path $agentDir "APPEND_SYSTEM.md"
$block = @'
<!-- hc-skills:begin -->
## 多 Agent 协作
主会话默认主动分工。收到非简单任务时，先读取 `hc-orchestrate` Skill，再决定拆分、派发和验收。简单问答和局部小改直接处理。
子会话只执行分配的任务并按约定报告，不递归派发。缺少入口 Skill 时按现有能力执行，不假设工具可用。
<!-- hc-skills:end -->
'@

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
