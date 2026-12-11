# 把 hc-skills 仓库下的 skill 装到本机 pi，并更新全局提示指针。
# 用法：
#   pwsh -File .\install.ps1                  # 安装全部（hc / hc-pi / hc-cli）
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
    if (($targets.Contains("hc-pi") -or $targets.Contains("hc-cli")) -and (-not $targets.Contains("hc")) -and ($available -contains "hc")) {
        $targets.Insert(0, "hc")
        Write-Host "已自动补装底座 skill: hc"
    }
} else {
    $targets = $available
}

$agentDir = Join-Path $env:USERPROFILE ".pi\agent"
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

# 全局提示：只留 5 行路由指针，完整说明按需由各 skill 加载。
$append = Join-Path $agentDir "APPEND_SYSTEM.md"
$block = @"
<!-- hc-skills:begin -->
## 持久化终端与跨 CLI 调度（hc-skills）

在 hc 终端内（``HC_TERMINAL_ID`` 有值）按职责加载对应 skill：
- 后台跑服务/构建/测试、控制已有终端、跨机 exec/file → 加载 ``hc`` skill。
- 并行、隔离目录或长任务派给另一个 pi 会话（替代 subagent 插件）→ 加载 ``hc-pi`` skill。
- 驱动外部 AI CLI（``agy`` / ``codex`` / ``gemini`` / ``cursor-agent``）→ 加载 ``hc-cli`` skill。
<!-- hc-skills:end -->
"@

if (Test-Path $append) {
    $bak = "$append.bak-$ts"
    Copy-Item $append $bak
    $text = [IO.File]::ReadAllText($append)
    if ($text -match "(?s)<!-- hc-skills:begin -->.*?<!-- hc-skills:end -->") {
        $text = [regex]::Replace($text, "(?s)<!-- hc-skills:begin -->.*?<!-- hc-skills:end -->", $block)
    } elseif ($text -match "(?s)<!-- hc-pi:begin -->.*?<!-- hc-pi:end -->") {
        $text = [regex]::Replace($text, "(?s)<!-- hc-pi:begin -->.*?<!-- hc-pi:end -->", $block)
    } else {
        $text = $text.TrimEnd() + "`r`n`r`n" + $block + "`r`n"
    }
    [IO.File]::WriteAllText($append, $text, (New-Object Text.UTF8Encoding($false)))
    Write-Host "已更新: $append（备份: $bak）"
} else {
    [IO.File]::WriteAllText($append, $block + "`r`n", (New-Object Text.UTF8Encoding($false)))
    Write-Host "已创建: $append"
}

Write-Host ""
Write-Host "下一步：重开 pi 会话，确认 skill 列表里出现: $($targets -join ', ')。"
Write-Host "自检 hc-cli：node `"$skillsDir\hc-cli\scripts\hc-cli.mjs`" probe"
