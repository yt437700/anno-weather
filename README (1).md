# Anno 插件开发套件（Anno Plugin DevKit）

这是给 **第三方插件开发** 用的完整开发套件：自带 **可直接运行的公告栏主程序**（真实 Electron 运行时、
真实插件加载器、真实 IPC 与 DOM 代理）、完整 SDK 类型与文档、模板与示例，以及固定的插件工作区。

**不需要**克隆主程序仓库、编译主程序或访问主程序源码。

| 项 | 值 |
|---|---|
| 套件版本 | `{{KIT_VERSION}}` |
| 构建时间 | `{{KIT_BUILD_TIME}}` |
| 主程序版本 | `{{APP_VERSION}}`（edition=`{{APP_EDITION}}`, channel=`{{APP_CHANNEL}}`） |
| 主程序构建时间 | `{{APP_BUILD_TIME}}` |
| SDK 版本 | `{{SDK_VERSION}}` |
| 运行时平台 | `{{PLATFORM}}-{{ARCH}}` |

> **注意：** 本套件是**专为开发构建的环境**：外部插件加载能力仅在本devkit内生效，正式发布的程序仍然不会带有此功能

## 0. 开发规范

改动前先读 `docs/devkit-guide.md`（原套件根目录的 `agents.md`，2027-01-02 迁入 docs/ 以避开与项目 `AGENTS.md` 的大小写冲突）。它规定了可写范围（只允许在 `workspace/` 内工作）、`runtime/` 只读（不得解包、修改或重新打包 `runtime/anno/resources/app.asar`）、外部插件加载的合法路径，以及正式发布程序不带外部插件加载能力等约束。

---

## 1. 目录结构

```text
anno-plugin-devkit/
├── README.md                  ← 本文件
├── VERSION.json               ← 套件/主程序/构建信息（机器可读）
├── docs/                      ← 开发者文档统一入口（README 为分类索引）
│   ├── README.md              ← 文档总览与阅读顺序
│   ├── 插件开发指南.md
│   ├── SDK-API-参考.md
│   └── 构建与发布.md
├── runtime/
│   └── anno/                  ← 真实公告栏主程序（Electron 打包产物，可直接运行）
├── sdk/                       ← Anno Plugin SDK（类型 + 模板 + 示例）
│   ├── README.md
│   ├── index.d.ts             ← 类型定义（唯一权威）
│   ├── package.json
│   ├── tsconfig.json
│   ├── templates/basic/       ← 基础插件模板
│   └── examples/              ← 三个完整示例：hello-anno / interactive-button / weather-plugin
├── workspace/
│   ├── README.md
│   └── plugins/               ← **你的插件放这里**（<插件ID>/main.js）
│       └── hello-anno/        ← 预置的示例插件（已编译，可直接运行；可删）
├── data/                      ← 程序专属数据目录（配置/日志/存储，可删除重建）
├── tools/
│   └── typescript/            ← 随套件附带的 TypeScript 编译器（离线可用）
└── scripts/
    ├── start-dev.sh / .bat    ← 启动 DevKit（自动使用本目录 data/ 与 workspace/plugins/）
    ├── build-plugin.sh / .bat ← 用附带 TypeScript 编译一个插件工程
    ├── write-runtime-config.sh / .bat ← 重写运行时目录配置（start-dev 会自动调用）
    └── verify-devkit.sh       ← 冒烟自检（需要有图形环境）
```

工作应该在 `workspace/` 里开展，这是 **可写、可持久化** 的普通目录；你的所有修改只应该在这里面

---

## 2. 五分钟跑起来

### 2.1 启动程序（会加载 `workspace/plugins/` 里的示例插件）

```bash
./scripts/start-dev.sh          # Linux / macOS 终端
scripts\start-dev.bat           # Windows（双击或命令行）
```

首次启动会创建 `data/` 下的配置与日志。程序就是真实的公告栏主程序（不是测试替身）。

