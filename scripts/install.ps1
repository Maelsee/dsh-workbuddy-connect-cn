param(
    [ValidateSet('all', 'tauri', 'electron')]
    [string]$Target = 'all',
    [switch]$Revert,
    [switch]$NoRestart,
    [string]$RepoRoot = (Split-Path -Parent $PSScriptRoot),
    [string[]]$ElectronProfiles = @('desktop')
)
# Install / repair the WorkBuddy CN (11128) fix for BOTH desktop hosts.
#
#   powershell -ExecutionPolicy Bypass -File scripts/install.ps1                  # 两套宿主都装
#   powershell -ExecutionPolicy Bypass -File scripts/install.ps1 -Target electron   # 只装 Electron (DSH 0.2.2-rc.1)
#   powershell -ExecutionPolicy Bypass -File scripts/install.ps1 -Target tauri      # 只装 Tauri
#   powershell -ExecutionPolicy Bypass -File scripts/install.ps1 -Revert
#
# 两套宿主差异（本机实测）：
#   Tauri     内核在 %APPDATA%\dsh-tauri\dependencies\dsh；profile 由 Rust 侧管理，
#             启动清空 safe profile 的用户插件 → 必须走 resources 内置位。
#   Electron  内核打包在 app.asar（0.2.2-rc.1）；profile 在 ~/.dsh/profiles/<name>，
#             插件按 profile 依赖安装，无 safe-mode 清空。
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$BT       = [char]96
$name     = 'dsh-workbuddy-connect'
$forkPkg  = Join-Path $RepoRoot 'plugin'
$backup   = Join-Path $RepoRoot 'backup'
$profiles = Join-Path $HOME '.dsh\profiles'

if (-not (Test-Path $forkPkg)) { throw ('fork package missing: ' + $forkPkg) }
$forkVersion = ([IO.File]::ReadAllText((Join-Path $forkPkg 'package.json'), [Text.Encoding]::UTF8) | ConvertFrom-Json).version
Write-Host ('plugin: ' + $name + '@' + $forkVersion)

function Install-Tauri {
    $appRes = 'C:\Users\Maels\AppData\Local\DSH Tauri\resources'
    if (-not (Test-Path $appRes)) { Write-Host 'tauri: not installed, skipped'; return }
    $resPkg   = Join-Path $appRes ('node_modules\' + $name)
    $manifest = Join-Path $appRes 'manifest.jsonc'

    if (Test-Path $resPkg) { Remove-Item $resPkg -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $resPkg | Out-Null
    Copy-Item (Join-Path $forkPkg '*') $resPkg -Recurse -Force
    node --check (Join-Path $resPkg 'lib\index.js')
    if ($LASTEXITCODE -ne 0) { throw 'tauri: index.js failed node --check' }
    Write-Host 'tauri: resources package installed'

    $m = [IO.File]::ReadAllText($manifest)
    if ($m -notmatch $name) {
        if (-not (Test-Path $backup)) { New-Item -ItemType Directory -Force -Path $backup | Out-Null }
        $orig = Join-Path $backup 'manifest.jsonc.orig'
        if (-not (Test-Path $orig)) { Copy-Item $manifest $orig -Force }
        $nl = if ($m.Contains([char]13)) { [string][char]13 + [string][char]10 } else { [string][char]10 }
        $anchor = '    ],' + $nl + '    ' + [char]34 + 'preset' + [char]34 + ': ['
        if (-not $m.Contains($anchor)) { throw 'tauri: manifest anchor not found' }
        $q = [char]34
        $entry = '      },' + $nl + '      {' + $nl +
            '        ' + $q + 'id' + $q + ': ' + $q + 'dsh-workbuddy-connect' + $q + ',' + $nl +
            '        ' + $q + 'spec' + $q + ': ' + $q + 'dsh-workbuddy-connect' + $q + ',' + $nl +
            '        ' + $q + 'name' + $q + ': ' + $q + 'DSH WorkBuddy Connect' + $q + ',' + $nl +
            '        ' + $q + 'repo' + $q + ': ' + $q + 'https://github.com/corrinehu/dsh-workbuddy-connect' + $q + $nl +
            '      },' + $nl + '    ],' + $nl + '    ' + $q + 'preset' + $q + ': ['
        [IO.File]::WriteAllText($manifest, $m.Replace($anchor, $entry), [Text.UTF8Encoding]::new($false))
        Write-Host 'tauri: built-in entry added'
    } else {
        Write-Host 'tauri: built-in entry already present'
    }
}

function Install-Electron {
    $appRoot = 'C:\Users\Maels\AppData\Local\Programs\DeepSeek Harness'
    if (-not (Test-Path $appRoot)) { Write-Host 'electron: not installed, skipped'; return }
    $ver = (Get-Item (Join-Path $appRoot 'DeepSeek Harness.exe')).VersionInfo.FileVersion
    Write-Host ('electron: desktop ' + $ver)

    $linked = 0
    # Electron 侧只装到明确指定的 profile（默认 desktop），避免误装到 tauri 等 profile。
    foreach ($pname in $ElectronProfiles) {
        $pdir = Join-Path $profiles $pname
        if (-not (Test-Path $pdir)) { Write-Warning ('electron: profile ' + $pname + ' not found'); continue }
        $target = Join-Path $pdir ('node_modules\' + $name)
        $parent = Split-Path $target -Parent
        if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
        if (Test-Path $target) {
            $item = Get-Item $target -Force
            if ($item.LinkType) { $item.Delete() } else { Remove-Item $target -Recurse -Force }
        }
        New-Item -ItemType Junction -Path $target -Target $forkPkg | Out-Null
        Write-Host ('electron: [' + $pname + '] linked -> ' + $forkPkg)
        $linked += 1
    }
    if ($linked -eq 0) { Write-Warning 'electron: no desktop-style profile found' }
}

if ($Revert) {
    $appRes = 'C:\Users\Maels\AppData\Local\DSH Tauri\resources'
    $manifest = Join-Path $appRes 'manifest.jsonc'
    if (Test-Path $manifest) {
        $text = [IO.File]::ReadAllText($manifest)
        $pattern = '\s*,\s*\{\s*' + [char]34 + 'id' + [char]34 + ':\s*' + [char]34 + 'dsh-workbuddy-connect' + [char]34 + '[\s\S]*?\}(?=\s*\])'
        $stripped = [regex]::Replace($text, $pattern, '')
        if ($stripped -ne $text) { [IO.File]::WriteAllText($manifest, $stripped, [Text.UTF8Encoding]::new($false)); Write-Host 'tauri: built-in entry removed' }
    }
    $resPkg = Join-Path $appRes ('node_modules\' + $name)
    if (Test-Path $resPkg) { Remove-Item $resPkg -Recurse -Force; Write-Host 'tauri: package removed' }
    Write-Host 'reverted'
    exit 0
}

if ($Target -in @('all', 'tauri')) { Install-Tauri }
if ($Target -in @('all', 'electron')) { Install-Electron }

if (-not $NoRestart) {
    Write-Host ''
    Write-Host 'Now restart the desktop app you want to test (this script does not kill a running host).'
}
Write-Host 'done'