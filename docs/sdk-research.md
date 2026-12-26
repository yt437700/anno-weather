# SDK 源代码研究结论（第一版 Base 依据）

> 研究对象：`/data/projects/annoapp-electron/anno-elec`（SDK 版本 1.1.0 + 当前分支新增的
> `anno.createModal`，工作区源码，只读）。
> 研究方式：直接阅读 `src/plugin-system/**` 实现、`packages/anno-plugin-sdk/index.d.ts` 与
> `docs/plugin-sdk/*`，以**实际源码行为**为准，不凭类型注释或示例推断。
> 本文件只记录「本插件实现所依赖」的结论与边界；SDK 仓库未做任何修改。

## 1. 插件入口与加载

| 结论 | 源码依据 |
|---|---|
| 外部插件按 `<外部插件目录>/<插件ID>/main.js` 扫描；加载器用 Node `require()` 加载 **CommonJS** 产物 | `src/plugin-system/external.ts`（`scanExternalPlugins`）、`loader.ts`（`loadExternalModule`） |
| 入口必须是默认导出对象：`{ id, name, version, initialize(anno) }`，`destroy` 可选；`id` 匹配 `^[a-z0-9][a-z0-9._-]{0,63}$` | `loader.ts` 的 `extractEntry` / 入口校验；`contracts.ts` 的 `ANNO_PLUGIN_ID_PATTERN` |
| `initialize` 有 **10 秒**超时；抛错/超时 → 调用 `api.dispose()` 并记为 `failed`，不影响主程序与其它插件 | `loader.ts`（`INITIALIZE_TIMEOUT_MS = 10_000`、`api.dispose()`） |
| `destroy` 也有 10 秒超时；失败只记日志；随后 `api.dispose()` 统一清理事件订阅 / DOM 句柄 / Modal / 存储 flush | `loader.ts`（`unload`）、`src/plugin-system/api/index.ts`（`dispose`） |
| 加载器不读取插件自己的 `package.json`；插件依赖的同目录 JS 模块要一起部署（`main.js` 的相对 require 必须能解析） | `external.ts` / `loader.ts` |
| 插件只能 `import type`；运行期不能 `require("@anno/plugin-sdk")`（SDK 只有类型，没有运行时代码） | `packages/anno-plugin-sdk/index.d.ts` 头部说明；`loader.ts` 直接 `require(main.js)` |

## 2. 生命周期与清理

- `initialize(anno)` 由加载器裸调用（`this === undefined`）；状态放模块级变量。同一模块实例被
  重复 `initialize` 时，**旧一轮的订阅/定时器不会自动清理**（`dispose` 只在卸载时调一次），
  插件自己要保证可重入（本插件在 `initialize` 开头先 `teardown()`）。
- 清理是「主程序兜底 + 插件自觉」两层：`api.dispose()` 会清理 `anno.events` 订阅、DOM 句柄与
  DOM 事件订阅、Modal、存储 flush。**定时器（setTimeout/setInterval）不会被宿主清理** ——
  必须在 `destroy()` 里自己 clear。
- `api.dispose()` 中 Modal 的清理发生在 DOM 宿主清理之前（先发 `modalDestroy`），保证外壳能
  及时移除（`src/plugin-system/api/index.ts`）。

## 3. 日志（`anno.logger`）

- 实现：`src/plugin-system/api/logger.ts` → `host.log(pluginId, level, args)`；写
  `<userData>/logs/app.log` 的 `plugin.log` 事件，自动带 `pluginId`。
- 参数会被序列化并截断（Error 取 stack）；`debug` 受主程序日志级别过滤（打包默认 info 不落盘）。
- 结论：插件统一用 `anno.logger`，不要用 `console`。

## 4. 存储（`anno.storage`）

- 实现：`src/plugin-system/api/storage.ts`；按插件 ID 隔离（`<userData>/plugin-data/<pluginId>.json`），
  值为 JSON 可序列化数据，全异步；`get/set/delete/clear/keys`。
- 结论：天气缓存快照（`weather.snapshot.v1`）只走 `anno.storage`，插件不直接碰文件系统。

## 5. 公告页 DOM 与 UI 挂载

- 模型：插件运行在主进程；DOM 操作经 IPC 交给公告页 preload 的 DOM Agent
  （`src/plugin-system/dom/agent.ts`）执行白名单的 18 个 op，插件拿到的是 `AnnoElement`
  **句柄**（`dom/api.ts`）。
