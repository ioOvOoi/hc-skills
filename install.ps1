# 把 tern 分支下的编排 Skill 安装到 Magpie 资源库并同步给目标 Agent。
# 用法：
#   pwsh -File .\install.ps1
#   pwsh -File .\install.ps1 -Agents "agy,antigravity,claude,opencode,pi" -SkipSync
param(
    [string]$Agents = "agy,antigravity,claude,opencode,pi",
    [switch]$SkipSync,
    [switch]$SkipPiPointer
)

$ErrorActionPreference = "Stop"

$skillsSrcRoot = Join-Path $PSScriptRoot "skills"
if (-not (Test-Path -LiteralPath $skillsSrcRoot)) {
    throw "找不到 $skillsSrcRoot，请在仓库根目录运行。"
}

$magpieDir = Join-Path $env:USERPROFILE ".config\magpie"
$magpieSkillsDir = Join-Path $magpieDir "library\skills"
$magpieLibJson = Join-Path $magpieDir "library.json"
$sharedAgentsSkillsDir = Join-Path $env:USERPROFILE ".agents\skills"
if (-not (Test-Path -LiteralPath $magpieSkillsDir)) {
    throw "找不到 Magpie 资源库目录: $magpieSkillsDir"
}
New-Item -ItemType Directory -Force $sharedAgentsSkillsDir | Out-Null

$registeredNames = @()
if (Test-Path -LiteralPath $magpieLibJson) {
    $libObj = Get-Content -LiteralPath $magpieLibJson -Raw | ConvertFrom-Json
    if ($libObj.skills) {
        $registeredNames = @($libObj.skills | ForEach-Object { $_.name })
    }
}

$skillNames = Get-ChildItem -LiteralPath $skillsSrcRoot -Directory | Select-Object -ExpandProperty Name
if (-not $skillNames) {
    throw "$skillsSrcRoot 下没有可安装的 Skill 目录。"
}

$needHandOver = [System.Collections.Generic.List[string]]::new()
foreach ($name in $skillNames) {
    if ($name -in @('tern-orchestration', 'tern-visuals')) {
        throw "拒绝覆盖 tern-orchestration 插件托管的原生 Skill: $name"
    }
    $src = Join-Path $skillsSrcRoot $name
    $dst = Join-Path $magpieSkillsDir $name
    if ($registeredNames -contains $name) {
        if (Test-Path -LiteralPath $dst) {
            Remove-Item -LiteralPath $dst -Recurse -Force
        }
        Copy-Item -LiteralPath $src -Destination $dst -Recurse
        Write-Host "已更新 Magpie 资源库: $dst"
    } else {
        if (Test-Path -LiteralPath $dst) {
            Remove-Item -LiteralPath $dst -Recurse -Force
        }
        $stageDst = Join-Path $sharedAgentsSkillsDir $name
        if (Test-Path -LiteralPath $stageDst) {
            Remove-Item -LiteralPath $stageDst -Recurse -Force
        }
        Copy-Item -LiteralPath $src -Destination $stageDst -Recurse
        $needHandOver.Add($name)
        Write-Host "已暂存新 Skill 待移交 Magpie 资源库: $stageDst"
    }
}

if (-not $SkipSync) {
    if ($needHandOver.Count -gt 0) {
        Write-Host "注册新 Skill 到 Magpie 资源库: magpie library skill hand-over $($needHandOver -join ' ')"
        & magpie library skill hand-over @needHandOver
        if ($LASTEXITCODE -ne 0) { throw "magpie library skill hand-over 失败 (exit $LASTEXITCODE)" }
    }
    foreach ($name in $skillNames) {
        Write-Host "配置生效范围: magpie library skill agents $name $Agents"
        & magpie library skill agents $name $Agents
        if ($LASTEXITCODE -ne 0) { throw "magpie library skill agents $name 失败 (exit $LASTEXITCODE)" }
    }
    Write-Host "执行同步: magpie library sync"
    & magpie library sync
    if ($LASTEXITCODE -ne 0) { throw "magpie library sync 失败 (exit $LASTEXITCODE)" }
}

if (-not $SkipPiPointer) {
    $agentDir = if ($env:PI_CODING_AGENT_DIR) { $env:PI_CODING_AGENT_DIR } else { Join-Path $env:USERPROFILE ".pi\agent" }
    $agentsMd = Join-Path $agentDir "AGENTS.md"
    $block = @'
<!-- hc-skills:begin -->
## 多 Agent 协作
主会话默认主动分工。在 Tern 终端内（具备 `tern-orchestration` MCP 工具或 `$env:TERN_PANE`）收到非简单任务时，先读 `tern-orchestrate`（并行蜂群与交叉审校读 `tern-swarm`）；在非 Tern 的 Herdr 终端（`$env:HC_TERMINAL_ID`）退回 `hc-orchestrate`。简单问答和局部小改直接处理。
子会话 / Worker 只执行分配的任务并按约定交回结果（Tern 下调用 `report_done`），不递归派发。缺少入口 Skill 时按现有能力执行，不假设工具可用。
<!-- hc-skills:end -->
'@
    if (Test-Path -LiteralPath $agentsMd) {
        $utf8NoBom = [Text.UTF8Encoding]::new($false)
        $orig = [IO.File]::ReadAllText($agentsMd, $utf8NoBom)
        # 严格校验不触碰 <!-- magpie:begin --> ... <!-- magpie:end --> 区间
        $magpieMatch = [regex]::Match($orig, "(?s)<!-- magpie:begin.*?<!-- magpie:end -->")
        if ($orig -match "(?s)<!-- hc-skills:begin -->.*?<!-- hc-skills:end -->") {
            $updated = [regex]::Replace($orig, "(?s)<!-- hc-skills:begin -->.*?<!-- hc-skills:end -->", { param($m) $block })
            if ($magpieMatch.Success) {
                $afterMatch = [regex]::Match($updated, "(?s)<!-- magpie:begin.*?<!-- magpie:end -->")
                if (-not $afterMatch.Success -or $afterMatch.Value -ne $magpieMatch.Value) {
                    throw "安全中止：检测到 magpie 自动同步块发生变化！"
                }
            }
            if ($updated -ne $orig) {
                [IO.File]::WriteAllText($agentsMd, $updated, $utf8NoBom)
                Write-Host "已更新 Pi 入口指针（未改动 magpie 同步块）: $agentsMd"
            }
        }
    }
}

Write-Host "完成：已同步 $($skillNames -join ', ')。"