### 2.2 看日志确认插件被加载

```bash
tail -f data/logs/app.log | grep -E 'devkit-state|plugin\.init|plugin\.log'
```

应能看到（字段可能更多）：

```json
{"event":"devkit-state","active":true,"channel":"dev","externalPlugins":true,...}
{"event":"plugin.init","pluginId":"hello-anno",...}
{"event":"plugin.log","pluginId":"hello-anno","message":"hello-anno 徽标已挂载",...}
```

公告页右下角会出现 `Hello Anno` 徽标（由示例插件通过真实 DOM 句柄挂载）。

### 2.3 写你自己的插件

```bash
cp -r sdk/templates/basic workspace/my-plugin-src   # 1. 复制模板（改 main.ts 里的 id/name/version）
# 目录名必须与插件 id 一致，例如 id: "my-plugin"
cp sdk/index.d.ts workspace/my-plugin-src/sdk/index.d.ts   # 模板已自带，可跳过

./scripts/build-plugin.sh workspace/my-plugin-src          # 2. 编译（用套件自带 TypeScript）
mkdir -p workspace/plugins/my-plugin                       # 3. 放到工作区
cp workspace/my-plugin-src/dist/main.js workspace/plugins/my-plugin/main.js

./scripts/start-dev.sh                                     # 4. 重启程序即可加载
```

或者拷贝 SDK 里的完整示例工程（`sdk/examples/hello-anno`）作为起点。

> 插件改动 → 重新 `build-plugin.sh` → 覆盖 `workspace/plugins/<id>/main.js` → **重启程序**。
> 暂不支持 HMR（热更新）；这与主程序 v1 的插件能力一致。

---

## 3. 插件入口规范（与主程序内置插件完全一致）

`main.ts` 默认导出插件对象：

```ts
import type { AnnoAPI } from "@anno/plugin-sdk";

export default {
  id: "my-plugin",        // 必须与目录名一致，^[a-z0-9][a-z0-9._-]{0,63}$
  name: "我的插件",
  version: "1.0.0",
  async initialize(anno: AnnoAPI) { anno.logger.info("初始化成功"); },
  async destroy() { /* 可选：清理资源；主程序卸载插件时调用 */ },
};
```

要点：

- 只能 `import type { ... } from "@anno/plugin-sdk"`（SDK **只有类型**，没有运行时包）；
- 产物必须是 **CommonJS**（`module: "commonjs"`），加载器用 `require()` 加载 `main.js`；
- 不得 `require("electron")`，不得访问 `BrowserWindow` / `webContents` / `ipcMain`；
- 能力全部通过 `initialize(anno)` 注入（logger / config / text / mainwindow / storage / events / app，以及 DOM 句柄）。

完整规范、生命周期、超时、DOM 句柄失效规则、错误处理：见 `docs/`。

---

## 4. 开发文档

写插件前按需阅读以下文档，路径相对套件根目录。

| 主题 | 文档 |
|---|---|
| 文档总览、渠道能力矩阵 | `docs/README.md` |
| 插件开发：入口规范、生命周期、两层就绪模型、常见陷阱 | `docs/插件开发指南.md` |
| SDK API 参考：逐成员签名、返回值、错误行为 | `docs/SDK-API-参考.md`（`sdk/index.d.ts` 是类型唯一权威） |
| 构建与发布：渠道机制、外部插件加载、转内置、混淆 | `docs/构建与发布.md` |

具体主题的入口：

- 插件生命周期（`initialize` / `destroy`、初始化与销毁超时）：`插件开发指南.md` §6–7
- 存储（`anno.storage`）：`SDK-API-参考.md` §8
- 权限与加载机制（渠道、外部插件目录、blocklist、转内置）：`构建与发布.md` §2–3、§5–6
- DOM 操作与事件订阅：`SDK-API-参考.md` §10

