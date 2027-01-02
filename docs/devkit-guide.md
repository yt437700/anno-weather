# DevKit 改动指南

> 本文件原为套件根目录的 `agents.md`。因它与项目开发约定 `AGENTS.md` 只差大小写，Windows 上 clone 时两者会互相覆盖（新克隆只会得到旧的 `agents.md`）。2027-01-02 起迁移到这里，仓库里只保留 `AGENTS.md`。


本指南说明哪些目录用于插件开发，哪些属于 DevKit 自带内容，以及遇到 SDK 或宿主能力缺口时应如何处理。API 以 `docs/SDK-API-参考.md` 和 `sdk/index.d.ts` 为准。

---

## 修改范围

插件源码放在 `workspace/`，运行数据放在 `data/`。其余目录是套件组成部分，不用于存放插件改动。

---

## 1. 套件目录速查（先确认自己站在哪里）

| 路径 | 作用 | 能否修改 |
|---|---|---|
| `README.md` | 套件说明、五分钟上手、FAQ | 只读（由构建渲染） |
| `VERSION.json` | 套件 / 主程序 / SDK / 平台 / 目录布局的**唯一机器可读版本来源** | 只读 |
| `runtime/anno/` | 真实主程序运行包（Electron 打包产物，可直接运行） | 只读（升级时整体替换） |
| `runtime/anno/resources/app.asar` | 主程序载荷（混淆后的构建产物） | **绝对只读，禁止任何形式修改** |
| `runtime/anno/resources/devkit-config.json` | 套件目录配置（指向 `data/` 与 `workspace/plugins/`） | 由启动脚本每次重写，勿手改 |
| `devkit-config.json`（套件根） | 同一份目录配置的备份副本，位于"安装目录"之外 | 由启动脚本重写，勿手改 |
| `sdk/` | 插件 SDK：`index.d.ts`（类型唯一权威）、`package.json`、`tsconfig.json`、`templates/basic/`、`examples/hello-anno/` | 只读参考 |
| `docs/` | 开发者文档统一入口：README、插件开发指南、SDK-API-参考、构建与发布 | 只读参考 |
| `workspace/plugins/` | **你的插件放这里**：`<插件ID>/main.js` | 可写（你的地盘） |
| `workspace/<工程目录>/` | 插件 TypeScript 源码工程（自建） | 可写 |
| `data/` | 程序专属数据目录：`app-config.json`、`logs/app.log`、`plugin-data/<插件ID>.json` | 可写、可整体删除重置 |
| `tools/typescript/` | 随套件附带的 TypeScript 编译器（离线编译插件，无需 npm install） | 只读 |
| `scripts/` | `start-dev.sh\|bat`、`build-plugin.sh\|bat`、`verify-devkit.sh`、`write-runtime-config.sh\|bat` | 只读 |

一句话：**你能改的是 `workspace/` 与 `data/`；`runtime/`、`sdk/`、`tools/`、`scripts/` 是交付物。**

---

## 程序文件

**不要修改或重新打包主程序 `app.asar`。**
包括 `runtime/anno/resources/app.asar`，以及任何安装目录下的 `resources/app.asar`。
它是 electron-builder 的构建产物（源码 → tsc → 混淆 → 打包），**不是源码**，
改它等于改一份随时会被覆盖、也无法复现的二进制。

不要通过修改程序载荷中的配置或代码改变运行行为。
具体包括：改 asar 里的 `plugin-config.json`、`build-info.json`、`dist/**` 业务 JS，
用来改运行配置、开启外部插件、抬高 SDK 权限、或绕过渠道门禁。

渠道由构建目标确定，运行时不能切换。
`externalPlugins` 当且仅当 `channel === "dev"` 时为 `true`；运行期还会做交叉校验，
写进 asar 的矛盾值（例如 `channel: "beta"` + `externalPlugins: true`）会被归一化为 `false`（失败关闭）。
因此"手改配置打开外部插件"既无效，又会掩盖真实的渠道问题。