- **两层就绪门禁**：所有 DOM 调用（含 `addEventListener`）都要求
  `anno.mainwindow.webview.readyState.mountAllowed === true`；否则在发 IPC 前 reject。
  两层 = `webview:page-ready`（DOM 技术层）+ `announcement-shell-ready`（业务页面层），
  两者到达顺序不固定，需要同时监听并在事件里重新读 `readyState`（`dom/host.ts`、`README`）。
- 页面 reload / 导航：`beginPageNavigation` 换代，全部旧句柄与 DOM 事件订阅失效；需要等下一轮
  就绪后重新获取/重新订阅（`dom/host.ts`）。
- **已知缺陷（源码实测）**：
  - `AnnoElement.querySelector/querySelectorAll` 复用文档级 op 参数错位，恒返回 `null` / `[]`
    （`dom/api.ts` 的实现）→ 必须用 `dom.querySelector` 或 Modal 的 `container.querySelector`；
  - `appendChild` 的 child 归属主进程只校验父句柄；
  - `app:ready` 在插件注册监听前就已广播，插件永远收不到（`events-bus.ts` / 宿主接线）。
- DOM 事件白名单只有 5 个：`click` / `mouseenter` / `mouseleave` / `mousedown` / `mouseup`
  （`contracts.ts` 的 `ANNO_DOM_EVENT_NAMES`）；单插件上限 64 个订阅；取消函数幂等。
- `setInnerHTML` 不走清洗（直接 `innerHTML=`）；`createElement` 只拒绝 `script` 与非法标签名。

**结论：SDK 没有「主页面浮窗 / 独立窗口」API** —— 要在主页面常驻显示，只能通过
`mainwindow.webview.dom` 往公告页挂 DOM（class-rain 与内置 weather 都是这么做的）。

## 6. Modal（`anno.createModal`）

- 实现：`src/plugin-system/modal/host.ts`（主进程记录/校验/串行队列）+
  `dom/agent.ts` 的模态执行器（渲染进程外壳 DOM）。
- 宿主渲染的外壳结构：`overlay[data-anno-modal][data-anno-plugin]`（fixed、z-index 2147483000）
  → `panel[role=dialog][data-anno-modal-panel]`（width/height 可控）→ header（title + 关闭按钮）
  + `content[data-anno-modal-content]`（**插件受控容器**，16px padding、`overflow:auto`）。
- 规则：每插件最多 1 个未销毁 Modal；重复 `createModal()` 同步抛 `AnnoModalError`
  （`modal-already-exists`）；`destroy()` 幂等；销毁后调用 reject `modal-destroyed`。
- 用户关闭（关闭按钮 / 遮罩 / Escape）→ 宿主先隐藏 → 校验 sender/session/modalId 后回调
  `options.onClose`。
- 页面 reload / 导航：旧文档里的外壳销毁，宿主复位 `visible=false`、保留 title/width/height；
  下次 `show()` 或容器操作在新会话重建外壳，**容器内容不会保留**，插件需重新填充。
- 插件卸载 / initialize 失败：`dispose` 先 `modal.disposePlugin()` 发 `modalDestroy` 再清 DOM。
- **`container.html()` 的清洗白名单会整棵移除 `script/style/iframe/link/meta/svg/...`**
  （`contracts.ts` 的 `ANNO_MODAL_HTML_ALLOWED_TAGS`、`agent.ts` 的 `MODAL_REMOVE_TAGS`），
  且只保留白名单属性。负责人 UI 全部图形是内联 SVG、样式需要 `<style>`，因此
  **不能**用 `container.html()` 承载该 HTML。
- 可用替代路径（同属 SDK 公开 API，且容器/句柄归属仍受宿主校验）：
  `container.createElement("style")` + `setTextContent(css)` + `container.appendChild(...)`；
  `container.createElement("div")` + `setInnerHTML(html)` + `container.appendChild(...)`；
  `container.querySelector/querySelectorAll` 是**真正的容器范围查询**（独立 op，不受上面缺陷影响）。
- 尺寸限制：`width 200–4096`、`height 120–4096`；外壳 CSS 用
  `max-width: calc(100vw - 32px)` / `max-height: calc(100vh - 32px)` 夹紧；内容区有 16px padding，
  标题栏实测约 53px（`padding:12px 16px` + 28px 按钮 + 1px 边框）。

## 7. 定时任务与网络

