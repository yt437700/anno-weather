# SDK API 使用与源代码依据

> 行号基于本机只读参考：`/data/projects/annoapp-electron/anno-elec`（当前工作区源码，含未提交的
> Modal 改动）。SDK 仓库未被修改。
> “插件侧使用处”均在本仓库 `workspace/anno-weather/src/`。
> 结论的判定依据是 **原程序 `src` 的实际实现**；随 DevKit 分发的 `sdk/index.d.ts`（1.1.0）与
> `docs/` 未包含 Modal 章节，差异记录在文末。

## 1. 插件发现 / 加载 / 生命周期

| SDK 行为 | 源码位置 | 插件侧使用 |
|---|---|---|
| 外部插件目录扫描 `<dir>/<插件ID>/main.js`（产物必须是 CommonJS，由 `require()` 加载） | `src/plugin-system/external.ts:140`（`scanExternalPlugins`）、`contracts.ts:158`（`ANNO_PLUGIN_MAIN_FILE = "main.js"`） | 部署目录 `workspace/plugins/anno-weather/main.js`（+ 同目录 `weather/`、`ui/` 模块） |
| 入口校验：默认导出对象 + `id` / `name` / `version` / `initialize`；`id` 匹配 `^[a-z0-9][a-z0-9._-]{0,63}$` | `loader.ts:122`（`loadOne`）、`contracts.ts:155`（`ANNO_PLUGIN_ID_PATTERN`） | `src/main.ts`（`id: "anno-weather"` 等） |
| `initialize` 超时 10s；抛错/超时 → `api.dispose()` 并记 `plugin.init-failed` | `loader.ts:27`（`INITIALIZE_TIMEOUT_MS`）、`loader.ts:242` | `src/main.ts` 的 `initialize()` 不抛错，异步工作自行 catch |
| `destroy` 超时 10s → 记日志 → `api.dispose()` | `loader.ts:28`、`loader.ts:403`（`unload`）、`loader.ts:411` | `src/main.ts` 的 `destroy()` |
| 插件系统接线：先 `loadBuiltinPlugins()` 再 `loadExternalPlugins()` | `src/plugin-system/index.ts:56`、`index.ts:96-98` | —（DevKit 运行时自动完成） |
| `api.dispose()`：`modal.disposePlugin` → `events.removeOwner` → `dom.disposePlugin` → 存储 flush | `src/plugin-system/api/index.ts:43` | 插件在 `destroy()` 里先自行清理（见 §5） |

## 2. `initialize(anno)` 注入的 API

| API | 实现 / 暴露位置 | 插件侧使用 |
|---|---|---|
| `createAnnoAPI` 组装 `pluginId/logger/config/text/mainwindow/createModal/storage/events/app` | `src/plugin-system/api/index.ts:22-38` | 全部经 `anno` 使用（不直接 `require` 宿主模块） |
| `anno.logger`（写 `plugin.log`，自动带 pluginId） | `src/plugin-system/api/logger.ts:8`、`host.ts:316`（`log`） | `src/main.ts`、`src/weather/service.ts`、`src/ui/modal.ts` |
| `anno.storage`（按插件 ID 隔离的 JSON 持久化） | `src/plugin-system/api/storage.ts:27`（create）、`:95`（get）、`:100`（set） | `src/weather/service.ts`：键 `weather.snapshot.v1` |
| `anno.events.on(event, cb)`（白名单 9 个；返回同步取消函数） | `src/plugin-system/api/events.ts:8`、`events-bus.ts:18`（`EVENT_WHITELIST`）、`events-bus.ts:85-100`（on/off） | `src/main.ts`：`webview:page-ready` / `announcement-shell-ready` / `webview:reloaded` |
| `anno.mainwindow.webview.readyState`（两层就绪快照，`mountAllowed` 是 DOM 唯一许可） | `src/plugin-system/api/mainwindow.ts:8` / `:35`（getter）、`dom/host.ts:509-530`（`pageState()`） | `src/main.ts`（就绪判定）、`src/ui/modal.ts`（取 `sessionId` 判会话） |
| `anno.mainwindow.webview.dom`（DOM 句柄 API） | `src/plugin-system/api/mainwindow.ts`（`webview.dom` → `createPluginDomApi`）、`dom/api.ts:135` | `src/ui/widget.ts`（挂浮窗）、`src/main.ts`（回读验证） |
| `anno.createModal(options)` | `api/index.ts:34`（`host.modal.create`）、`modal/host.ts:479`（`create`） | `src/ui/modal.ts` |

## 3. DOM 句柄（`webview.dom` / `AnnoElement`）

