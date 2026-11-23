# 一键验证 WorkBuddy 国内版插件（真实凭据 + 真实系统提示 + 真实网关）。
#
#   powershell -ExecutionPolicy Bypass -File scripts\verify.ps1
#
# 前置：WorkBuddy 国内版已安装并登录。
#      若 WorkBuddy 装在非默认位置，设置环境变量 WORKBUDDY_ELECTRON_BIN 指向 WorkBuddy.exe。
param(
    [string]$RepoRoot = (Split-Path -Parent $PSScriptRoot),
    [string]$ElectronBin = $env:WORKBUDDY_ELECTRON_BIN
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$plugin = Join-Path $RepoRoot 'plugin'
if (-not (Test-Path (Join-Path $plugin 'package.json'))) { throw "plugin not found: $plugin" }

if ($ElectronBin -and (Test-Path $ElectronBin)) {
    $env:WORKBUDDY_ELECTRON_BIN = $ElectronBin
    Write-Host "electron: $ElectronBin"
} elseif (-not $env:WORKBUDDY_ELECTRON_BIN) {
    $guess = 'D:\Programs\WorkBuddyCN\WorkBuddy.exe'
    if (Test-Path $guess) {
        $env:WORKBUDDY_ELECTRON_BIN = $guess
        Write-Host "electron: $guess (auto-detected)"
    } else {
        Write-Warning '未找到 WorkBuddy.exe；若凭据读取失败，请设置 WORKBUDDY_ELECTRON_BIN'
    }
}

Write-Host ''
Write-Host '=== 1. 单元测试 ==='
Push-Location $RepoRoot
try {
    node tools\test-relocate.mjs
    if ($LASTEXITCODE -ne 0) { throw 'unit tests failed' }
} finally { Pop-Location }

Write-Host ''
Write-Host '=== 2. 兼容区间 ==='
Push-Location $RepoRoot
try {
    node tools\probe-compat.mjs 0.2.1-rc.2 0.2.2-rc.1
    if ($LASTEXITCODE -ne 0) { throw 'compatibility check failed' }
} finally { Pop-Location }

Write-Host ''
Write-Host '=== 3. 网关端到端（对照应 400，三档应 ACCEPTED）==='

$probe = Join-Path $plugin '_verify.mjs'
$script = @'
import { readFileSync } from 'node:fs';
const HB = await import('./lib/host-heartbeat-SJaZ33tR.js');
const { applyCnStrategy } = await import('./lib/strategy.mjs');
const prepareChatBody = HB.P, Client = HB.O, Store = HB.m, CN = HB.S;

const payloadPath = new URL('./tools/payload.json', 'file:///' + process.cwd().replace(/\\/g, '/') + '/').pathname;
const { system, toolDefs } = JSON.parse(readFileSync(process.env.WB_PAYLOAD, 'utf8'));
const body = { model: 'deepseek-v4.1-flash', stream: true, tools: toolDefs,
  messages: [{ role: 'system', content: system }, { role: 'user', content: 'Reply with exactly: OK' }] };
const raw = prepareChatBody(JSON.stringify(body));

const client = new Client();
const store = new Store({ variant: CN, refresh: (c) => client.refreshToken(c) });
let cred;
try { cred = await store.resolve(); } catch (e) {
  console.log('  ❌ 读取凭据失败：' + String(e).split('\n')[0]);
  console.log('     确认 WorkBuddy 国内版已安装并登录，或设置 WORKBUDDY_ELECTRON_BIN');
  process.exit(2);
}
console.log('  网关域名: ' + cred.domain);

async function send(j) {
  let r;
  try { r = await client.chatStream(cred, j); } catch (e) { return 'THROW ' + String(e).slice(0, 60); }
  if (!r.ok) return 'REJECTED http=' + r.status;
  const rd = r.response.body.getReader();
  for (;;) { const { done } = await rd.read(); if (done) break; }
  return 'ACCEPTED';
}

const control = await send(raw);
console.log('  对照（不处理）: ' + control + '   <- 期望 REJECTED');
let allOk = true;
for (const lv of [1, 2, 3]) {
  const o = applyCnStrategy(raw, { region: 'cn', level: lv });
  const res = await send(o.bodyJson);
  const ok = res === 'ACCEPTED';
  if (!ok) allOk = false;
  console.log('  level ' + lv + ': ' + (ok ? '✅' : '❌') + ' ' + res + '  [' + (o.applied.join(',') || 'none') + ']');
}
if (!allOk) { console.log('  ⚠️ 有档位未通过：网关可能新增了指纹，需更新规则'); process.exit(1); }
console.log('  ✅ 三档全部通过');
'@

[IO.File]::WriteAllText($probe, $script, [Text.UTF8Encoding]::new($false))
$env:WB_PAYLOAD = Join-Path $RepoRoot 'tools\payload.json'
try {
    Push-Location $plugin
    try { node _verify.mjs } finally { Pop-Location }
    if ($LASTEXITCODE -ne 0) { Write-Warning '端到端验证未完全通过' }
} finally {
    Remove-Item $probe -Force -ErrorAction SilentlyContinue
    Remove-Item Env:\WB_PAYLOAD -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host 'done.'
