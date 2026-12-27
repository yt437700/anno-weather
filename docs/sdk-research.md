# SDK 源码研究结论（第一版 Base 依据）

> 研究范围（只读）：
> - 原程序及 SDK 实际实现：`/data/projects/annoapp-electron/anno-elec/`
> - SDK 开发包（完整套件）：`/data/projects/anno-plugin-devkit/`（1.5.10034，SDK 1.1.0）
> - 工作区内的 DevKit 开发包：`/data/projects/anno-weather/`
>   （`README (1).md`、`agents.md`、`scripts/`、`data/`、`workspace/`）
> - 修改后的 HTML：`/data/projects/dsh-workpace-d74cce6b-fdd4-11f1-8b42-0cc47a13a9f2-dir/weather-ui/`
> - class-rain：`/data/projects/dsh-workpace-162fbcd6-f118-11f1-b48d-0cc47a13a9f2-dir/backup-audit-…/03-插件源码库/class-rain/`
>
> 以上目录均只读参考，本次未修改。逐 API 的源码位置见 `docs/sdk-api-evidence.md`。

## 1. 参考材料可用性（开工前检查结果）

| 材料 | 状态 |
|---|---|
| 修改后的 HTML + CSS + assets | 可访问，完整（749 宽画布；`assets/` 含 Noto Sans SC 四个字重与 bootstrap-icons woff2） |
| SDK 源码（anno-elec `src/plugin-system/**`） | 可访问，含 `anno.createModal` 实现（工作区未提交改动的一部分） |
| SDK `dist/main.js`（同一工作区构建产物，1.5.10041，2026-12-22） | 可访问；已包含 Modal（`modal-already-exists` 等字符串存在） |
| `/data/projects/anno-plugin-devkit`（完整 DevKit 套件） | 可访问；**SDK 1.1.0 无 `anno.createModal`**，其 runtime（1.5.10034）也无 Modal |
| 工作区内的 DevKit 开发包 | **不完整**：只有 `README (1).md`（未渲染模板）、`agents.md`、`scripts/`、`data/README.md`、`workspace/README.md`、`workspace/plugins/README.md`；**缺 `runtime/`、`sdk/`、`docs/`、`tools/`、`VERSION.json`** |
| class-rain | 可访问（编译版 `main.js` + `lib/*.js` + `交接说明.md`） |

影响与处理（如实记录，不猜测）：

- 工作区 DevKit 的 `scripts/start-dev.sh` 会因缺 `runtime/anno/anno-elec` 直接退出；`scripts/build-plugin.sh`
  依赖的 `tools/typescript` 也不存在 → DevKit 脚本在当前工作区**无法直接运行**。
- 因此：插件工程用自身 `package.json`（typescript devDependency）构建；真实运行验证用
  **SDK 当前源码构建出的 dev 运行时**（`/data/projects/annoapp-electron/anno-elec/dist/main.js`）
  启动，并按 DevKit 的目录约定（`data/`、`workspace/plugins/`）与 `devkit-config.json` 的三道闸门
  接入。详见 `docs/verification.md`。
- 若要使用现有完整 DevKit（1.5.10034）运行本插件，需先把套件运行时升级到含 `anno.createModal`
  的版本（当前 SDK 源码构建即可）。插件代码无需改动。

## 2. 插件入口与生命周期（结论）

- 外部插件 = `<外部插件目录>/<插件ID>/main.js`（CommonJS，`require()` 加载）；`id` 必须匹配
  `^[a-z0-9][a-z0-9._-]{0,63}$`（`external.ts:140`、`contracts.ts:155/158`、`loader.ts:122`）。
- 入口对象：`{ id, name, version, initialize(anno), destroy?() }`；`initialize` 超时 10s，
  失败/超时只影响本插件并触发 `api.dispose()`；`destroy` 同样 10s 超时（`loader.ts:27/28/242/403`）。
- `api.dispose()` 清理：Modal → 事件订阅 → DOM 句柄/订阅 → 存储 flush（`api/index.ts:43`）。
  **不清理插件自己的 setTimeout / setInterval**，插件必须在 `destroy()` 里自己清。
