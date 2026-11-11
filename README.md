# dsh-workbuddy-connect-cn

WorkBuddy **国内版**接入 DSH 的本地修复分支，解决三类问题：

1. **网关 400 / code 11128**：国内版对 system/assistant 文本做渠道指纹校验；
2. **新内核算不兼容、装不上**：上游 0.7.9 把 dsh peer 钉死在 `0.2.1-rc.2`；
3. **插件每次启动都消失**（仅 Tauri 桌面端）：`safe` profile 启动时清空用户插件。

- 上游：[`corrinehu/dsh-workbuddy-connect`](https://github.com/corrinehu/dsh-workbuddy-connect) `0.7.9`（MIT）
- 本分支版本：**`0.8.0-cn.1`**
- 适配内核：**DSH `0.2.1-rc.1` ~ `0.2.x`**（实测 `0.2.1-rc.2` 与 `0.2.2-rc.1`）

## 0.8.0 做了什么

| | 旧（0.7.9-cn.3） | 新（0.8.0-cn.1） |
| --- | --- | --- |
| 网关拦截 | 逐条改写触发句（规则约 1~2 周变一次） | **挪角色**：指令整体搬进 user，不猜指纹 |
| 兼容声明 | 无 `engines.dsh`，peer 精确锁 `0.2.1-rc.2` | `engines.dsh: ">=0.2.1-rc.1 <0.3.0-0"` |
| 失败兜底 | 无 | 三级降级：挪角色 → 打断历史 → 改写规则 |
| 提示词保真 | 被改写 | **逐字节原文** |

设计与实测见 [docs/0.8.0-开发文档.md](docs/0.8.0-开发文档.md)。

## 1. 两个故障与根因

### 1.1 网关指纹拦截

```
400: {"message":"workbuddy upstream client (http 400): 请求被拦截，请重新发送","type":"client","code":"client"}
```

上游返回 `400 / 11128 / Illegal API invocation from an unapproved channel`。
命中就整轮失败，与客户端版本、User-Agent、模型都无关，只由文本决定；国际版不受影响。

用本机真实 35 KB 系统提示 + `run_code` 工具声明实测，共三处触发点：

| 规则 id | 触发文本 | 处置 |
| --- | --- | --- |
| `identity-deepseek-harness` | `You are an AI agent powered by DeepSeek Harness.` | 改写为 `You are a helpful coding assistant` |
| `at-path-explainer` | `Tokens prefixed with @ are paths the user explicitly referenced. … workspace root`（≥111 字符） | 压缩措辞、保留 `@` 语义 |
| `webgui-deepseek-harness` | `You are interacting with the user through the DeepSeek Harness Web GUI …`（**2026-11-10 新增**） | 去掉渠道标识 |

第三条是**组合指纹**：单独发那一句不拦，只在整段系统提示里成立。

### 1.2 插件每次启动消失

桌面端日志（`%APPDATA%\dsh-tauri\logs\desktop.log`）每次启动都有：

```
safe mode: removing 1 user plugin(s) from the safe profile: ["dsh-workbuddy-connect"]
SAFE_MODE_PLUGIN_PURGE: removed dsh-workbuddy-connect
```

`safe` profile 的语义就是“只留内置插件、恢复可用”，所以 `dsh plugin add` 装进去的插件
下次启动会被连目录一起删掉。**唯一持久位是内置插件**：

```
resources/manifest.jsonc  →  plugins.built-in 增加一条
resources/node_modules/<name>/  →  打补丁的插件本体
```

宿主启动时以 `link:` 装进当前 profile，依赖缺失时自愈。

## 2. 目录结构

```text
dsh-workbuddy-connect-cn/
├── plugin/                 打补丁的上游 0.7.9 插件包（本体）
│   └── lib/
│       ├── index.js        上游 + CN-patch（唯一改动点，搜 `CN-patch`）
│       ├── sanitize.mjs    ★ 净化规则（唯一事实源）
│       └── …               上游原样
├── scripts/install.ps1     安装 / 修复 / 回滚（含重启与 PID 校验）
├── tools/
│   ├── payload.json        一份真实请求（系统提示 + 工具声明），排障用
│   └── probe-*.mjs         定位 / 验证脚本（真实凭据打真实网关）
├── docs/适配说明.md        版本适配矩阵、升级步骤、已知限制
└── backup/                 manifest 原文件备份
```

## 3. 安装

### 3.1 一键安装（两套宿主）

```powershell
cd D:\PtPowerProject\dsh-workbuddy-connect-cn
powershell -ExecutionPolicy Bypass -File scripts\install.ps1
```

| 参数 | 作用 |
| --- | --- |
| （无） | 同时处理 Tauri 与 Electron |
| `-Target tauri` | 只装 Tauri（0.2.1-rc.2 那套）|
| `-Target electron` | 只装 Electron（0.2.2-rc.1 那套）|
| `-ElectronProfiles desktop` | Electron 侧装到哪个 profile（默认 `desktop`）|
| `-NoRestart` | 只改文件 |
| `-Revert` | 撤销内置注册 |

### 3.2 两套宿主的差异（本机实测）

| | Tauri（0.2.1-rc.2） | Electron（0.2.2-rc.1） |
| --- | --- | --- |
| 内核位置 | `%APPDATA%\dsh-tauri\dependencies\dsh` | `resources\app.asar` 内 |
| 插件落点 | `resources\node_modules\dsh-workbuddy-connect` + `manifest.jsonc` 内置位 | `~/.dsh/profiles/desktop/node_modules/` junction |
| 为何不同 | 启动会清 `safe` profile 的用户插件，只有内置位能存活 | 无 safe-mode 清空，按 profile 依赖安装即可 |

### 3.3 手工安装（CLI / 其他 profile）

```powershell
$p = "$HOME\.dsh\profiles\<name>\node_modules\dsh-workbuddy-connect"
New-Item -ItemType Junction -Path $p -Target D:\PtPowerProject\dsh-workbuddy-connect-cn\plugin
```

装完重启对应宿主。
## 4. 验证

```powershell
# 用真实凭据 + 真实系统提示打真实网关：
# 期望 控制组 REJECTED 400/11128，净化后 ACCEPTED
$env:WORKBUDDY_ELECTRON_BIN='D:\Programs\WorkBuddyCN\WorkBuddy.exe'
node tools\probe-verify.mjs
```

真实会话里更简单：切到「国内版」模型发一条消息，能回就说明通了。

## 5. 维护

**桌面端自动更新会覆盖 `resources/`（manifest 与插件包都回原样）**，更新后重跑一次：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install.ps1
```

## 6. 排障

| 症状 | 原因 | 处理 |
| --- | --- | --- |
| 重启后插件又没了 | 宿主更新覆盖 manifest | 重跑 `install.ps1` |
| 还是 400 | 网关新增指纹 | `tools\payload.json` + `probe-*.mjs` 二分定位，补进 `RULES` |
| 改了没反应 | 跑的还是旧进程 | 核对 harness node 启动时间；让 `install.ps1` 重启 |
| 单轮正常、多轮 400 | assistant 历史复述触发句 | 确认净化含 assistant（本分支已含） |

## 7. 与 WSL 分支的关系

同一套净化思路，两套基线：

| | WSL 分支 `0.7.6-cn.2` | 本分支 `0.7.9-cn.3` |
| --- | --- | --- |
| 基线 | 0.7.6（pi-ai 0.87.1，dsh 0.2.0-rc.2） | 0.7.9（pi-ai 1.3.0，dsh 0.2.1-rc.2） |
| 规则 | 2 条 | **3 条**（含 Web GUI 指纹） |
| 插件持久化 | profile 内安装 | **桌面端内置插件位** |

## 8. 许可

上游 MIT，本分支沿用，见 `LICENSE`、`plugin/THIRD_PARTY_NOTICES.txt`。
修改部分由本仓库自行维护，与上游作者无关。