| API | 源码位置 | 插件侧使用 |
|---|---|---|
| `dom.getRoot()` / `createElement(tag)`（仅拒绝 `script` 与非法 tagName）/ `querySelector` | `dom/api.ts:135-186`（`createPluginDomApi`）、`:149-161`（createElement 规则，`:25` `TAG_NAME_PATTERN`） | `src/ui/widget.ts`：`getRoot`、`createElement("style")`、`createElement("div")`、`querySelector` |
| `AnnoElement.setAttribute / setTextContent / setInnerHTML / appendChild / remove` | `dom/api.ts:43-100`（元素方法）、`dom/agent.ts` 的 op 执行 | `src/ui/widget.ts`、`src/ui/modal.ts` |
| `AnnoElement.addEventListener(event, cb)` → 取消函数（白名单 5 个、单插件上限 64、取消幂等） | `dom/api.ts:104-134`、`contracts.ts:565`（`ANNO_DOM_EVENT_NAMES`）、`contracts.ts:580`（上限）、`dom/host.ts:1069`（门禁） | `src/ui/widget.ts`：仅浮窗 `click` 一个订阅；卸载时 `unsubscribe()` |
| DOM 调用的两层就绪门禁（`mountAllowed` 不满足则发 IPC 前 reject） | `dom/host.ts:537`（`requireMountAllowed`）、`dom/host.ts:969`（`call`）、`dom/host.ts:1069`（`addEventListener`） | `src/main.ts` 只在 `readyState.mountAllowed` 为真时挂载 |
| 页面换代：旧句柄 / 旧订阅全部失效 | `dom/host.ts:559`（`beginPageNavigation`） | `src/main.ts` 的 `handleReload()` 丢弃引用；不重新使用旧句柄 |

## 4. Modal（`anno.createModal` 与受控容器）

| 行为 | 源码位置 | 插件侧使用 / 依据 |
|---|---|---|
| 每插件最多 1 个未销毁 Modal；重复创建同步抛 `AnnoModalError(modal-already-exists)` | `modal/host.ts:479-490`、`contracts.ts:121` | `src/ui/modal.ts`：只创建一个 Modal 实例并复用（`ensureModal`） |
| 参数校验：`title ≤ 200`、`width 200–4096`、`height 120–4096` | `contracts.ts:488-494`、`modal/host.ts`（`assertTitle/assertWidth/assertHeight`） | `MODAL_WIDTH = 781`、`MODAL_HEIGHT = 940`、`MODAL_TITLE = "天气 · 今日"` |
| 外壳 DOM：overlay → panel(+header: title/close) → `content[data-anno-modal-content]`（16px padding、`overflow:auto`） | `dom/agent.ts:336`（`createModalShell`）、`:378`、`:442` | 依据外壳结构计算 Modal 尺寸（内容 749×854 + 32 padding + 53 标题栏 ≈ 940） |
| `container.clear / createElement / appendChild / querySelector / querySelectorAll` | `modal/host.ts:311-390`（`createContainer`） | `src/ui/modal.ts`：清空 → 注入 `<style>` → 注入 `<div>` → 查句柄 → 写数据 |
| `container.html()` 白名单清洗：整棵移除 `script/style/iframe/link/meta/svg/...` | `contracts.ts:503`（`ANNO_MODAL_HTML_ALLOWED_TAGS`）、`dom/agent.ts:255`（`MODAL_REMOVE_TAGS`）、`:545`（`sanitizeModalChildren`）、`:629`（`sanitizeModalHtml`）、`:725`（`modalSetHTML`） | **不使用 `container.html()`**（会删掉负责人 UI 的 SVG 与样式）；改用上面 `createElement` + `setInnerHTML` 路径 |
| `modal.show / hide / destroy`；`destroy()` 幂等；销毁后调用 reject `modal-destroyed` | `modal/host.ts:394`（show）、`:445`（destroy）、`modal/host.ts`（`destroyRecord`/`assertAlive`） | `src/ui/modal.ts`：`open()` → `show()`；`destroy()` 在卸载时调用 |
| 用户关闭（关闭按钮 / 遮罩 / Escape）→ 宿主隐藏 → 校验后回调 `options.onClose` | `modal/host.ts`（`onModalEvent` / `PLUGIN_MODAL_EVENT_CHANNEL`、`contracts.ts:108`） | `src/ui/modal.ts`：`onClose` 里把本地 `openFlag` 置 false 并写日志 |
| 卸载 / initialize 失败 → `disposePlugin` 先发 `modalDestroy` 再清 DOM | `modal/host.ts:518`（`disposePlugin`）、`api/index.ts:43` | `src/main.ts` 的 `destroy()` 先 `modal.destroy()`，宿主 dispose 再兜底 |
| reload 后外壳随文档销毁；宿主复位可见状态、保留 title/size，**容器内容不保留** | `modal/host.ts`（`syncSession` / `ensureShell`） | `src/ui/modal.ts`：以 `readyState.sessionId` 为键，会话变化即重建内容 |