- 同一模块实例被重复 `initialize` 时，宿主不会先调 `destroy`；插件要自己保证可重入。

## 3. 日志 / 存储 / 事件

- `anno.logger.*` → 主进程 `plugin.log`（`api/logger.ts:8`、`host.ts:316`）；参数序列化截断；`debug` 默认不落盘。
- `anno.storage` → 按插件 ID 隔离的 JSON 文件（`api/storage.ts:27/95/100`），全异步。
- `anno.events.on` → 白名单 9 个（`events-bus.ts:18`），返回同步取消函数；回调异常被宿主吞并记 warn。

## 4. 公告页 DOM / 两层就绪

- 句柄模型（`dom/api.ts`、`dom/agent.ts`）：18 个白名单 op；没有 `executeJavaScript`/`eval`。
- **`readyState.mountAllowed` 是唯一许可**（`dom/host.ts:509-537`）：两层 = DOM 技术层
  （`webview:page-ready`）+ 业务页面层（`announcement-shell-ready`），到达顺序不固定；事件只是通知，
  每次要重新读 `readyState`；`webview:reloaded` = 导航开始，旧句柄/订阅立即失效（`dom/host.ts:559`）。
- **已知缺陷**：`AnnoElement.querySelector/querySelectorAll` 恒返回 `null`/`[]`（`dom/api.ts` 实现
  参数错位；SDK 文档 10.7 亦记录）。本插件一律用 `dom.querySelector` / `container.querySelector(All)`。
- 事件白名单 5 个（`contracts.ts:565`），单插件上限 64（`:580`）。
- **没有浮窗/窗口 API**：主页面常驻 UI 只能通过 `webview.dom` 挂 DOM（class-rain 与内置 weather 的路径）。

## 5. Modal（`anno.createModal`）

- `api/index.ts:34` → `modal/host.ts:179`（`createPluginModalHost`）：每插件最多 1 个未销毁 Modal
  （`modal/host.ts:479-490`），重复创建同步抛 `AnnoModalError(modal-already-exists)`。
- 外壳由渲染进程代理创建（`dom/agent.ts:336` `createModalShell`）：overlay → panel → header
  （title + 关闭按钮）→ `content[data-anno-modal-content]`（插件受控容器，16px padding、`overflow:auto`）。
- 容器方法：`html / clear / text / getHTML / createElement / appendChild / querySelector / querySelectorAll`
  （`modal/host.ts:311-390`）；`querySelector*` 是真正的容器范围查询。
- **`container.html()` 会按白名单清洗**（`contracts.ts:503`、`dom/agent.ts:255/545/629/725`）：
  整棵移除 `script/style/iframe/link/meta/svg/...`，属性也只留白名单 → 会破坏负责人 UI 的 SVG 与样式表。
- 生命周期：`show/hide/toggle/isVisible/setTitle/setSize/destroy/destroyed`；用户关闭（关闭按钮/遮罩/
  Escape）→ 宿主先隐藏 → 校验 sender/session/modalId → 回调 `options.onClose`。
- 页面 reload：旧外壳随文档销毁；宿主复位可见状态、保留 title/size；**容器内容不保留**，插件需重建。
- 卸载：`disposePlugin` 先同步发 `modalDestroy`，再清 DOM（`modal/host.ts:518`、`api/index.ts:43`）。

## 6. 定时任务与网络

- SDK 没有定时器 / 网络 API。插件运行在主进程，使用标准定时器与 Node 内置 `node:https`
  （宿主既有 class-rain / 内置 weather 也是这么做的）。不使用 `electron`、不读写本地文件、
  不绕过 SDK 的 DOM/存储/日志边界。

## 7. 与文档 / 类型的差异

完整清单见 `docs/sdk-api-evidence.md` §5。最重要的三条：

1. DevKit 包（SDK 1.1.0）的类型/文档/运行时没有 `anno.createModal`；SDK 当前源码有，且已构建进
   `dist/main.js`（1.5.10041）→ **以源码为准**使用 Modal。
