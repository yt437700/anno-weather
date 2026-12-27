/**
 * @anno/plugin-sdk —— Anno 公告栏插件 SDK 类型定义（v1.1）
 * ============================================================================
 * 第一阶段只提供**类型**，不提供运行时代码：
 *   - 插件源码只允许 `import type { AnnoAPI } from '@anno/plugin-sdk'`；
 *   - 类型导入在编译期被 tsc 完全擦除，编译产物里不会出现对 `@anno/plugin-sdk`
 *     的 require，因此打包产物不需要携带本包；
 *   - 任何运行时依赖（logger / config / DOM …）都由主程序通过 `initialize(anno)`
 *     注入，插件**不得**自行 `require('@anno/plugin-sdk')`（运行时会失败）。
 *
 * 路径别名在根 tsconfig.json 的 `compilerOptions.paths` 里登记。
 *
 * 约定：插件入口必须是 `main.ts`，默认导出 {@link AnnoPlugin} 对象，
 * 编译产物 `main.js` 由主程序的插件加载器用 Node.js `require()` 加载（CommonJS）。
 * ============================================================================
 */

// ---------------------------------------------------------------------------
// 插件入口
// ---------------------------------------------------------------------------

/**
 * 插件入口对象：`main.ts` 的默认导出。
 *
 * ```ts
 * import type { AnnoAPI } from '@anno/plugin-sdk';
 *
 * export default {
 *   id: 'weather-plugin',
 *   name: '降水预报',
 *   version: '1.0.0',
 *   async initialize(anno: AnnoAPI) { anno.logger.info('插件初始化成功'); },
 *   async destroy() { /* 清理资源 *\/ },
 * };
 * ```
 */
export interface AnnoPlugin {
  /**
   * 插件 ID：全局唯一（内置插件与外部插件共用一个命名空间）。
   * 只允许小写字母、数字、`-`、`_`、`.`，长度 1–64。
   * ID 与已有插件重复时，后加载的那个会被拒绝。
   */
  readonly id: string;
  /** 人类可读名称（日志 / 关于页展示） */
  readonly name: string;
  /** 语义化版本号（`1.2.3` 形式） */
  readonly version: string;

  /**
   * 初始化入口：**必须存在**，可以为同步或异步。
   * 抛出异常（或 rejected）只会让本插件被标记为失败，不影响其他插件与主程序。
   */
  initialize(anno: AnnoAPI): void | Promise<void>;

  /**
   * 卸载入口：**可选**。主程序在卸载插件时调用。
   * 抛错只会记日志，不会中断卸载流程（事件与 DOM 引用仍会被强制清理）。
   */
  destroy?(): void | Promise<void>;
}

// ---------------------------------------------------------------------------
// 通用类型
// ---------------------------------------------------------------------------

/** 运行平台（主程序只支持这两种） */
export type AnnoPlatform = 'win32' | 'linux';

/** 日志级别 */
export type AnnoLogLevel = 'debug' | 'info' | 'warn' | 'error';

// ---------------------------------------------------------------------------
// anno.logger
// ---------------------------------------------------------------------------

/**
 * 插件日志：统一由主程序接收，自动关联插件 ID 后写入程序日志
 * （`<userData>/logs/app.log`，JSONL）。
 *
 * - 参数允许任意值，包括 `Error` 对象（会提取 message / stack）；
 * - 主程序不会把日志再打印到 stdout（Release 构建本就禁用了 console）；
 * - 单条日志的参数会被序列化并截断，超长内容不会撑爆日志文件。
 */