程序目录中的文件是构建产物，不是插件源码。
改了 `runtime/` 里的任何内容都请当作"没有改"：程序自动更新、套件升级或重装都会整体替换它。
真实改动必须落在 `workspace/`（插件）或主程序源码 + 正式构建链（程序/SDK）。

遇到行为异常时，先检查 DevKit 渠道、插件目录和 `data/logs/app.log`。不要在程序载荷内打补丁。

---

## 插件开发

### 3.1 插件功能：只用正式插件 SDK

1. 复制起点：`cp -r sdk/templates/basic workspace/<工程目录>`（或拷 `sdk/examples/hello-anno`）；
2. 改 `main.ts` 里的 `id` / `name` / `version`，**目录名必须与插件 `id` 一致**（`^[a-z0-9][a-z0-9._-]{0,63}$`）；
3. 编译：`./scripts/build-plugin.sh workspace/<工程目录>`（Windows：`scripts\build-plugin.bat`），
   使用套件自带 `tools/typescript/`，不需要联网、不需要 npm；
4. 部署：把产物 `dist/main.js` 放到 `workspace/plugins/<插件ID>/main.js`；
5. **重启程序**生效（v1 没有 HMR）。

约束：源码只允许 `import type { ... } from "@anno/plugin-sdk"`（SDK 只有类型，没有运行时包）；
产物必须 CommonJS；不得 `require("electron")`，不得访问 `BrowserWindow` / `ipcMain` / `webContents`；
需要的能力只能来自 `initialize(anno)` 注入的 `anno` 对象。

### 3.2 插件配置：只用受支持的配置接口

- **程序配置的唯一受支持接口是 `anno.config`**：合法键仅 `schoolCode`、`zone`（`"1"`~`"6"`）、
  `fontSize`（1 ~ 12.5）；`cachedAnnouncement` 只读；写入即校验，未知键或类型错误会抛 `AnnoConfigError`。
- 它的持久化文件是 `data/app-config.json`，**由主程序写入**。要手工编辑，请在程序退出后做，
  并且不要塞入 SDK 未声明的键（运行期不会帮你打开任何开关）。
- 插件自己的状态请用 `anno.storage`（落盘到 `data/plugin-data/<插件ID>.json`），不要自己读写文件。
- 套件的目录配置（`externalPluginsDir` / `dataDir`）写在 `runtime/anno/resources/devkit-config.json`
  与套件根 `devkit-config.json`，由 `scripts/start-dev.sh|bat`（内部 `write-runtime-config.*`）每次启动重写。
  **不要手改这两份 JSON**；需要改布局就改启动脚本或重新装配套件。

### 3.3 主程序 / SDK 的修改：改源码 + 走正式构建链

DevKit 不包含主程序源码，也不能在套件内修改 SDK 或宿主行为。需要新增 SDK 能力或调整运行规则时，应通过维护者提供的源码和构建流程处理；不要尝试在插件中绕过现有 API。

---

## 套件文件

`runtime/`、`sdk/`、`tools/` 和 `scripts/` 是套件内容。不要修改这些目录来实现插件功能。`workspace/plugins/hello-anno/` 是可删除的示例插件，不属于你编写的插件。

---

## 自动化修改

1. **改前先读本文件。** 文件名 `agents.md` 就是约定：本套件内的任何自动化改动都先读它。
2. **先判定改动归属**：插件 / SDK / 主程序 / 构建工具。判不了就先读源码、再动手。
3. **配置归属不明时先查源码，禁止直接动 asar。** 尤其是"某开关应该在哪生效"这类问题：
   查构建期身份与运行期读取点，不要假设 asar 里改一下就能生效。
4. **不得为消除测试失败而擅自放宽安全限制**：渠道门禁、SDK 白名单、DOM 两层就绪门禁、
   preload 完整性校验、发行 blocklist，都不允许为了让任务"通过"而放松。