2. `AnnoElement.querySelector` 类型注释与实现不符（恒空）→ 不用它。
3. `app:ready` 永远收不到 → 不依赖。

## 8. 实际使用的 SDK API 清单（摘要）

`anno.logger`、`anno.storage`、`anno.events.on`、`anno.mainwindow.webview.readyState`、
`anno.mainwindow.webview.dom`（`getRoot` / `createElement` / `querySelector`）、
`AnnoElement`（`setAttribute` / `setInnerHTML` / `setTextContent` / `appendChild` / `remove` /
`addEventListener`）、`anno.createModal`、`AnnoModal`（`show` / `destroy` / `destroyed` / `container`）、
`AnnoModalContainer`（`clear` / `createElement` / `appendChild` / `querySelector` / `querySelectorAll`）。

## 9. 参考的 SDK 示例 / 开发指南（实际查阅）

| 材料 | 位置 | 查到的内容（本插件怎么用） |
|---|---|---|
| SDK 类型（唯一权威） | `anno-elec/packages/anno-plugin-sdk/index.d.ts`（= 本仓库 `workspace/anno-weather/sdk/index.d.ts` 镜像） | 入口对象 / `AnnoAPI` / `AnnoElement` / `AnnoModal` / `AnnoModalContainer` 的签名与约束 |
| SDK API 参考（含 Modal 章节） | `anno-elec/docs/plugin-sdk/SDK-API-参考.md`（§10 DOM / §10.7 已知缺陷 / §11 `anno.createModal`） | 两层就绪、句柄生命周期、`container.html()` 清洗策略、Modal 生命周期与错误形态 |
| 插件开发指南 | `anno-elec/docs/plugin-sdk/插件开发指南.md`、`/data/projects/anno-plugin-devkit/docs/插件开发指南.md` | 入口规范、`import type`、生命周期/超时、常见陷阱 |
| 构建与发布 | `anno-elec/docs/plugin-sdk/构建与发布.md`、`/data/projects/anno-plugin-devkit/docs/构建与发布.md` | 外部插件目录与渠道门禁、单插件 ID 唯一性、部署方式 |
| 示例：`hello-anno` | `anno-elec/packages/anno-plugin-sdk/examples/hello-anno/main.ts` | 默认导出结构、两层就绪挂载模式、`webview:reloaded` 清理、回读验证（本插件 `main.ts` 的挂载/清理流程参照此例） |
| 示例：`interactive-button` | `.../examples/interactive-button/main.ts` | `AnnoElement.addEventListener("click")` 的用法与取消函数、事件摘要 payload、5 个白名单事件（本插件浮窗 click 订阅参照） |
| 示例：`weather-plugin`（旧版内置） | `.../examples/weather-plugin/main.ts`、`anno-elec/src/plugins/weather/main.ts` | Open-Meteo 请求参数、WMO 天气码文案、缓存键与 `anno.storage` 用法（数据侧沿用其口径；UI 不用它的自绘面板） |
| 基础模板 | `anno-elec/packages/anno-plugin-sdk/templates/basic/{main.ts,tsconfig.json,package.json}` | `tsconfig`（`module: commonjs`、`types: []`）、插件工程结构 |
| DevKit 说明与规范 | 工作区根 `README (1).md`、`agents.md`、`workspace/README.md`；`/data/projects/anno-plugin-devkit/README.md` | DevKit 目录约定、插件放 `workspace/plugins/<id>/main.js`、只读范围与禁令、启动脚本行为 |
| SDK 源码（最终依据） | `anno-elec/src/plugin-system/**`（加载器 / 宿主 / API / DOM / Modal / 事件总线 / 契约） | `docs/sdk-api-evidence.md` 的逐条源码位置 |

> 示例插件没有演示 `anno.createModal`（Modal 是 SDK 源码新增能力）；Modal 的用法以
> `anno-elec/docs/plugin-sdk/SDK-API-参考.md` §11、`index.d.ts` 与 `modal/host.ts` / `dom/agent.ts` 实现为准。