export interface AnnoLogger {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

// ---------------------------------------------------------------------------
// anno.config
// ---------------------------------------------------------------------------

/**
 * 插件可访问的程序配置（**同步**读写）。
 *
 * 语义：
 * - 读取返回当前值；未设置的项返回 `undefined`；
 * - 写入同步完成「内存值 + 持久化」（`<userData>/app-config.json`）；
 * - 只读项写入抛 {@link AnnoConfigError}；
 * - 未知配置项、类型/取值不合法抛 {@link AnnoConfigError}；
 * - 插件不得绕过主程序校验规则（写入即校验）。
 *
 * ⚠ 写入会同步写盘，**不要**用于高频数据（高频数据请用 `anno.storage`）。
 */
export interface AnnoConfigAPI {
  /** 学校编码（字符串） */
  schoolCode: string | undefined;
  /** 当前选中的公告区间，如 `"1"`（字符串） */
  zone: string | undefined;
  /** 公告正文字号（rem，1 ~ 12.5） */
  fontSize: number;
  /** `fontSize` 的同义写法（历史拼写，读写同一个键） */
  fontsize: number;
  /**
   * 缓存的公告正文前 800 字符（**只读**）：由公告页写入，
   * 插件读取它与 `anno.text` 无关，仅用于兼容既有缓存语义。
   */
  readonly cachedAnnouncement: string | undefined;
}

// ---------------------------------------------------------------------------
// anno.text
// ---------------------------------------------------------------------------

/**
 * 当前公告文本（只读快照）。
 *
 * `anno.text.current` 返回**原始字符串**：
 * - 不经过前端格式化 / 链接自动识别 / 落款识别；
 * - 不是响应式对象，后续公告更新不会改变已经取到的字符串（每次读取都是当时的快照）；
 * - 数据来源是公告服务接口（与公告页取数同一来源），不是从 DOM 反向拼接；
 * - 首次访问时若主程序还没取到过公告，返回空字符串；可用 `refresh()` 主动拉一次。
 */
export interface AnnoTextAPI {
  /** 当前公告原始字符串快照（未取到时为 `""`） */
  readonly current: string;
  /** 主动向公告服务拉取一次最新公告，resolve 为原始字符串快照 */
  refresh(): Promise<string>;
}

// ---------------------------------------------------------------------------
// anno.mainwindow / webview / dom
// ---------------------------------------------------------------------------

/**
 * 可监听的 DOM 事件白名单（v1.1 新增；白名单只有这 5 个）。
 *
 * 白名单之外的任何事件名（`"input"`、`"change"`、`"keydown"`、`"dblclick"` …）
 * 在**发 IPC 之前**就会被拒绝（`addEventListener` reject），
 * 错误文案：`unsupported DOM event: <name>`。
 *
 * | 事件 | 触发时机 | 典型用途 |
 * |---|---|---|
 * | `click` | 点击（按下 + 松开在同一元素上） | 按钮 |
 * | `mouseenter` | 指针进入元素（不冒泡、进入子元素不重复触发） | 悬停高亮 |
 * | `mouseleave` | 指针离开元素 | 取消高亮 |
 * | `mousedown` | 鼠标按键按下 | 按下态样式 |
 * | `mouseup` | 鼠标按键松开 | 松开态样式 |
 */
export type AnnoDomEventName =
  | 'click'
  | 'mouseenter'
  | 'mouseleave'
  | 'mousedown'
  | 'mouseup';

/**
 * DOM 事件回调收到的**事件摘要**（不是浏览器 `Event` 对象）。
 *
 * 事件真实发生在公告页渲染进程，插件回调运行在主进程；两者之间只传这一组
 * 可结构化克隆的原始值。因此 payload **没有**以下能力（v1 不支持，也不打算支持）：
 *
 * - `preventDefault()` / `stopPropagation()`：无法阻止页面自身的行为；
 * - `currentTarget` / 真实 DOM 节点 / `path`：`target` 是句柄（{@link AnnoElement}）；
 * - `key` / `dataTransfer` / `detail` 等事件专有字段；
 * - 白名单之外的事件（见 {@link AnnoDomEventName}）。
 */
export interface AnnoDomEventPayload {
  /** 事件类型（白名单之一，与订阅时传入的一致） */
  readonly type: AnnoDomEventName;
  /**
   * 触发事件的元素句柄：与订阅时调用 `addEventListener` 的那个元素是**同一个对象**。
   * 它仍然是句柄而不是 DOM 节点，用法与其它 `AnnoElement` 一致；页面 reload 后失效。
   */
  readonly target: AnnoElement;
  /** 视口横坐标（CSS 像素）；非鼠标事件为 `null` */
  readonly clientX: number | null;
  /** 视口纵坐标（CSS 像素）；非鼠标事件为 `null` */
  readonly clientY: number | null;
  /** 鼠标按键编号（0 = 左键，1 = 中键，2 = 右键）；非鼠标事件为 `null` */
  readonly button: number | null;
  /** 主进程收到该事件时的本地时间戳（`Date.now()` 毫秒，不是 DOM 的 DOMHighResTimeStamp） */
  readonly timestamp: number;
}

/**
 * DOM 元素引用（轻量句柄，**不是**真实 DOM 对象）。
 *
 * - 所有方法都是异步的：实际操作在主窗口的渲染进程里执行，结果经 IPC 返回；
 * - 引用只对创建它的插件有效，插件之间不能互相使用对方的引用；
 * - 页面 reload、窗口重建、插件卸载之后，旧引用全部失效，调用会抛出
 *   `AnnoElement reference is no longer valid`；
 * - `id` 是引用标识（字符串），可作为 Map 的键使用。
 */
export interface AnnoElement {
  /** 引用标识（不等于 DOM 的 id 属性） */
  readonly id: string;

