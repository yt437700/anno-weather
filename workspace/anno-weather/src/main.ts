/**
 * Anno Weather —— 第一版 Weather Plugin（Base）
 * ============================================================================
 * 职责边界（详见 docs/architecture.md）：
 *   main.ts          插件入口：生命周期、事件订阅、挂载/卸载调度
 *   weather/*        天气业务：数据获取（Open-Meteo）、规范化、分析、状态机、缓存
 *   ui/widget.ts     主页面浮窗（公告页左上角的常驻天气卡片，点击打开详情）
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

import type { AnnoAPI, AnnoWebviewReadyState } from "@anno/plugin-sdk";
import { DEFAULT_LOCATION } from "./weather/client";
import { createWeatherService, type WeatherService } from "./weather/service";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  normalizeSettings,
  refreshIntervalMs,
  saveSettings,
  type WeatherSettings,
} from "./weather/settings";
import type { WeatherState } from "./weather/types";
import { buildWeatherView, type WeatherView } from "./ui/view";
import {
  WIDGET_ID,
  mountWidget,
  releaseWidget,
  unmountWidget,
  updateWidget,
  type WidgetHandles,
} from "./ui/widget";
import { createWeatherModal, type WeatherModalHandle } from "./ui/modal";

/** 浮窗挂载失败后的重试（次数与间隔）；就绪事件本身也会再次触发挂载 */
const MOUNT_RETRY_DELAYS_MS = [1500, 3000, 6000];

// ---------------------------------------------------------------------------
// 模块级状态（loader 裸调用 initialize，不能依赖 this）
// ---------------------------------------------------------------------------

let annoRef: AnnoAPI | null = null;
let service: WeatherService | null = null;
let modal: WeatherModalHandle | null = null;
let widget: WidgetHandles | null = null;
let offService: (() => void) | null = null;
/** 当前设置（initialize 时从 anno.storage 读回；设置页修改后立即保存并应用） */
let settings: WeatherSettings = { ...DEFAULT_SETTINGS };

/** 主程序事件订阅（anno.events.on 返回同步取消函数） */
let offPageReady: (() => void) | null = null;
let offShellReady: (() => void) | null = null;
let offReloaded: (() => void) | null = null;

let destroyed = false;
let mounting = false;
let mountRetryTimer: ReturnType<typeof setTimeout> | null = null;
let mountRetryCount = 0;
let lifecycleId = 0;
let lastView: WeatherView | null = null;

function errorText(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message?: unknown }).message);
  }
  return String(error);
}

function readyStateOf(anno: AnnoAPI | null): AnnoWebviewReadyState | null {
  if (!anno) return null;
  try {
    const state = anno.mainwindow.webview.readyState;
    return state && typeof state === "object" ? state : null;
  } catch {
    return null;
  }
}

function clearMountRetry(): void {
  if (mountRetryTimer !== null) {
    clearTimeout(mountRetryTimer);
    mountRetryTimer = null;
  }
}