5. **保持离线可用**：任务不得依赖联网下载（套件本身自带 TypeScript 与全部文档）。
6. **不要编造 API、命令或目录。** 只使用本文件、`docs/`、`sdk/index.d.ts` 与实际存在的文件；
   命令以 `README.md` 与 `scripts/` 里真实存在的脚本为准。
7. **报告改动时说清"改的是哪一层"**，并说明是否需要重新构建或重启程序才能生效。
8. **SDK 能力边界只能由类型声明与运行行为判定**：不得以示例插件未使用某接口推断 SDK 缺少该能力；
   判定前先核对 `sdk/index.d.ts`、`docs/SDK-API-参考.md`，必要时用 `scripts/start-dev.sh` 实测。
   未经核实的「SDK 缺少某接口」结论不得写入报告或交付物；文档过期时记录并修正（版本看 `VERSION.json`）。

---

## 6. 常见错误 → 正确做法

| 现象 | 错误做法（禁止） | 正确做法 |
|---|---|---|
| 插件没被加载 | 改 asar 里的 `plugin-config.json`，或往 asar 里塞插件 | 检查 `workspace/plugins/<插件ID>/main.js` 是否存在、目录名是否等于 `id`、产物是否 CommonJS；看 `data/logs/app.log` 的 `plugin.load-failed` / `plugin.init-failed` |
| "正式版也想加载我的插件" | 想办法打开外部插件 | Beta/Stable 的 `externalPlugins` 恒为 `false`，运行期无法打开；用 Dev 渠道 / 本套件开发，或在源码里按内置插件方式转内置后重新构建 |
| 外部插件目录没生效 | 手改 `devkit-config.json` | 用 `scripts/start-dev.sh` / `scripts/start-dev.bat` 启动（脚本每次启动前重写目录配置） |
| 配置改了不生效 | 直接编辑 `data/app-config.json` 塞未知键 | 通过 `anno.config` 写受支持的键；插件自定义状态用 `anno.storage` |
| 测试红了 | 改 asar / 改断言 / 改 blocklist | 修源码或修测试夹具；先定位是行为错还是断言错 |
| 插件想要新能力 | 在插件里 `require("electron")` 或直接读写文件 | 先查 `sdk/index.d.ts` 是否已有能力；确实缺能力走 SDK 变更（源码 + 正式构建链） |
| DOM 操作被拒绝 | 当成 bug 去绕过门禁 | 等**两层就绪**：`webview:page-ready` + `announcement-shell-ready`，且 `anno.mainwindow.webview.readyState.mountAllowed === true` 再操作 |
| 文档里的版本号对不上 | 在文档里写死版本号 | 读 `VERSION.json`；文档不写死版本 |
| 更新后插件目录变了 | 以为是 bug，改 asar 修复 | 目录配置在 asar 之外，由启动脚本重写；先确认是否绕过脚本直接跑了 exe |

---

## 处理方式

1. 插件功能写入 `workspace/`，按 SDK 文档编译和部署。
2. 需要 SDK 未提供的能力时，先核对类型定义和 API 参考，再联系维护者确认支持方式。
3. 不要手动修改渠道配置或运行时载荷；启动脚本会生成套件目录配置。

---

## 参考资料

| 想知道 | 看哪里 |
|---|---|
| 套件与 SDK 版本 | `VERSION.json` |
| API 签名 | `sdk/index.d.ts`、`docs/SDK-API-参考.md` |
| 插件结构与生命周期 | `docs/插件开发指南.md` |
| 加载目录、渠道与排查 | `docs/构建与发布.md`、`workspace/README.md` |
| 套件启动与日志 | `README.md`、`data/README.md` |

---

插件状态保存在 `data/`。清理该目录会删除程序配置、日志和插件存储；修改插件前请备份需要保留的数据。

本文件随 DevKit 一起分发。维护文档时请修改套件源文件并重新构建套件。