  /** 查询第一个匹配的后代元素（CSS 选择器），没有则 `null` */
  querySelector(selector: string): Promise<AnnoElement | null>;
  /** 查询全部匹配的后代元素 */
  querySelectorAll(selector: string): Promise<AnnoElement[]>;

  /** 追加子节点；`child` 必须是自己可访问的引用 */
  appendChild(child: AnnoElement): Promise<void>;
  /** 从文档中移除自身 */
  remove(): Promise<void>;

  /** 读取 `textContent` */
  getTextContent(): Promise<string>;
  /** 设置 `textContent`（不会解析 HTML） */
  setTextContent(value: string): Promise<void>;

  /** 读取属性，不存在返回 `null` */
  getAttribute(name: string): Promise<string | null>;
  /** 设置属性 */
  setAttribute(name: string, value: string): Promise<void>;
  /** 移除属性 */
  removeAttribute(name: string): Promise<void>;

  /** 添加 class */
  addClass(name: string): Promise<void>;
  /** 移除 class */
  removeClass(name: string): Promise<void>;
  /** 是否包含 class */
  hasClass(name: string): Promise<boolean>;

  /** 设置内联样式（等价于 `element.style.setProperty`，不会解析 !important） */
  setStyle(property: string, value: string): Promise<void>;

  /**
   * 设置一段**静态 HTML**（仅用于 v1 的简单扩展位）。
   * 内部走 `innerHTML`，不执行脚本标签；插件应优先使用
   * `createElement` + `setTextContent` 以避免注入问题。
   */
  setInnerHTML(value: string): Promise<void>;
  /** 读取 `innerHTML`（快照字符串） */
  getInnerHTML(): Promise<string>;

