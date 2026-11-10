# Install / repair / revert the WorkBuddy CN (11128) fix for the DSH Tauri desktop.
#
#   powershell -ExecutionPolicy Bypass -File scripts/install.ps1           # install or repair
#   powershell -ExecutionPolicy Bypass -File scripts/install.ps1 -Revert   # undo the built-in registration
#   ... -NoRestart                                                 # skip the host restart
#
# Why it is built this way:
#   The desktop host launches the *safe* profile, and the Rust side purges "user
#   plugins" from that profile at every start (SAFE_MODE_PLUGIN_PURGE). A normal
#   `dsh plugin add` therefore disappears on the next launch. The only durable
#   slot is a built-in plugin: resources/node_modules/<name> plus a plugins.built-in
#   entry, which the app auto-installs and auto-heals on every startup.
param(
    [switch]$Revert,
    [switch]$NoRestart,
    [string]$RepoRoot = (Split-Path -Parent $PSScriptRoot)
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$name     = 'dsh-workbuddy-connect'
$appRes   = 'C:\Users\Maels\AppData\Local\DSH Tauri\resources'
$resPkg   = Join-Path $appRes ("node_modules\" + $name)
$manifest = Join-Path $appRes 'manifest.jsonc'
$forkPkg  = Join-Path $RepoRoot 'plugin'
$backup   = Join-Path $RepoRoot 'backup'
$profiles = Join-Path $HOME '.dsh\profiles'
$exe      = 'C:\Users\Maels\AppData\Local\DSH Tauri\deepseek-harness-desktop.exe'

function Get-DshNodePid {
    $proc = Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
        Where-Object { $_.CommandLine -like "*bin.js*--profile*" } |
        Select-Object -First 1
    if ($proc) { return $proc.ProcessId }
    return 0
}

function Restart-Host {
    $oldHost = (Get-Process -Name "deepseek-harness-desktop" -ErrorAction SilentlyContinue | Select-Object -First 1).Id
    $oldNode = Get-DshNodePid
    if ($oldHost) { Stop-Process -Id $oldHost -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 5
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
        Where-Object { $_.CommandLine -like "*bin.js*--profile*" } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 3
    if (-not (Test-Path $exe)) { throw "desktop exe not found: $exe" }
    Start-Process -FilePath $exe | Out-Null
    for ($i = 0; $i -lt 45; $i++) {
        Start-Sleep -Seconds 2
        $node = Get-DshNodePid
        if ($node -ne 0 -and $node -ne $oldNode) { break }
    }
    $newNode = Get-DshNodePid
    Write-Host ("host restarted: harness node " + $oldNode + " -> " + $newNode)
    if ($newNode -eq $oldNode) { throw "harness node PID did not change: the patch is NOT running" }
}

if ($Revert) {
    if (Test-Path $manifest) {
        $text = [IO.File]::ReadAllText($manifest)
        $pattern = "\s*,\s*\{\s*`"id`":\s*`"dsh-workbuddy-connect`"[\s\S]*?\}(?=\s*\])"
        $stripped = [regex]::Replace($text, $pattern, "")
        if ($stripped -ne $text) {
            [IO.File]::WriteAllText($manifest, $stripped, [Text.UTF8Encoding]::new($false))
            Write-Host "manifest: built-in entry removed"
        }
    }
    if (Test-Path $resPkg) { Remove-Item $resPkg -Recurse -Force; Write-Host "resources: package removed" }
    if (-not $NoRestart) { Restart-Host }
    Write-Host "reverted"
    exit 0
}

# 1. canonical fork -> app resources (what the app auto-heals from)
if (-not (Test-Path $forkPkg)) { throw "fork package missing: $forkPkg" }
if (Test-Path $resPkg) { Remove-Item $resPkg -Recurse -Force }
New-Item -ItemType Directory -Force -Path $resPkg | Out-Null
Copy-Item (Join-Path $forkPkg "*") $resPkg -Recurse -Force
node --check (Join-Path $resPkg "lib\index.js")
if ($LASTEXITCODE -ne 0) { throw "patched index.js failed node --check" }
node --check (Join-Path $resPkg "lib\sanitize.mjs")
if ($LASTEXITCODE -ne 0) { throw "sanitize.mjs failed node --check" }
Write-Host ("resources: " + $name + " installed")

# 2. built-in registration (survives the safe-profile purge and relaunches)
$m = [IO.File]::ReadAllText($manifest)
if ($m -notmatch "dsh-workbuddy-connect") {
    if (-not (Test-Path $backup)) { New-Item -ItemType Directory -Force -Path $backup | Out-Null }
    if (-not (Test-Path (Join-Path $backup "manifest.jsonc.orig"))) {
        Copy-Item $manifest (Join-Path $backup "manifest.jsonc.orig") -Force
    }
    $anchor = "    ],`r`n    `"preset`": ["
    if ($m.Contains($anchor)) { $nlUsed = "`r`n" } else {
        $anchor = "    ],`n    `"preset`": ["
        if ($m.Contains($anchor)) { $nlUsed = "`n" } else { throw "manifest anchor not found; add a plugins.built-in entry manually" }
    }
    $entry = "      },`n      {`n" +
        "        `"id`": `"dsh-workbuddy-connect`",`n" +
        "        `"spec`": `"dsh-workbuddy-connect`",`n" +
        "        `"name`": `"DSH WorkBuddy Connect`",`n" +
        "        `"repo`": `"https://github.com/corrinehu/dsh-workbuddy-connect`"`n" +
        "      },`n    ],`n    `"preset`": ["
    $m = $m.Replace($anchor, $entry)
    [IO.File]::WriteAllText($manifest, $m, [Text.UTF8Encoding]::new($false))
    Write-Host "manifest: built-in entry added"
} else {
    Write-Host "manifest: built-in entry already present"
}

# 3. report profile linkage
Get-ChildItem $profiles -Directory | ForEach-Object {
    $pkgJson = Join-Path $_.FullName "package.json"
    if (-not (Test-Path $pkgJson)) { return }
    if (-not ([IO.File]::ReadAllText($pkgJson) -match "dsh-workbuddy-connect")) { return }
    $target = Join-Path $_.FullName ("node_modules\" + $name)
    if (Test-Path $target) { Write-Host ("[" + $_.Name + "] linked -> " + $target) }
    else { Write-Host ("[" + $_.Name + "] declared, not linked yet (the host heals it on startup)") }
}

if (-not $NoRestart) { Restart-Host }
Write-Host "done"
