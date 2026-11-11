# 安装插件自身的运行依赖（link: 安装的前置步骤）。
#
# 为什么必须做这一步：
#   `dsh plugin add link:<dir>` 只会创建一个 junction，pnpm 不会为它安装依赖。
#   而 Node 解析模块时用的是**真实路径**（junction 指向的仓库目录），
#   所以缺依赖时会报：
#     ERR_MODULE_NOT_FOUND: Cannot find package '@earendil-works/pi-ai'
#   在仓库的 plugin/ 下装一次依赖即可。
$ErrorActionPreference = 'Stop'
$plugin = Join-Path (Split-Path -Parent $PSScriptRoot) 'plugin'
if (-not (Test-Path (Join-Path $plugin 'package.json'))) { throw "plugin package not found: $plugin" }
Write-Host "installing dependencies in $plugin"
Push-Location $plugin
try {
    pnpm install --ignore-scripts
    if ($LASTEXITCODE -ne 0) { throw 'pnpm install failed' }
} finally {
    Pop-Location
}
Write-Host ''
Write-Host 'verifying module resolution...'
$probe = Join-Path $plugin 'lib\_setup_probe.mjs'
@'
const specs = ["@earendil-works/pi-ai", "@earendil-works/pi-ai/api/openai-completions.lazy", "@deepseek-ai/dsh-llm", "@deepseek-ai/dsh-llm-pi-ai", "@deepseek-ai/dsh-home-paths", "@deepseek-ai/schemastery"];
let bad = 0;
for (const s of specs) {
    try { await import(s); console.log('  ok   ' + s); }
    catch (e) { bad++; console.log('  FAIL ' + s + ' : ' + String(e.message).split('\n')[0]); }
}
try { await import('./index.js'); console.log('  ok   ./index.js'); }
catch (e) { bad++; console.log('  FAIL ./index.js : ' + String(e.message).split('\n')[0]); }
if (bad > 0) { console.error('\n' + bad + ' module(s) failed to resolve'); process.exit(1); }
console.log('\nall imports resolve');
'@ | Set-Content -Path $probe -Encoding utf8
try {
    node $probe
    if ($LASTEXITCODE -ne 0) { throw 'dependency verification failed' }
} finally {
    Remove-Item $probe -Force -ErrorAction SilentlyContinue
}
Write-Host ''
Write-Host 'done. Now install the plugin into a profile:'
Write-Host '  dsh plugin --profile desktop add "link:<repo>\plugin"'