## 5. 与 DevKit 文档 / 类型声明的差异（以源码为准）

| # | 参考材料里的说法 | 源码实际 | 处理 |
|---|---|---|---|
| 1 | 工作区内 DevKit 的 `sdk/index.d.ts`、`docs/SDK-API-参考.md` 与 `/data/projects/anno-plugin-devkit`（1.5.10034，SDK 1.1.0）**没有** `anno.createModal` / `AnnoModal` | 当前 SDK 源码 `src/plugin-system/modal/host.ts`、`dom/agent.ts`（模态执行器）、`contracts.ts`（模态常量）、`packages/anno-plugin-sdk/index.d.ts`（`AnnoModal` 等）与 `docs/plugin-sdk/SDK-API-参考.md` §11 **已有** `anno.createModal`；SDK 仓库的 `dist/main.js`（1.5.10041，2026-12-22）已包含它 | 以源码为准使用 `anno.createModal`；验证运行时用 SDK 当前构建的 dev 运行时（见 `docs/verification.md`） |
| 2 | `sdk/index.d.ts` 注释说 `AnnoElement.querySelector` 是“后代查询” | `dom/api.ts` 复用文档级 op、参数错位，**恒返回 `null` / `[]`**（SDK 文档 10.7 已记录） | 全插件改用 `dom.querySelector` / `container.querySelector(All)` |
| 3 | `anno.config` 未知键抛 `AnnoConfigError`、未设置字符串返回 `undefined` | 未知键不抛不落盘；`fontSize/fontsize` 未设置为 `NaN`（文档 10.7） | 本插件未使用 `anno.config`（没有需要的配置项） |
| 4 | 事件表里有 `app:ready` | 广播时插件尚未注册监听，**永远收不到** | 不依赖 `app:ready`；只订阅两个就绪事件 + `webview:reloaded` |
| 5 | `text.refresh()` 类型是 `Promise<string>` | 永不 reject，失败 resolve `""` | 未使用 `anno.text`（本插件不需要公告正文） |
| 6 | `webview.url` “脱敏后的字符串” | 直接返回 `webContents.getURL()` 原值 | 未使用 |
| 7 | 工作区内 DevKit 的 `README (1).md` 是未渲染模板（含 `{{KIT_VERSION}}` 等占位符） | 属构建期模板；`/data/projects/anno-plugin-devkit/README.md` 为已渲染版本 | 记录，不依赖 |
| 8 | 工作区内 DevKit 缺 `runtime/`、`sdk/`、`docs/`、`tools/`、`VERSION.json`（`scripts/start-dev.sh` 会因缺 `runtime/anno/anno-elec` 退出） | `/data/projects/anno-plugin-devkit` 有完整套件但 SDK 1.1.0 无 Modal；SDK 仓库 `dist/` 有带 Modal 的 dev 运行时与 electron/x11 | 见 `docs/verification.md`：用 SDK 当前构建的 dev 运行时 + DevKit 同款目录配置（`data/`、`workspace/plugins/`）做真实运行验证 |

## 6. SDK 未提供、本插件如何处理的能力

| 能力 | SDK 现状（源码依据） | 插件处理 |
|---|---|---|
| 网络请求 | `AnnoAPI` 无网络成员（`api/index.ts:22-38` 只有 logger/config/text/mainwindow/createModal/storage/events/app） | 用 Node 内置 `node:https`（`src/weather/client.ts`），与宿主既有 class-rain / 内置 weather 插件一致 |
| 定时器 | SDK 不提供 | 标准 `setTimeout` / `setInterval`，在 `service.stop()` 与 `destroy()` 里清理 |
| 主页面常驻浮窗 | 无浮窗 API（`mainwindow` 只有 show/hide/isVisible + webview） | 用 `webview.dom` 在公告页挂 `position:fixed` 元素（`src/ui/widget.ts`） |
| 视口尺寸 | DOM API 只有 18 个 op（无 `getBoundingClientRect` / `innerWidth`） | 用 CSS `@media` 断点 + `zoom` 适配小窗口（构建期注入，见 `docs/architecture.md` §7） |
| 静态素材（字体）加载 | 插件只有 `main.js`；`container` 无 `load(url)` | 构建期把负责人 `ui/assets` 字体转为 base64 内联进 CSS |
