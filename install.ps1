# 把 hc-pi skill 装到本机 pi，并在全局提示里加一段指针。
# 用法：pwsh -File .\install.ps1
$ErrorActionPreference = "Stop"

$src = Join-Path $PSScriptRoot "skills\hc-pi"
if (-not (Test-Path $src)) { throw "找不到 $src，请在仓库根目录运行。" }

$skillsDir = Join-Path $env:USERPROFILE ".pi\agent\skills"
$dst = Join-Path $skillsDir "hc-pi"
New-Item -ItemType Directory -Force $skillsDir | Out-Null

if (Test-Path $dst) {
    $bak = "$dst.bak-" + (Get-Date -Format "yyyyMMddHHmmss")
    Move-Item $dst $bak
    Write-Host "旧版本已备份: $bak"
}
Copy-Item $src $dst -Recurse
Write-Host "已安装: $dst"

# 全局提示：只加一段短指针，完整说明留在 skill 里。
$append = Join-Path $env:USERPROFILE ".pi\agent\APPEND_SYSTEM.md"
$block = @"
<!-- hc-pi:begin -->
## 另一个终端里的 pi（hc）

需要并行、隔离目录、或跑很久的任务时，用 ``hc-pi`` skill 派给另一个 pi 会话：``hc run --bg -- pi`` 起一个可见终端，``send`` 派活，``wait`` 收尾，读报告文件，再 ``kill``。它替代 subagent 工具。完整命令见 skill 的 SKILL.md。
<!-- hc-pi:end -->
"@

if (Test-Path $append) {
    $bak = "$append.bak-" + (Get-Date -Format "yyyyMMddHHmmss")
    Copy-Item $append $bak
    $text = [IO.File]::ReadAllText($append)
    if ($text -match "(?s)<!-- hc-pi:begin -->.*?<!-- hc-pi:end -->") {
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
Write-Host "下一步：重开 pi 会话，确认 skill 列表里有 hc-pi。"
Write-Host "自检：node `"$dst\scripts\hc-pi.mjs`" spawn t-selftest --cwd $PWD"
