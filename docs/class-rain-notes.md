# class-rain 主页面浮窗实现参考结论

> 参考对象（只读，未修改）：
> - `/data/projects/dsh-workpace-162fbcd6-f118-11f1-b48d-0cc47a13a9f2-dir/backup-audit-2026年 12月 06日 星期日 15:00:07 CST/03-插件源码库/class-rain/`
>   （`main.js` + `lib/ui.js` —— 编译版交付；`交接说明.md` 说明结构）
> - `/data/projects/annoapp-electron/anno-elec/src/plugins/class-rain/main.ts` 与 `lib/ui.ts`（同源 TS 版）
>
> 目的：确认「当前 SDK 下主页面浮窗怎么挂、点击怎么绑、生命周期怎么清」。
> 只取实现所需的最小思路，**不照搬**其复杂逻辑。

## 1. 它怎么做

| 环节 | class-rain 的做法 |
|---|---|
| 挂载时机 | 订阅 `webview:page-ready` / `announcement-shell-ready` / `announcement:updated` / `app:ready`，每次事件调 `mount()`；`mount()` 先看 `readyState.mountAllowed`；另用 `pageGeneration`/`sessionId` 记账判断是否已挂 |
| 挂载方式 | `dom.getRoot()` → `dom.createElement("style")` + `setTextContent(css)` → `root.appendChild(style)`；`dom.createElement("div")` + `setInnerHTML(ui)` → `root.appendChild(bar)`（注入的 CSS 用 `position:fixed` 固定在页面角落） |
| 点击绑定 | `await bar.addEventListener("click", handler)`，保存返回的取消函数；面板内按钮用 `dom.querySelector("#id")` 查元素后再 `addEventListener`（**不用元素级 querySelector**，SDK v1 有缺陷） |
| 打开其它 UI | 在主文档里再造遮罩 + 面板 DOM（自己实现 Modal），带 `z-index`、点击遮罩关闭、10 分钟自动关闭等 |
| reload 处理 | `webview:reloaded` → 停定时器、退订、删元素、清引用，然后等新的就绪事件重挂 |
| 卸载清理 | `destroy()` → 停轮询/自动关闭定时器、取消主程序事件订阅、关闭面板、`unmount()`（先 `unsubscribe()` 再 `element.remove()`）；重复 `initialize` 时先 `teardownHost()` |
| 防重复 | `mounting`/`openingPanel` 之类的单飞标志、挂载 token（自增 id）、重挂前先 `unmount()` |

## 2. 本插件实际借鉴了哪些（必要的）

1. **主页面常驻 UI 只能走公告页 DOM**：用 `mainwindow.webview.dom` 创建 `<style>` + 一个 `position:fixed`
   的元素并 `appendChild` 到 `document.documentElement`。这是当前 SDK 唯一可行的浮窗路径。
2. **挂载门禁**：挂载前读 `readyState.mountAllowed`；同时监听 `webview:page-ready` 与
   `announcement-shell-ready`（顺序不固定）；`webview:reloaded` 只做清理、等下一轮就绪再挂。
3. **事件绑定与清理顺序**：`addEventListener` 返回的取消函数要保存；清理时**先退订、再删元素**；
   不重复绑定（挂载成功后不再调用挂载流程）。
4. **按页面身份记账**：用 `readyState.sessionId` 判断「内容属于哪一版文档」，reload 后旧引用直接丢弃
   （旧文档节点无法/无需再 `remove`）。
5. **重复 initialize 要先清理**：宿主可能用同一模块实例再次 `initialize`，入口开头先 teardown 掉上一轮。
6. **回读验证**：挂载后用 `dom.querySelector("#<id>")` 回查一次，避免「RPC 成功但页面没挂上」。
7. **定位避让**：class-rain 的浮窗在右上角（`right:14px; top:30px; z-index:9000`），内置插件会与本插件
   同时加载，所以本插件的浮窗放在**左上角**（`top:12px; left:12px`），避免互相遮挡。

## 3. 刻意没有照搬的部分

- class-rain 的面板/遮罩/数据说明三层自建浮层、自动关闭倒计时、幽灵点击冷却守卫、
  双日切换、面板重绘锁、预警去重缓存等，都是它自身业务的复杂度，与「天气浮窗 + 详情」无关。
- 它的「自己拼一个 Modal」：本 SDK 已经提供 `anno.createModal()`（宿主外壳 + 受控容器），
  天气详情直接用宿主 Modal，不再自建遮罩/卡片/关闭逻辑。
- 它的「盲重试 + 兜底重挂定时器」等历史兼容逻辑：本插件只订阅两个就绪事件 + 挂载失败时最多 3 次
  短重试（1.5s/3s/6s），没有几十次退避。
- 它的配置系统、算法、文案模块（`lib/core.ts` 等）与天气需求无关，没有引入。

## 4. 结果对比

| 能力 | class-rain | 本插件（anno-weather） |
|---|---|---|
| 浮窗 DOM | 自建 div + 注入 CSS | 同路径，但仅 1 个轻量固定条（图标 + 温度 + 天气现象，约 100–130×34） |
| 详情 UI | 自建遮罩/面板 | 宿主 Modal（`anno.createModal`）+ 负责人 HTML/CSS |
| 事件 | 多个按钮点击 + 遮罩 | 只有浮窗一个 `click` 订阅 |
| 定时器 | 轮询 + 自动关闭 + 重试 | 10 分钟自动刷新 + 失败退避（仅数据层） |