function scheduleMountRetry(): void {
  if (destroyed || mountRetryTimer !== null) return;
  if (mountRetryCount >= MOUNT_RETRY_DELAYS_MS.length) return;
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

function onStateChange(state: WeatherState): void {
  if (destroyed) return;
  const view = buildWeatherView(state, settings);
  lastView = view;
  void (async () => {
    const currentWidget = widget;
    if (currentWidget) {
      try {
        await updateWidget(currentWidget, view);
      } catch (error) {
        // 句柄可能在页面切换瞬间失效：记录一次告警即可（下一次就绪事件会重挂）
        annoRef?.logger.warn("weather 更新浮窗失败", errorText(error));
      }
    }
    try {
      if (modal && modal.isOpen) await modal.update(view);
    } catch (error) {
      annoRef?.logger.warn("weather 更新详情 Modal 失败", errorText(error));
    }
  })().catch((error) => {
    annoRef?.logger.warn("weather 状态更新界面失败", errorText(error));
  });
}

// ---------------------------------------------------------------------------
// 主页面浮窗
// ---------------------------------------------------------------------------

async function tryMount(source: string): Promise<void> {
  if (destroyed || !annoRef) return;
  if (widget || mounting) return;

  const state = readyStateOf(annoRef);
  if (!state || !state.mountAllowed) {
    // 还没两层就绪：等 webview:page-ready / announcement-shell-ready 事件
    return;
  }

  mounting = true;
  const life = lifecycleId;
  const session = state.sessionId;
  const generation = state.pageGeneration;
  const anno = annoRef;
  try {
    const view = lastView ?? buildWeatherView(service?.getState() ?? fallbackState(), settings);
    const handles = await mountWidget({
      dom: anno.mainwindow.webview.dom,
      pluginId: plugin.id,
      view,
      onClick: () => {
        void openDetail().catch((error) => {
          annoRef?.logger.warn("weather 打开详情流程失败", errorText(error));
        });
      },
    });

    const ready = readyStateOf(annoRef);
    if (destroyed || life !== lifecycleId || !ready?.mountAllowed ||
        ready.sessionId !== session || ready.pageGeneration !== generation) {
      // 挂载过程中插件被卸载 / 页面又换了代：只清掉本次新建的节点
      await unmountWidget(handles, true);
      if (life === lifecycleId && readyStateOf(annoRef)?.mountAllowed) scheduleMountRetry();
      return;
    }
    widget = handles;
    if (lastView && lastView !== view) await updateWidget(handles, lastView);
    mountRetryCount = 0;
    clearMountRetry();

    // 回读确认：真正进了文档才算挂上（RPC 成功不等于可见）
    try {
      const found = await anno.mainwindow.webview.dom.querySelector(`#${WIDGET_ID}`);
      anno.logger.info(
        `weather 主页面浮窗已挂载（触发=${source}${found ? "" : "，回读未命中"}）`,
      );
    } catch {
      anno.logger.info(`weather 主页面浮窗已挂载（触发=${source}）`);
    }
  } catch (error) {
    anno.logger.warn("weather 挂载主页面浮窗失败", errorText(error));
    if (life === lifecycleId) scheduleMountRetry();
  } finally {
    if (life === lifecycleId) mounting = false;
  }
}

function fallbackState(): WeatherState {
  return {
    phase: "initializing",
    snapshot: null,
    source: "none",
    error: "",
    stale: false,
    alarms: { status: "idle", items: [], error: "", fetchedAt: 0 },
    revision: 0,
  };
}

async function openDetail(): Promise<void> {
  if (destroyed || !annoRef) return;
  const anno = annoRef;
  if (!modal) {
    modal = createWeatherModal({
      anno,
      onClose: () => anno.logger.info("weather 详情 Modal 已关闭"),
      onSettingsChange: (next) => applySettings(next),
    });
  }
  const state = service?.getState() ?? fallbackState();
  const view = buildWeatherView(state, settings);
  const currentModal = modal;
  const opened = await currentModal.open(view);
  if (!opened || currentModal !== modal || destroyed) return;
  // 打开期间主预报或预警可能已经返回，补上当时尚未打开而错过的推送。
  if (lastView && (lastView.revision !== view.revision || lastView.settingsKey !== view.settingsKey)) {
    await currentModal.update(lastView);
  }
  anno.logger.info("weather 用户点击浮窗，已打开天气详情");

  // 打开时如果数据不是最新的，顺带刷新一次（不阻塞 Modal 显示）
  const latest = service?.getState();
  if (latest && latest.phase !== "loading" && (latest.source !== "live" || latest.stale)) {
    void service?.refresh("modal-open");
  }
}

/**
 * 应用设置页修改：规范化 → 保存到 anno.storage → 更新刷新间隔 → 立即刷新浮窗与已打开的 Modal。
 * 保存失败只记日志，内存中的设置仍然生效（不阻塞界面）。
 */
async function applySettings(next: WeatherSettings): Promise<void> {
  if (destroyed || !annoRef) return;
  const anno = annoRef;
  const life = lifecycleId;
  const previous = settings;
  const normalized = normalizeSettings(next);
  if (
    normalized.refreshMinutes === previous.refreshMinutes &&
    normalized.widgetReminders === previous.widgetReminders
  ) {
    return;
  }
  settings = normalized;
  if (normalized.refreshMinutes !== previous.refreshMinutes) {
    service?.setAutoRefreshMs(refreshIntervalMs(normalized));
    anno.logger.info(`weather 天气更新间隔已调整为 ${normalized.refreshMinutes} 分钟`);
  }
  if (normalized.widgetReminders !== previous.widgetReminders) {
    anno.logger.info(`weather 浮窗天气提醒已${normalized.widgetReminders ? "开启" : "关闭"}`);
  }
  try {
    await saveSettings(anno.storage, normalized);
  } catch (error) {
    anno.logger.warn("weather 保存设置失败", errorText(error));
  }

  if (destroyed || life !== lifecycleId) return;
  // 设置变化不进 WeatherState.revision：这里主动把新视图推给浮窗与已打开的 Modal
  const view = buildWeatherView(service?.getState() ?? fallbackState(), settings);
  lastView = view;
  const currentWidget = widget;
  if (currentWidget) {
    try {
      await updateWidget(currentWidget, view);
    } catch (error) {
      anno.logger.warn("weather 应用设置后更新浮窗失败", errorText(error));
    }
  }
  if (modal && modal.isOpen) {
    try {
      await modal.update(view);
    } catch (error) {
      anno.logger.warn("weather 应用设置后更新详情 Modal 失败", errorText(error));
    }
  }
}

// ---------------------------------------------------------------------------
// 公告页生命周期
// ---------------------------------------------------------------------------

function handleReload(): void {
  // 旧文档已销毁：旧句柄全部失效，不能也不需要在旧文档上 remove，直接丢弃引用。
  clearMountRetry();
  const currentWidget = widget;
  widget = null;
  // 旧文档里的浮窗轮播定时器必须停掉，否则会对失效句柄重复调用
  if (currentWidget) releaseWidget(currentWidget);
  if (modal) modal.handlePageReload();
  annoRef?.logger.info("weather 检测到公告页重新加载，已清理旧页面引用");
}

function subscribeHostEvents(anno: AnnoAPI): void {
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

function unsubscribeHostEvents(): void {
  for (const off of [offPageReady, offShellReady, offReloaded]) {
    if (!off) continue;
    try {
      off();
    } catch {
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

async function teardown(): Promise<void> {
  lifecycleId += 1;
  clearMountRetry();
  unsubscribeHostEvents();

  if (offService) {
    try {
      offService();
    } catch {
      // 忽略
    }
    offService = null;
  }
  const currentService = service;
  service = null;
  if (currentService) {
    try {
      currentService.stop();
    } catch {
      // 忽略
    }
  }

  const currentModal = modal;
  modal = null;
  if (currentModal) {
    try {
      await currentModal.destroy();
    } catch {
      // 忽略
    }
  }

  const currentWidget = widget;
  widget = null;
  if (currentWidget) {
    try {
      await unmountWidget(currentWidget, true);
    } catch {
      // 忽略
    }
  }

  lastView = null;
  settings = { ...DEFAULT_SETTINGS };
  mountRetryCount = 0;
  mounting = false;
}

// ---------------------------------------------------------------------------
// 插件入口
// ---------------------------------------------------------------------------

const plugin = {
  // 元数据必须写成字符串字面量：内置插件构建（原程序 scripts/build-plugins.js /
  // scripts/plugin-source-scan.js）从源码文本静态提取 id / name / version，
  // 不识别常量与变量。改版本号时只改这里。
  id: "anno-weather",
  name: "Anno 天气",
  version: "0.1.0",

  async initialize(anno: AnnoAPI): Promise<void> {
    // 宿主重复 initialize（模块实例被重用）时，先把上一轮订阅/定时器/节点清干净
    if (annoRef) {
      try {
        await teardown();
      } catch {
        // 忽略
      }
    }

    const life = ++lifecycleId;
    annoRef = anno;
    destroyed = false;

    anno.logger.info(
      `weather 插件初始化（${plugin.id} v${plugin.version} 位置=${DEFAULT_LOCATION.city}）`,
    );

    // 先读回已保存的设置（刷新间隔 / 浮窗提醒），再订阅状态并启动数据层（读缓存 + 首次取数）
    const loaded = await loadSettings(anno.storage);
    if (destroyed || life !== lifecycleId) return;
    settings = loaded;
    const weatherService = createWeatherService({
      storage: anno.storage,
      logger: anno.logger,
      autoRefreshMs: refreshIntervalMs(settings),
    });
    service = weatherService;
    offService = weatherService.subscribe((state) => onStateChange(state));

    // 就绪事件必须先订阅，再尝试挂载：否则可能在检查与订阅之间错过事件
    subscribeHostEvents(anno);
    weatherService.start();

    // 初始化时页面可能已就绪（也可能还没）：按 readyState 判断后尝试挂载一次
    await tryMount("init");
    if (destroyed || life !== lifecycleId) return;
    anno.logger.info("weather 插件初始化完成");
  },

  async destroy(): Promise<void> {
    if (destroyed && !annoRef) return;
    destroyed = true;
    const anno = annoRef;
    try {
      await teardown();
    } catch {
      // 清理失败不影响卸载流程
    }
    annoRef = null;
    if (anno) {
      try {
        anno.logger.info("weather 插件已卸载");
      } catch {
        // 日志失败不影响卸载
      }
    }
  },
};

export default plugin;

/** 供单元测试使用的内部出口（宿主只认 default export） */
export const __internals = {
  tryMount,
  openDetail,
  handleReload,
  buildWeatherView,
  applySettings,
  currentSettings: (): WeatherSettings => settings,
  initialState: fallbackState,
  refresh: (reason = "test"): Promise<void> => service?.refresh(reason) ?? Promise.resolve(),
};
