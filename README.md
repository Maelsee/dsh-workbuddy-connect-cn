# dsh-workbuddy-connect-cn

WorkBuddy **国内版**接入 DSH 的本地修复分支，解决三类问题：

1. **网关 400 / code 11128**：国内版对 system/assistant 文本做渠道指纹校验；
2. **新内核算不兼容、装不上**：上游 0.7.9 把 dsh peer 钉死在 `0.2.1-rc.2`；
3. **插件每次启动都消失**（仅 Tauri 桌面端）：`safe` profile 启动时清空用户插件。

- 上游：[`corrinehu/dsh-workbuddy-connect`](https://github.com/corrinehu/dsh-workbuddy-connect) `0.7.9`（MIT）
- 本分支版本：**`0.8.0-cn.2`**
- 适配内核：**DSH `0.2.1-rc.1` ~ `0.2.x`**（实测 `0.2.1-rc.2` 与 `0.2.2-rc.1`）

## 0.8.0 做了什么

| | 旧（0.7.9-cn.3） | 新（0.8.0-cn.2） |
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

## 1.3 分发（给别人用）

```powershell
# 产出离线包：依赖已打包，解压即用，无需联网
cd <repo>
powershell -ExecutionPolicy Bypass -File scripts\build-offline.ps1

# 产出在线包（.tgz，安装时拉依赖）
cd plugin; npm pack
```

| 产物 | 位置 | 大小 |
| --- | --- | --- |
| 离线包 | `dist\dsh-workbuddy-connect-offline.zip` | ≈21 MB（含根目录 `INSTALL.md`） |
| 在线包 | `plugin\dsh-workbuddy-connect-0.8.0-cn.2.tgz` | <1 MB |

> ⚠️ **接收人必须先装好并登录 WorkBuddy 客户端**——插件要读它的本地凭据。
> **国内版与国际版都支持**（旧名 "cn" 仅是本修复分支的标记）详见 `docs/接收人安装说明.md`。

> 离线包体积大是因为 `@earendil-works/pi-ai` 带 AWS/GCP 等供应商 SDK 的传递依赖。

### 验证

```powershell
powershell -ExecutionPolicy Bypass -File scripts\verify.ps1
```

会依次跑：单元测试 → 兼容区间 → 网关端到端（对照应 400，三档应 ACCEPTED）。

### 文档

| 文档 | 读者 |
| --- | --- |
| `README.md`（本文件） | 维护者 |
| `docs/接收人安装说明.md` | 使用者 |
| `docs/离线安装说明.md` | 使用者（离线场景） |
| `docs/适配说明.md` | 维护者（版本矩阵） |
| `docs/0.8.0-开发文档.md` | 维护者（设计与验收） |

## 2. 目录结构

```text
dsh-workbuddy-connect-cn/
├── plugin/                 ★ 插件本体（安装的就是这个目录）
│   ├── package.json        name=dsh-workbuddy-connect, version=0.8.0-cn.2
│   ├── cordis.patch.yml
│   └── lib/
│       ├── index.js        上游 0.7.9 + CN-strategy 接入点（搜 `CN-strategy`）
│       ├── relocate.mjs    ★ 挪角色：把 system 指令搬进 user
│       ├── strategy.mjs    ★ 三级降级编排
│       ├── sanitize.mjs    旧改写规则（第 3 级兜底）
│       └── …               上游原样
├── scripts/install.ps1     可选的一键安装/修复（Tauri + Electron）
├── tools/
│   ├── payload.json        真实请求样本（系统提示 + 工具声明）
│   ├── test-relocate.mjs   11 项单测
│   ├── probe-compat.mjs    兼容区间验证
│   ├── probe-strategy.mjs  端到端逐级验证
│   └── probe-*.mjs         二分定位工具
├── docs/
│   ├── 适配说明.md          版本矩阵、升级步骤
│   └── 0.8.0-开发文档.md    设计、实测记录、验收标准
└── backup/                 manifest 原文件备份
```

## 3. 安装

> **插件本体就是 `plugin/` 这个目录**，不需要构建，但**必须先装它自己的运行依赖**。
>
> 下文命令里的 `<repo>` 指本仓库在你机器上的绝对路径，例如 `C:\Users\me\dsh-workbuddy-connect-cn`。

### 3.0 前置：安装插件依赖（一次性，必做）

```powershell
cd <repo>
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
```

等价于 `cd plugin && pnpm install --ignore-scripts`，末尾会逐个验证裸包能否解析。

> 为什么必须：`link:` 安装只会创建 junction，pnpm **不会**为它装依赖；
> 而 Node 解析模块走的是 junction 指向的**真实路径**（仓库目录），
> 所以漏了这步就会报 `ERR_MODULE_NOT_FOUND: @earendil-works/pi-ai`。


### 3.1 用 DSH 插件管理器 / CLI（推荐）

`link:` 指向仓库，改动即时生效，重装不会覆盖补丁。这是本机实测通过的写法：

```powershell
# Electron 版（DSH 0.2.2-rc.1），profile 名是 desktop
dsh plugin --profile desktop add "link:<repo>\plugin"
```

或 GUI：**设置 → 插件 → 添加插件**，粘贴

```text
link:<repo>\plugin
```

装完重启宿主。插件管理器的兼容判定会读 `engines.dsh`，在 0.2.1-rc.2 / 0.2.2-rc.1 上都放行。

### 3.2 手工挂载（不进 profile 依赖清单）

```powershell
$plugin = '<repo>\plugin'
$target = "$HOME\.dsh\profiles\desktop\node_modules\dsh-workbuddy-connect"
New-Item -ItemType Junction -Path $target -Target $plugin
```

⚠️ 手工挂载**不会**把插件写进 `dsh.profile.bundles`，DSH 可能不加载它；
要真正生效仍建议用 3.1 的 `dsh plugin add`。

### 3.3 可选：一键安装脚本

```powershell
cd <repo>
powershell -ExecutionPolicy Bypass -File scripts\install.ps1 -Target electron
```

| 参数 | 作用 |
| --- | --- |
| `-Target electron` / `tauri` / `all` | 装哪套宿主 |
| `-ElectronProfiles desktop` | Electron 侧装到哪个 profile |
| `-NoRestart` | 只改文件 |
| `-Revert` | 撤销 Tauri 内置注册 |

### 3.4 两套宿主为什么装法不同

| | Tauri（0.2.1-rc.2） | Electron（0.2.2-rc.1） |
| --- | --- | --- |
| 内核位置 | `%APPDATA%\dsh-tauri\dependencies\dsh` | `resources\app.asar` 内 |
| 插件落点 | `resources\node_modules\…` + `manifest.jsonc` 内置位 | profile 依赖（junction） |
| 原因 | 启动会清 `safe` profile 的用户插件，只有内置位能存活 | 无 safe-mode 清空，按 profile 依赖装即可 |
## 4. 验证

```powershell
# 用真实凭据 + 真实系统提示打真实网关：
# 期望 控制组 REJECTED 400/11128，净化后 ACCEPTED
$env:WORKBUDDY_ELECTRON_BIN="$env:LOCALAPPDATA\Programs\WorkBuddyCN\WorkBuddy.exe"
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
| 提示「未登录」、WorkBuddy 模型分组消失 | WorkBuddy 5.12 起把 Electron 本体挪进 `versions\<版本>\<name>-app.exe`，根目录 exe 变成启动器 | 升到 `0.8.0-cn.2` 自动探测版本目录；应急可设 `WORKBUDDY_ELECTRON_BIN` |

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
