"use strict";
/**
 * Anno Weather —— 第一版 Weather Plugin（Base）
 * ============================================================================
 * 职责边界（详见 docs/architecture.md）：
 *   main.ts          插件入口：生命周期、事件订阅、挂载/卸载调度
 *   weather/*        天气业务：数据获取（Open-Meteo）、规范化、分析、状态机、缓存
 *   ui/widget.ts     主页面浮窗（公告页右上角的轻量入口，点击打开详情）
 *   ui/modal.ts      天气详情 Modal（SDK host modal + 负责人提供的 HTML/CSS）
 *
 * 交互链路：主页面浮窗 → 点击 → 天气详情 Modal（宿主外壳 + 天气 UI）
 *
 * 生命周期要点：
 *   - initialize：订阅公告页两层就绪事件 →（就绪后）挂载浮窗 → 启动取数；
 *   - webview:reloaded：旧文档句柄全部作废 → 丢弃引用、等下一轮就绪事件重挂；
 *   - destroy：退订主程序事件 / DOM 事件 → 停取数定时器 → 销毁 Modal → 移除浮窗；
 *   - 重复 initialize（宿主重载插件）先清理上一轮资源，避免订阅与定时器叠加。
 *
 * 不使用的、容易踩坑的 SDK 行为（依据 SDK 源码与文档）：
 *   - AnnoElement.querySelector/querySelectorAll 在 v1 恒返回 null/[]（已知缺陷），
 *     本插件一律用 dom.querySelector / container.querySelector；
 *   - `app:ready` 永远收不到，不能作为初始化/挂载时机；
 *   - DOM 调用必须先满足 readyState.mountAllowed（两层就绪）。
 * ============================================================================
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.__internals = void 0;
const client_1 = require("./weather/client");
const service_1 = require("./weather/service");
const view_1 = require("./ui/view");
const widget_1 = require("./ui/widget");
const modal_1 = require("./ui/modal");
const PLUGIN_ID = "anno-weather";
const PLUGIN_NAME = "Anno 天气";
const PLUGIN_VERSION = "0.1.0";
/** 浮窗挂载失败后的重试（次数与间隔）；就绪事件本身也会再次触发挂载 */
const MOUNT_RETRY_DELAYS_MS = [1500, 3000, 6000];
// ---------------------------------------------------------------------------
// 模块级状态（loader 裸调用 initialize，不能依赖 this）
// ---------------------------------------------------------------------------
let annoRef = null;
let service = null;
let modal = null;
let widget = null;
let offService = null;
/** 主程序事件订阅（anno.events.on 返回同步取消函数） */
let offPageReady = null;
let offShellReady = null;
let offReloaded = null;
let destroyed = false;
let mounting = false;
let mountRetryTimer = null;
let mountRetryCount = 0;
let lifecycleId = 0;
let lastView = null;
function errorText(error) {
    if (error && typeof error === "object" && "message" in error) {
        return String(error.message);
    }
    return String(error);
}
function readyStateOf(anno) {
    if (!anno)
        return null;
    try {
        const state = anno.mainwindow.webview.readyState;
        return state && typeof state === "object" ? state : null;
    }
    catch {
        return null;
    }
}
function clearMountRetry() {
    if (mountRetryTimer !== null) {
        clearTimeout(mountRetryTimer);
        mountRetryTimer = null;
    }
}
function scheduleMountRetry() {
    if (destroyed || mountRetryTimer !== null)
        return;
    if (mountRetryCount >= MOUNT_RETRY_DELAYS_MS.length)
        return;
    const delay = MOUNT_RETRY_DELAYS_MS[mountRetryCount];
    mountRetryCount += 1;
    mountRetryTimer = setTimeout(() => {
        mountRetryTimer = null;
        void tryMount("retry");
    }, delay);
}
// ---------------------------------------------------------------------------
// 状态 → 界面
// ---------------------------------------------------------------------------
function onStateChange(state) {
    if (destroyed)
        return;
    const view = (0, view_1.buildWeatherView)(state);
    lastView = view;
    void (async () => {
        const currentWidget = widget;
        if (currentWidget) {
            try {
                await (0, widget_1.updateWidget)(currentWidget, view);
            }
            catch (error) {
                // 句柄可能在页面切换瞬间失效：记录一次告警即可（下一次就绪事件会重挂）
                annoRef?.logger.warn("weather 更新浮窗失败", errorText(error));
            }
        }
        try {
            if (modal && modal.isOpen)
                await modal.update(view);
        }
        catch (error) {
            annoRef?.logger.warn("weather 更新详情 Modal 失败", errorText(error));
        }
    })().catch((error) => {
        annoRef?.logger.warn("weather 状态更新界面失败", errorText(error));
    });
}
// ---------------------------------------------------------------------------
// 主页面浮窗
// ---------------------------------------------------------------------------
async function tryMount(source) {
    if (destroyed || !annoRef)
        return;
    if (widget || mounting)
        return;
    const state = readyStateOf(annoRef);
    if (!state || !state.mountAllowed) {
        // 还没两层就绪：等 webview:page-ready / announcement-shell-ready 事件
        return;
    }
    mounting = true;
    const life = lifecycleId;
    const anno = annoRef;
    try {
        const view = lastView ?? (0, view_1.buildWeatherView)(service?.getState() ?? fallbackState());
        const handles = await (0, widget_1.mountWidget)({
            dom: anno.mainwindow.webview.dom,
            pluginId: PLUGIN_ID,
            view,
            onClick: () => {
                void openDetail().catch((error) => {
                    annoRef?.logger.warn("weather 打开详情流程失败", errorText(error));
                });
            },
        });
        if (destroyed || life !== lifecycleId || !annoRef) {
            // 挂载过程中插件被卸载 / 页面又换了代：只清掉本次新建的节点
            await (0, widget_1.unmountWidget)(handles, true);
            return;
        }
        widget = handles;
        mountRetryCount = 0;
        clearMountRetry();
        // 回读确认：真正进了文档才算挂上（RPC 成功不等于可见）
        try {
            const found = await anno.mainwindow.webview.dom.querySelector(`#${widget_1.WIDGET_ID}`);
            anno.logger.info(`weather 主页面浮窗已挂载（触发=${source}${found ? "" : "，回读未命中"}）`);
        }
        catch {
            anno.logger.info(`weather 主页面浮窗已挂载（触发=${source}）`);
        }
    }
    catch (error) {
        anno.logger.warn("weather 挂载主页面浮窗失败", errorText(error));
        scheduleMountRetry();
    }
    finally {
        mounting = false;
    }
}
function fallbackState() {
    return { phase: "initializing", snapshot: null, source: "none", error: "", stale: false, revision: 0 };
}
async function openDetail() {
    if (destroyed || !annoRef)
        return;
    const anno = annoRef;
    if (!modal) {
        modal = (0, modal_1.createWeatherModal)({
            anno,
            onClose: () => anno.logger.info("weather 详情 Modal 已关闭"),
        });
    }
    const state = service?.getState() ?? fallbackState();
    const view = (0, view_1.buildWeatherView)(state);
    const opened = await modal.open(view);
    if (!opened)
        return;
    anno.logger.info("weather 用户点击浮窗，已打开天气详情");
    // 打开时如果数据不是最新的，顺带刷新一次（不阻塞 Modal 显示）
    if (state.phase !== "loading" && (state.source !== "live" || state.stale)) {
        void service?.refresh("modal-open");
    }
}
// ---------------------------------------------------------------------------
// 公告页生命周期
// ---------------------------------------------------------------------------
function handleReload() {
    // 旧文档已销毁：旧句柄全部失效，不能也不需要在旧文档上 remove，直接丢弃引用。
    clearMountRetry();
    widget = null;
    if (modal)
        modal.handlePageReload();
    annoRef?.logger.info("weather 检测到公告页重新加载，已清理旧页面引用");
}
function subscribeHostEvents(anno) {
    offPageReady = anno.events.on("webview:page-ready", () => {
        void tryMount("page-ready");
    });
    offShellReady = anno.events.on("announcement-shell-ready", () => {
        void tryMount("shell-ready");
    });
    offReloaded = anno.events.on("webview:reloaded", () => {
        handleReload();
    });
}
function unsubscribeHostEvents() {
    for (const off of [offPageReady, offShellReady, offReloaded]) {
        if (!off)
            continue;
        try {
            off();
        }
        catch {
            // 取消订阅本身不应抛错；真抛了也不影响卸载
        }
    }
    offPageReady = null;
    offShellReady = null;
    offReloaded = null;
}
// ---------------------------------------------------------------------------
// 清理（destroy 与重复 initialize 共用）
// ---------------------------------------------------------------------------
async function teardown() {
    lifecycleId += 1;
    clearMountRetry();
    unsubscribeHostEvents();
    if (offService) {
        try {
            offService();
        }
        catch {
            // 忽略
        }
        offService = null;
    }
    const currentService = service;
    service = null;
    if (currentService) {
        try {
            currentService.stop();
        }
        catch {
            // 忽略
        }
    }
    const currentModal = modal;
    modal = null;
    if (currentModal) {
        try {
            await currentModal.destroy();
        }
        catch {
            // 忽略
        }
    }
    const currentWidget = widget;
    widget = null;
    if (currentWidget) {
        try {
            await (0, widget_1.unmountWidget)(currentWidget, true);
        }
        catch {
            // 忽略
        }
    }
    lastView = null;
    mountRetryCount = 0;
    mounting = false;
}
// ---------------------------------------------------------------------------
// 插件入口
// ---------------------------------------------------------------------------
const plugin = {
    id: PLUGIN_ID,
    name: PLUGIN_NAME,
    version: PLUGIN_VERSION,
    async initialize(anno) {
        // 宿主重复 initialize（模块实例被重用）时，先把上一轮订阅/定时器/节点清干净
        if (annoRef) {
            try {
                await teardown();
            }
            catch {
                // 忽略
            }
        }
        const life = ++lifecycleId;
        annoRef = anno;
        destroyed = false;
        anno.logger.info(`weather 插件初始化（${PLUGIN_ID} v${PLUGIN_VERSION} 位置=${client_1.DEFAULT_LOCATION.city}）`);
        // 数据层：先订阅状态，再启动（启动会读缓存 + 首次取数）
        const weatherService = (0, service_1.createWeatherService)({
            storage: anno.storage,
            logger: anno.logger,
        });
        service = weatherService;
        offService = weatherService.subscribe((state) => onStateChange(state));
        // 就绪事件必须先订阅，再尝试挂载：否则可能在检查与订阅之间错过事件
        subscribeHostEvents(anno);
        weatherService.start();
        // 初始化时页面可能已就绪（也可能还没）：按 readyState 判断后尝试挂载一次
        await tryMount("init");
        if (destroyed || life !== lifecycleId)
            return;
        anno.logger.info("weather 插件初始化完成");
    },
    async destroy() {
        if (destroyed && !annoRef)
            return;
        destroyed = true;
        const anno = annoRef;
        try {
            await teardown();
        }
        catch {
            // 清理失败不影响卸载流程
        }
        annoRef = null;
        if (anno) {
            try {
                anno.logger.info("weather 插件已卸载");
            }
            catch {
                // 日志失败不影响卸载
            }
        }
    },
};
exports.default = plugin;
/** 供单元测试使用的内部出口（宿主只认 default export） */
exports.__internals = {
    tryMount,
    openDetail,
    handleReload,
    buildWeatherView: view_1.buildWeatherView,
    initialState: fallbackState,
    refresh: (reason = "test") => service?.refresh(reason) ?? Promise.resolve(),
};