示例插件（`sdk/examples/`、`workspace/plugins/hello-anno`）只演示部分接口；示例里没用到某个接口不代表 SDK 不提供，以 `sdk/index.d.ts` 和 `SDK-API-参考.md` 为准。

文档与实际行为不一致时，以当前套件自带的 `sdk/index.d.ts` 类型声明和真实运行行为（`scripts/start-dev.sh` + `data/logs/app.log`）为准逐项核对；记录现象（版本见 `VERSION.json`），核实后修正文档，不要把未经核实的结论写入交付物。

---

## 5. 数据目录与日志

| 路径 | 说明 |
|---|---|
| `data/app-config.json` | 程序配置（`anno.config` 读写的就是它） |
| `data/logs/app.log` | 统一应用日志（JSONL；插件日志事件为 `plugin.log` / `plugin.init`） |
| `data/plugin-data/<插件ID>.json` | `anno.storage` 的按插件隔离存储 |
| `data/` 其余子目录 | Chromium 缓存 / Cookie 等运行时数据 |

- 删除 `data/` 等于重置程序状态（插件存储也会清空）。
- 套件目录可整体移动；`data/` 与 `workspace/` 都相对套件根目录解析。

---

## 6. 常见问题

**插件没被加载？**
1. 确认路径是 `workspace/plugins/<插件ID>/main.js`（目录名 = 插件 `id`）；
2. 确认主入口是 `main.ts`
3. 看 `data/logs/app.log` 里的 `plugin.load-failed` / `plugin.init-failed` 事件；
4. 插件 ID 不能与已有插件（含内置插件，如 `class-rain`）重复，冲突不会自动释放，改 ID 或重启。

**插件报错会不会拖垮程序？** 不会。`initialize` 失败只影响该插件（10 秒超时），主程序继续运行。

**为什么这里能加载外部插件，我下载的正式版不行？** 详细见**开发规范**上方

**能改 `runtime/` 里的东西吗？** 绝对不行，详细见 **开发规范**

**无图形环境的服务器上能跑吗？** 不能——它，需要 X11/Wayland 显示环境
（无显示时启动会报 `Missing X server or $DISPLAY`）。开发插件请在有桌面的机器上进行。

**在容器 / 受限环境里启动报 SUID sandbox 错误？** 该环境的 `chrome-sandbox` 不是 setuid root 时会拒绝启动。
用 `ANNO_DEVKIT_NO_SANDBOX=1 ./scripts/start-dev.sh`（脚本会追加 `--no-sandbox`）；普通桌面环境不需要这样做。

---

## 7. 自检（有图形环境时）

```bash
./scripts/verify-devkit.sh
```

脚本会启动真实程序、等待日志里出现 `devkit-state(active:true)`、示例插件的 `plugin.init` 与 DOM 挂载日志，
然后正常退出程序。用于确认「套件解压后即可用」。

---

## 8. 边界与安全

- 你的插件**不会**被自动打包进主程序；它只存在于 `workspace/plugins/`，由本套件的运行时加载，如果你希望自己的功能进入未来的公告栏程序内，请考虑 **提交功能**
- 插件 API 隔离与主程序内置插件完全一致，套件没有放宽任何限制。

## 9. 插件代码提交规范

如需申请新增插件功能，提交的源代码必须满足以下要求：

- **代码可读**：源代码应保持清晰、易于阅读和维护，不得使用刻意混淆的代码。
- **注释易懂**：注释应准确、简洁，使用容易理解的语言说明必要的实现逻辑，不得堆砌无意义的专业术语或冗长的 AI 生成式注释。
- **无恶意代码**：不得包含恶意代码、隐藏行为或未经授权的数据收集与操作。
- **禁止代码混淆**：不得通过压缩、加密、编码或其他手段刻意隐藏实际执行逻辑。
- **禁止外部程序执行**：不得具备通过插件启动、调用或执行外部程序、脚本及命令的能力。