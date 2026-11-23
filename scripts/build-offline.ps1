# 生成 WorkBuddy 国内版插件的离线分发包（依赖已打包，解压即用）。
#
#   powershell -ExecutionPolicy Bypass -File scripts\build-offline.ps1
#
# 关键点：pnpm 默认产出 junction/符号链接结构，直接拷到别的机器会全是断链。
# 这里用 --config.node-linker=hoisted 得到扁平真实目录，并在打包前硬校验链接数为 0。
param(
    [string]$RepoRoot = (Split-Path -Parent $PSScriptRoot)
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$plugin = Join-Path $RepoRoot 'plugin'
$dist = Join-Path $RepoRoot 'dist'
$work = Join-Path $dist 'offline-build'
$pkg = Join-Path $work 'dsh-workbuddy-connect'

if (-not (Test-Path (Join-Path $plugin 'package.json'))) { throw "plugin not found: $plugin" }
if (Test-Path $work) { Remove-Item $work -Recurse -Force }
New-Item -ItemType Directory -Force -Path $pkg | Out-Null

Write-Host 'staging plugin sources...'
foreach ($item in @('lib', 'cordis.patch.yml', 'package.json', 'LICENSE', 'THIRD_PARTY_NOTICES.txt', 'README.md', 'README.en.md')) {
    Copy-Item (Join-Path $plugin $item) $pkg -Recurse -Force
}

# 接收人安装说明：源在 docs/，随包分发，脚本重建也不会丢。
$docSource = Join-Path $RepoRoot 'docs\离线安装说明.md'
if (-not (Test-Path $docSource)) { throw "install doc not found: $docSource" }
Copy-Item $docSource (Join-Path $pkg '安装说明.md') -Force

Write-Host 'installing deps (hoisted)...'
Push-Location $pkg
try {
    # 必须用 CLI 参数：.npmrc 经 PowerShell 写入会带 BOM，pnpm 解析失败后只建目录不装包。
    pnpm install --prod --ignore-scripts --config.node-linker=hoisted
    if ($LASTEXITCODE -ne 0) { throw 'pnpm install failed' }
    Remove-Item 'node_modules\.pnpm' -Recurse -Force -ErrorAction SilentlyContinue
} finally { Pop-Location }

$installed = (Get-ChildItem (Join-Path $pkg 'node_modules') -Force -ErrorAction SilentlyContinue | Measure-Object).Count
if ($installed -lt 3) { throw "pnpm installed nothing (top-level entries: $installed)" }

# 校验：不得残留 junction / symlink，否则对方拷贝会断链。
$links = Get-ChildItem (Join-Path $pkg 'node_modules') -Recurse -Force -ErrorAction SilentlyContinue |
    Where-Object { $_.LinkType -eq 'Junction' -or $_.LinkType -eq 'SymbolicLink' }
if ($links.Count -gt 0) { throw "offline bundle still contains $($links.Count) link(s); cannot ship" }

foreach ($f in @('lib\index.js', 'lib\relocate.mjs', 'lib\strategy.mjs', 'lib\sanitize.mjs',
                'node_modules\@earendil-works\pi-ai\package.json', '安装说明.md')) {
    if (-not (Test-Path (Join-Path $pkg $f))) { throw "offline bundle missing: $f" }
}

node --check (Join-Path $pkg 'lib\index.js')
if ($LASTEXITCODE -ne 0) { throw 'index.js syntax error' }

$zip = Join-Path $dist 'dsh-workbuddy-connect-offline.zip'
$rootDoc = Join-Path $work '离线安装说明.md'
Copy-Item $docSource $rootDoc -Force
# 用 tar 而非 Compress-Archive：后者在 1.4 万个小文件上要 10+ 分钟，tar 约 7 秒。
Remove-Item $zip -Force -ErrorAction SilentlyContinue
Push-Location $work
try {
    tar -a -cf $zip (Split-Path $pkg -Leaf) (Split-Path $rootDoc -Leaf)
    if ($LASTEXITCODE -ne 0) { throw 'tar failed to create the archive' }
} finally { Pop-Location }

$mb = [Math]::Round((Get-Item $zip).Length / 1MB, 2)
Write-Host ''
Write-Host "built: $zip ($mb MB)"
Write-Host 'recipient: unzip -> settings -> plugins -> add plugin -> paste folder path -> restart'