- SDK **没有**定时器/网络 API；插件运行在主进程，直接用 Node 的 `setTimeout/setInterval`
  与 `node:https`。这与宿主既有内置插件（class-rain / weather 示例）一致，未触碰 SDK 边界。
- 结论：天气数据用 `node:https` 调 Open-Meteo 公开接口；刷新/重试用标准定时器并自行清理。

## 8. 实际使用的 SDK API 清单

| API | 用途 | 使用处 |
|---|---|---|
| `anno.logger.info/warn` | 初始化、挂载、取数、Modal、卸载日志 | `src/main.ts`、`src/weather/service.ts`、`src/ui/modal.ts` |
| `anno.storage.get/set` | 天气快照缓存（`weather.snapshot.v1`） | `src/weather/service.ts` |
| `anno.events.on("webview:page-ready" \| "announcement-shell-ready" \| "webview:reloaded")` | 两层就绪挂载、reload 清理 | `src/main.ts` |
| `anno.mainwindow.webview.readyState` | 判断 `mountAllowed` / `sessionId` | `src/main.ts`、`src/ui/modal.ts` |
| `anno.mainwindow.webview.dom.getRoot/createElement/querySelector/appendChild` | 主页面浮窗挂载与回读验证 | `src/ui/widget.ts`、`src/main.ts` |
| `AnnoElement.setAttribute/setInnerHTML/setTextContent/remove/addEventListener` | 浮窗内容、点击订阅、清理 | `src/ui/widget.ts` |
| `anno.createModal({title,width,height,onClose})` | 天气详情 Modal | `src/ui/modal.ts` |
| `anno.modal.show/destroy` | 打开 / 销毁 | `src/ui/modal.ts` |
| `anno.modal.container.clear/createElement/appendChild/querySelector/querySelectorAll` | 注入负责人 CSS/HTML、绑定数据 | `src/ui/modal.ts` |
| `AnnoElement.setAttribute/setTextContent/setInnerHTML`（容器内句柄） | 数据绑定（温度/CSS 引用/图表 d 与 cx,cy） | `src/ui/modal.ts` |

## 9. SDK 限制 / 与本次实现的冲突（均已通过插件侧适配解决）

| 限制 / 冲突 | 影响 | 插件侧处理 |
|---|---|---|
| 没有浮窗 API | 主页面不能放常驻 UI | 用 `mainwindow.webview.dom` 在公告页挂一个小固定条（同 class-rain 路径） |
| `container.html()` 清洗会删 `svg` / `style` / `link` | 负责人 HTML 的天气图形与样式全部丢失 | 改用 `container.createElement("style" + setTextContent)` 与 `createElement("div") + setInnerHTML`（内容是本插件自带的静态资源） |
| 没有素材文件服务（插件只有 `main.js` 可被 require，`container` 也没有 `load(url)`） | 字体文件（Noto Sans SC / Bootstrap Icons）无法用相对路径引用 | 构建期把字体读成 base64 data URL 内联进 CSS |
| CSS 里含 `body` / `*` / `:root` 全局选择器 | 直接注入会污染公告页 | 构建期给所有选择器加 `.anno-weather-ui` 作用域前缀，字体族加 `AnnoWeather ` 前缀 |
| 公告页自身可能也有 `.bi::before { font-family: bootstrap-icons !important }`（Bootstrap Icons 官方写法） | 图标字形可能被宿主页字体覆盖 | 追加 `.anno-weather-ui .bi::before { font-family: "AnnoWeather Bootstrap Icons" !important }` |
| Modal 外壳 `max-width: calc(100vw - 32px)`；实测窗口视口 768×942 | 781×940 的面板被夹到 736×910，749px 固定画布横向溢出 | 用 CSS `@media` 断点 + `zoom` 按比例缩小画布（不改负责人 HTML 的尺寸） |
| `AnnoElement.querySelector` v1 缺陷 | 不能用元素级查询 | 统一用 `dom.querySelector` / `container.querySelector(All)` |
| Modal 外壳不允许插件改样式 | 内容区固定 16px padding、标题栏 53px | Modal 尺寸按 `画布 + padding + title` 计算（`MODAL_WIDTH=781`、`MODAL_HEIGHT=940`） |
| 页面 reload 后容器内容丢失 | Modal 再打开是空白 | 以 `readyState.sessionId` 为键缓存句柄；会话变化即重建内容 |
| 没有视口尺寸 API | 插件不知道窗口大小 | 只做 CSS 断点适配，不在主进程猜视口 |