  /**
   * 订阅本元素上的 DOM 事件（v1.1 新增；白名单见 {@link AnnoDomEventName}）。
   *
   * ```ts
   * const button = await dom.createElement('button');
   * await button.setTextContent('刷新');
   * await root.appendChild(button);
   * const unsubscribe = await button.addEventListener('click', (event) => {
   *   anno.logger.info('按钮被点击', event.clientX, event.clientY);
   * });
   * // 取消订阅（幂等）：
   * await unsubscribe();
   * ```
   *
   * 规则：
   * - `event` 必须是 {@link AnnoDomEventName} 白名单之一，否则**在发 IPC 之前**就 reject；
   * - 同一元素可以注册多个监听（不同事件，或同一事件多次注册，互不影响）；
   * - resolve 的取消函数是**幂等**的：重复调用不会抛错；元素被移除后再取消也不会抛错；
   * - 一个插件最多同时持有 64 个订阅，超过时 reject（`too many DOM event subscriptions`）；
   * - 回调异常被主程序捕获并记 `warn` 日志（`plugin.log`），**不会**影响其他插件与主程序；
   * - 插件卸载时全部订阅自动清理；页面 reload / 窗口重建后旧订阅随 sessionId 失效，
   *   不会再触发回调——需要监听 `webview:reloaded` 事件后在新的页面上重新订阅。
   *
   * 回调**不是**在 DOM 事件发生的同一帧执行的：事件从渲染进程异步推送到主进程，
   * 因此 `event.timestamp` 是主进程收到的时刻，而不是浏览器的事件时刻。
   */
  addEventListener(
    event: AnnoDomEventName,
    callback: (event: AnnoDomEventPayload) => void,
  ): Promise<() => Promise<void>>;
}

/** 公告栏 DOM 入口（主窗口渲染进程文档） */
export interface AnnoDOMAPI {
  /** 文档根元素（`document.documentElement`） */
  getRoot(): Promise<AnnoElement>;
  /** 创建一个游离（未挂载）元素；需要 `appendChild` 才会进入文档 */
  createElement(tagName: string): Promise<AnnoElement>;
  /** `document.querySelector`（全文档范围） */
  querySelector(selector: string): Promise<AnnoElement | null>;
  /** `document.querySelectorAll`（全文档范围） */
  querySelectorAll(selector: string): Promise<AnnoElement[]>;
  /** 当前文档的 `document.body.textContent` 快照（只读诊断用） */
  getBodyText(): Promise<string>;
}

/**
 * 公告页「两层就绪」状态快照（Task 028-C 新增，`anno.mainwindow.webview.readyState`）。
 *
 * 插件操作公告页 DOM 之前，必须确认 `mountAllowed === true`。两层就绪刻意分开：
 *
 * 1. `domSessionReady`（技术就绪）：DOM Agent 已建立 session，DOM RPC 通道可用
 *    （对应事件 `webview:page-ready`）；
 * 2. `businessReady`（业务页面就绪）：主进程 render-state 探针已确认当前
 *    `pageGeneration` 的正式公告壳存在（对应事件 `announcement-shell-ready`）。
 *
 * ⚠ 两者不可互相替代，也不能假定到达顺序固定；最稳妥的写法是同时监听两个事件，
 * 每次事件都读取一次 `readyState` 并检查 `mountAllowed`。
 *
 * 页面导航开始后旧状态立即失效（`pageGeneration` 递增）；新页面必须重新完成两层
 * 就绪。`mountAllowed` 为 `false` 时调用 DOM API 会 reject，错误文案为
 * `announcement page is not ready for plugin DOM yet`。
 */
export interface AnnoWebviewReadyState {
  /** 当前页面代号：每次主框架导航（含窗口重建）递增，旧代许可立即失效 */
  readonly pageGeneration: number;
  /** 当前导航 id（如 `g1-n2`；页面不需要初始化会话时为 `null`） */
  readonly navigationId: string | null;
  /** 当前 DOM Agent sessionId（技术层；无 session 时为 `null`） */
  readonly sessionId: string | null;
  /** DOM Agent session 是否有效（技术就绪） */
  readonly domSessionReady: boolean;
  /** 当前页面是否已通过公告壳业务探测 */
  readonly businessReady: boolean;
  /** 是否允许插件挂载 / 修改公告页 DOM（两层就绪且 generation 一致） */
  readonly mountAllowed: boolean;
  /** 不允许挂载时的原因：`ok` / `no-dom-session` / `business-not-ready` / `disposed` */
  readonly reason: 'ok' | 'no-dom-session' | 'business-not-ready' | 'disposed';
  /** 业务就绪确认时间（`Date.now()`；未确认为 `null`） */
  readonly businessReadyAt: number | null;
}

/**
 * `webview:page-ready` 事件载荷。
 *
 * **只表示 DOM Agent session 建立、DOM RPC 技术通道可用**，不是插件业务挂载许可。
 * 挂载前还必须等待 `announcement-shell-ready`（或检查 `readyState.mountAllowed`）。
 */
export interface AnnoWebviewPageReadyPayload {
  /** 新建立的 DOM Agent sessionId */
  readonly sessionId: string;
  /** 该 session 所属的页面代号 */
  readonly pageGeneration: number;
  /** 该 session 所属的导航 id（可能为 `null`） */
  readonly navigationId: string | null;
}

/**
 * `announcement-shell-ready` 事件载荷（业务页面就绪许可）。
 *
 * 主进程 render-state 探针确认**当前 generation** 的正式公告壳存在
 * （`mainPageKind === ANNOUNCEMENT_PAGE`、页面非空白、`#announcementText` 存在）时广播。
 * 它与 `webview:page-ready` 的到达顺序不固定；只有两者都成立且
 * `pageGeneration` 一致时，插件才允许操作公告页 DOM。
 */
export interface AnnoAnnouncementShellReadyPayload {
  /** 业务就绪所属的页面代号（必须与当前 generation 一致才有效） */
  readonly pageGeneration: number;
  /** 导航 id（可能为 `null`） */
  readonly navigationId: string | null;
  /** 确认时的 DOM Agent sessionId（DOM session 尚未建立时为 `null`） */
  readonly sessionId: string | null;
  /** 脱敏后的公告页 URL */
  readonly url: string;
  /** 触发确认的探针原因（`dom-ready` / `did-finish-load` / `did-finish-load+1.5s` …） */
  readonly reason: string;
  /** 业务就绪确认时间（`Date.now()`） */
  readonly businessReadyAt: number;
  /** 是否为同一 generation 的重复确认（晚订阅补发等；插件应幂等处理） */
  readonly repeated: boolean;
}

/** 主窗口内嵌页面（公告页）操作 */
export interface AnnoWebviewAPI {
  /** 重新加载公告页；reload 之后所有既有 DOM 引用失效 */
  reload(): Promise<void>;
  /** 当前公告页地址（只读，脱敏后的字符串） */
  readonly url: string;
  /**
   * 公告页两层就绪状态（同步只读快照）。
   *
   * 推荐用法（事件顺序不固定）：
   * ```ts
   * function tryMount(anno: AnnoAPI) {
   *   const state = anno.mainwindow.webview.readyState;
   *   if (!state.mountAllowed) return; // 等 page-ready / announcement-shell-ready 再试
   *   // 只有 mountAllowed 为 true 时才允许操作 DOM
   *   const root = await anno.mainwindow.webview.dom.getRoot();
   * }
   * ```
   */
  readonly readyState: AnnoWebviewReadyState;
  /** DOM 操作入口 */
  readonly dom: AnnoDOMAPI;
}

/** 主窗口操作（不暴露 BrowserWindow / WebContents / IPC 原始对象） */
export interface AnnoMainWindowAPI {
  /** 显示主窗口 */
  show(): Promise<void>;
  /** 隐藏主窗口 */
  hide(): Promise<void>;
  /** 主窗口是否可见 */
  isVisible(): Promise<boolean>;
  /** 公告页操作 */
  readonly webview: AnnoWebviewAPI;
}

// ---------------------------------------------------------------------------
// anno.createModal —— 宿主管理的 Modal 与受控内容容器
// ---------------------------------------------------------------------------

/**
 * `anno.createModal()` 创建选项。
 *
 * 约束（运行期校验，不满足会同步抛 `AnnoModalError`，`code = "invalid-argument"`）：
 * - `width`：有限数字，`200 ≤ width ≤ 4096`，单位 CSS px，默认 `640`；
 * - `height`：有限数字，`120 ≤ height ≤ 4096`，单位 CSS px，默认 `480`；
 * - `title`：字符串，最多 200 个字符，默认 `""`。
 */
export interface AnnoModalOptions {
  /** 标题栏文字（宿主渲染为纯文本，不解析 HTML） */
  title?: string;
  /** 对话框宽度（CSS px，200–4096，默认 640） */
  width?: number;
  /** 对话框高度（CSS px，120–4096，默认 480） */
  height?: number;
  /**
   * 用户请求关闭时的回调（宿主模态外壳的关闭按钮、遮罩点击或 Escape）。
   *
   * 宿主在回调**之前**已经把 Modal 置为隐藏并更新可见状态；回调里可以再次调用
   * `modal.show()`。回调运行在主进程；异常会被宿主捕获并记日志，不影响其它插件。
   * 该回调不是安全边界：Modal 的显示/隐藏仍然只由 SDK API 与宿主外壳控制。
   */
  onClose?: () => void;
}

/**
 * Modal 的专属内容容器（受控 UI Container）。
 *
 * - 容器只属于创建它的插件与 Modal；其它插件拿不到这个对象，也不能用 SDK 的
 *   container 操作访问它（宿主按 `pluginId + modalId` 归属校验）。
 * - 容器内所有操作只作用于本容器的内容区；宿主 Modal 外壳（遮罩、标题栏、
 *   关闭按钮）不在容器范围内，插件通过 SDK 没有操作它的入口。
 * - 与 Modal 生命周期一致：`modal.destroy()` 或插件卸载后，所有 container 调用
 *   reject（`AnnoModalError`，`code = "modal-destroyed"`）；页面 reload 后需要重新
 *   设置内容（旧文档里的容器与内容随页面销毁）。
 *
 * ⚠ 容器不是安全沙箱：`html()` 是宿主提供 best-effort 清洗的 HTML 注入入口，
 * 但仍不应把不可信字符串直接拼进 HTML；必须使用 `text()` 或 `createElement()` +
 * `setTextContent()`。详见 `container.html()` 的说明。
 */
export interface AnnoModalContainer {
  /**
   * 用一段**静态 HTML** 替换容器内容。
   *
   * 行为与限制：
   * - `value` 必须是字符串，否则 reject（`code = "invalid-argument"`）；
   * - 宿主在渲染进程用 `<template>` 解析成 DOM 树后按白名单清洗：移除 `script`/`style`/
   *   `iframe`/`object`/`embed`/`link`/`meta`/`base`/`form`/`svg` 等元素，移除全部
   *   `on*` 事件属性，移除白名单之外的属性，并移除 `javascript:` / `vbscript:` /
   *   非图片 `data:` URL；
   * - 清洗是**best-effort 纵深防御，不是安全沙箱**：它不保证覆盖浏览器的全部解析
   *    quirks，也不约束通过 `appendChild()` / `setAttribute()` 等 DOM API 写入的内容；
   *   插件代码本身运行在主进程、没有沙箱，任何安全承诺都不能依赖客户端清洗；
   * - 不要把公告正文等不可信文本拼进 HTML；请使用 `text()` 或 `createElement()` +
   *   `setTextContent()`。
   */
  html(value: string): Promise<void>;
  /** 清空容器内容（等价于 `html("")` 的清空结果，但不清洗任何输入） */
  clear(): Promise<void>;
  /** 用纯文本替换容器内容（`textContent`，不解析 HTML） */
  text(value: string): Promise<void>;
  /** 读取容器当前 `innerHTML` 快照；Modal 外壳尚未创建时返回 `""` */
  getHTML(): Promise<string>;
  /**
   * 创建一个游离（未挂载）元素；`tagName` 规则与 `dom.createElement` 相同
   * （非法标签名 / `script` 会被 reject）。
   *
   * 返回的 `AnnoElement` 句柄由宿主按插件归属登记；需要 `container.appendChild()`
   * 才会进入容器。
   */
  createElement(tagName: string): Promise<AnnoElement>;
  /** 把本插件持有的元素追加到容器末尾 */
  appendChild(child: AnnoElement): Promise<void>;
  /** 在容器**内容区后代**中查询第一个匹配元素；不包含容器自身，也不包含宿主外壳 */
  querySelector(selector: string): Promise<AnnoElement | null>;
  /** 在容器内容区后代中查询全部匹配元素 */
  querySelectorAll(selector: string): Promise<AnnoElement[]>;
}

/**
 * 宿主统一创建和管理的 Modal。通过 `anno.createModal()` 获取。
 *
 * - 每个插件**最多同时存在一个**未销毁的 Modal：重复 `createModal()` 同步抛
 *   `AnnoModalError`（`code = "modal-already-exists"`），必须先 `destroy()`；
 * - Modal 外壳（遮罩、标题栏、关闭按钮、内容槽位）由宿主渲染进程创建与维护，
 *   插件只通过本对象与 `container` 操作，拿不到宿主 DOM 对象；
 * - 所有方法（除 `destroyed` 只读属性）返回 Promise。操作按调用顺序在宿主侧串行化；
 * - 未就绪时（`webview.readyState.mountAllowed !== true`）需要 DOM 的操作会 reject，
 *   错误文案与 DOM API 一致：`announcement page is not ready for plugin DOM yet`；
 * - 页面 reload / 窗口重建会销毁旧文档中的 Modal 外壳：宿主把可见状态复位为隐藏，
 *   保留标题/尺寸设置，下一次 `show()` 或容器操作在新页面重建外壳；**容器内容不会
 *   自动恢复**，插件需要在页面重新就绪后重新填充；
 * - `destroy()` 幂等；销毁后 `destroyed === true`，其余方法 reject（`code =
 *   "modal-destroyed"`）。插件卸载（含 `initialize` 失败）时宿主自动销毁 Modal；
 * - 用户点击宿主关闭按钮 / 遮罩，或按 Escape 时，宿主先隐藏 Modal 再调用
 *   `options.onClose`（如果提供）。
 */
export interface AnnoModal {
  /** 受控内容容器（与 Modal 生命周期一致） */
  readonly container: AnnoModalContainer;
  /** 是否已销毁（同步只读；`destroy()` 或插件卸载后为 `true`） */
  readonly destroyed: boolean;
  /** 显示 Modal（必要时创建宿主外壳；未就绪时 reject） */
  show(): Promise<void>;
  /** 隐藏 Modal（不销毁；未创建外壳时为幂等空操作） */
  hide(): Promise<void>;
  /** 在显示 / 隐藏之间切换 */
  toggle(): Promise<void>;
  /** 当前是否可见（未创建、已隐藏、页面已切换或已销毁时为 `false`） */
  isVisible(): Promise<boolean>;
  /** 修改标题（字符串，最多 200 字符；外壳未创建时只更新待创建状态） */
  setTitle(title: string): Promise<void>;
  /** 修改尺寸（校验规则同 `AnnoModalOptions`） */
  setSize(width: number, height: number): Promise<void>;
  /** 销毁 Modal 并移除宿主外壳（幂等） */
  destroy(): Promise<void>;
}

/** `AnnoModalError` 的 `code` 取值（运行期错误的 `name === "AnnoModalError"`） */
export type AnnoModalErrorCode =
  | 'modal-already-exists'
  | 'modal-destroyed'
  | 'invalid-argument';

// ---------------------------------------------------------------------------
// anno.storage
// ---------------------------------------------------------------------------

/**
 * 插件独立持久化空间（按插件 ID 隔离，重启后仍在）。
 *
 * - 值为 JSON 可序列化数据（`undefined` / 函数 / 循环引用会抛错）；
 * - 一个插件无法访问另一个插件的键空间；
 * - 全异步，不阻塞主进程。
 */
export interface AnnoStorageAPI {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  /** 清空**本插件**的全部数据 */
  clear(): Promise<void>;
  /** 列出本插件已写入的键 */
  keys(): Promise<string[]>;
}

// ---------------------------------------------------------------------------
// anno.events
// ---------------------------------------------------------------------------

/**
 * 主程序事件名白名单（第一阶段只开放这些）。
 *
 * | 事件 | 回调参数 | 触发时机 |
 * |---|---|---|
 * | `app:ready` | 无 | 主程序就绪（插件系统初始化完成之后可能已错过，需自行判断） |
 * | `window:shown` | 无 | 主窗口显示 |
 * | `window:hidden` | 无 | 主窗口隐藏 |
 * | `webview:reloaded` | `{ url: string }` | 公告页开始重新加载（旧 DOM 许可立即失效） |
 * | `webview:page-ready` | `AnnoWebviewPageReadyPayload` | **DOM 技术层就绪**：渲染代理 session 建立，DOM RPC 可用 |
 * | `announcement-shell-ready` | `AnnoAnnouncementShellReadyPayload` | **业务页面就绪许可**：当前 generation 的正式公告壳通过主进程探测 |
 * | `announcement:updated` | `{ raw: string }` | 公告文本快照发生变化 |
 * | `update:state` | `{ state: unknown; text: string }` | 程序更新状态变化 |
 * | `app:before-quit` | 无 | 程序开始退出 |
 *
 * ⚠ `webview:page-ready` 与 `announcement-shell-ready` 的关系（Task 028-C）：
 * - `webview:page-ready` **只**代表 DOM Agent session 建立、DOM RPC 技术通道可用，
 *   它**不是**插件业务挂载许可；
 * - 只有当前 generation 的 `announcement-shell-ready` 与有效 DOM session 同时成立
 *   （即 `anno.mainwindow.webview.readyState.mountAllowed === true`）时，
 *   才允许挂载 / 修改公告页 DOM；
 * - 两者到达顺序不固定，插件应同时监听、幂等处理，并在页面导航后等待新一轮就绪。
 */
export type AnnoEventName =
  | 'app:ready'
  | 'window:shown'
  | 'window:hidden'
  | 'webview:reloaded'
  | 'webview:page-ready'
  | 'announcement-shell-ready'
  | 'announcement:updated'
  | 'update:state'
  | 'app:before-quit';

/**
 * 主程序事件订阅（只读：插件不能广播事件）。
 *
 * - 返回取消订阅函数；
 * - 插件卸载时，其全部订阅会被主程序强制清理；
 * - 同一插件重复注册同一个 `(event, callback)` 只会生效一次（防监听器泄漏）。
 */
export interface AnnoEventsAPI {
  on(event: AnnoEventName, callback: (...args: any[]) => void): () => void;
  off(event: AnnoEventName, callback: (...args: any[]) => void): void;
  /** 当前插件在 `event` 上的监听器数量 */
  listenerCount(event: AnnoEventName): number;
}

// ---------------------------------------------------------------------------
// anno.app
// ---------------------------------------------------------------------------

/** 只读程序信息（取自程序真实构建信息，非硬编码） */
export interface AnnoAppAPI {
  /** 程序版本号，如 `1.5.10008` */
  readonly version: string;
  /** 构建时间（带时区的 ISO 8601 字符串） */
  readonly buildTime: string;
  /** 运行平台 */
  readonly platform: AnnoPlatform;
  /**
   * 是否为「插件开发模式」：Dev 渠道构建为 `true`
   * （此时允许加载外部插件），Beta / Stable 为 `false`。
   */
  readonly isPluginDev: boolean;
  /** 发布渠道（`dev` / `beta` / `stable`，只读） */
  readonly channel: string;
  /** 是否运行在打包产物中 */
  readonly packaged: boolean;
}

// ---------------------------------------------------------------------------
// AnnoAPI
// ---------------------------------------------------------------------------

/**
 * 注入给插件 `initialize(anno)` 的 API 对象。
 *
 * 每个插件拿到的是**独立实例**：其中的日志、事件订阅、DOM 引用、存储都按插件 ID 隔离，
 * 卸载时主程序统一清理。
 */
export interface AnnoAPI {
  /** 当前插件 ID（只读） */
  readonly pluginId: string;
  readonly logger: AnnoLogger;
  readonly config: AnnoConfigAPI;
  readonly text: AnnoTextAPI;
  readonly mainwindow: AnnoMainWindowAPI;
  /**
   * 创建一个由宿主统一管理的 Modal（每个插件最多同时一个）。
   *
   * 同步返回 `AnnoModal`。重复创建（上一个尚未 `destroy()`）会同步抛出
   * `AnnoModalError`（`code = "modal-already-exists"`）；参数不合法同样同步抛出
   * `AnnoModalError`（`code = "invalid-argument"`）。外壳创建、显示等 DOM 操作是异步的，
   * 未就绪时会 reject。
   */
  createModal(options?: AnnoModalOptions): AnnoModal;
  readonly storage: AnnoStorageAPI;
  readonly events: AnnoEventsAPI;
  readonly app: AnnoAppAPI;
}

/** 插件初始化失败时抛出的错误类型（主程序侧定义，插件只需 `catch`） */
export interface AnnoPluginErrorShape {
  readonly name: string;
  readonly message: string;
  readonly pluginId?: string;
  readonly code?: string;
}
