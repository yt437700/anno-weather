/**
 * 主页面天气浮窗（公告页左上角的常驻天气卡片）。
 * ---------------------------------------------------------------------------
 * 职责只有两个：
 *   1. 展示基础天气信息（天气描述 + 温度）与本地天气提示；
 *   2. 接收用户点击，由上层打开天气详情 Modal。
 *
 * 第二版修正后的设计（统一内容区轮播）：
 *   - 固定尺寸单卡片（WIDGET_WIDTH × WIDGET_HEIGHT = 240×64，见下方常量），内部只有
 *     一个居中的内容显示区（.aw-stage），不上下分行、不固定天气主体再追加第二行提醒；
 *   - 内容序列：[天气主体（如「阴 11°C」）, 提醒1, 提醒2, …]，同一位置 fade 交替；
 *       没有提醒 → 始终静态显示天气主体，不启动定时器；
 *       有 1 条提醒 → 天气主体 ↔ 该提醒 交替；
 *       有 N 条提醒 → 天气主体 → 提醒1 → … → 提醒N → 天气主体 …（间隔 4.5s）；
 *   - 天气描述 1–2 个汉字、蓝色大字，与温度水平排列；提醒文案来自
 *     WeatherView.widgetHints（本地数值判断，不是官方预警）；
 *   - 轮播只替换 root 内部 HTML（根节点、固定尺寸、click 监听不动），fade 由 CSS
 *     animation 完成（不使用横向滑动）；
 *   - 定时器生命周期跟随浮窗句柄：卸载 / 页面 reload（releaseWidget）即清理，
 *     重复 update 不会叠加定时器（提醒集合不变时不重启定时器）。
 *
 * 为什么不依赖宿主 Modal / 不自己造第二层 UI：SDK 没有「常驻浮窗」API，
 * 公告页上的常驻 UI 只能通过 `mainwindow.webview.dom` 的 DOM 句柄挂载
 * （class-rain 等既有插件也是这么做的）。
 */

import type { AnnoDOMAPI, AnnoElement } from "@anno/plugin-sdk";
import { escapeHtml, type WeatherView } from "./view";
import { reminderIconSvg, type ReminderIconKind } from "./icons";

/**
 * 浮窗尺寸规范（2026-12-31 定稿，与 #cr-bar 同宽）：
 *   - 右上角固定 240×64，距右 14px、距顶 12px；宿主右上角已有 #cr-bar（240×68）时下移到 top: 110px；
 *   - 窄屏（≤520px）right 10px、max-width: calc(100vw - 20px)；更宽时 max-width: min(240px, calc(100vw - 28px))；
 *   - 宽高为定值，不再随内容伸缩（原 max-content 自适应 + sizer 测量层已移除）。
 */
export const WIDGET_WIDTH = 240;
export const WIDGET_HEIGHT = 64;

export const WIDGET_ID = "anno-weather-widget";
export const WIDGET_STYLE_ID = "anno-weather-widget-style";
/** 轮播间隔（4–5 秒，取 4.5 秒） */
export const WIDGET_CAROUSEL_INTERVAL_MS = 4500;

/** 浮窗样式（全部以 #anno-weather-widget 为前缀，不污染公告页其它元素） */
export const WIDGET_CSS: string = `
#${WIDGET_ID} {
  appearance: none;
  margin: 0;
  position: fixed;
  top: 12px;
  right: 14px;
  left: auto;
  z-index: 10001;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  box-sizing: border-box;
  width: ${WIDGET_WIDTH}px;
  max-width: min(${WIDGET_WIDTH}px, calc(100vw - 28px));
  height: ${WIDGET_HEIGHT}px;
  padding: 8px 16px;
  border: 1px solid #dbe6fb;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.95);
  box-shadow: 0 8px 24px rgba(30, 60, 120, 0.2);
  color: #1c2b4d;
  font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Segoe UI", system-ui, sans-serif;
  line-height: 1;
  cursor: pointer;
  user-select: none;
  overflow: hidden;
  transition: background-color 160ms ease, box-shadow 160ms ease;
}
/* 右上角已有 class-rain 天气入口（#cr-bar：right 14 / top 30 / 240×68）时，
   浮窗顺延到它下方，保持右对齐与安全间距，不遮挡可点击区域。 */
body:has(#cr-bar) #${WIDGET_ID} {
  top: 110px;
}
#${WIDGET_ID}:hover {
  background: #ffffff;
  box-shadow: 0 10px 28px rgba(30, 60, 120, 0.28);
}
#${WIDGET_ID}:focus-visible {
  outline: 2px solid #256fef;
  outline-offset: 2px;
}
#${WIDGET_ID} .aw-stage {
  display: grid;
  place-items: center;
  min-width: 0;
}
#${WIDGET_ID} .aw-slide {
  grid-area: 1 / 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  max-width: 100%;
  opacity: 0;
  white-space: nowrap;
}
#${WIDGET_ID} .aw-slide--visible {
  opacity: 1;
}
#${WIDGET_ID} .aw-slide--enter {
  animation: anno-weather-slide-in 280ms ease both;
}
#${WIDGET_ID} .aw-slide--leave {
  animation: anno-weather-slide-out 280ms ease both;
}
#${WIDGET_ID} .aw-weather {
  display: inline-flex;
  align-items: baseline;
  justify-content: center;
  gap: 9px;
  min-width: 0;
  max-width: 100%;
}
#${WIDGET_ID} .aw-desc {
  min-width: 0;
  overflow: hidden;
  color: #3b82f6;
  font-size: 32px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: 0.5px;
  text-overflow: ellipsis;
}
#${WIDGET_ID} .aw-temp {
  flex: 0 0 auto;
  color: #202124;
  font-size: 32px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.8px;
  font-variant-numeric: tabular-nums;
}
#${WIDGET_ID} .aw-weather--compact .aw-desc {
  font-size: 19px;
  letter-spacing: 0;
}
#${WIDGET_ID} .aw-weather--compact .aw-temp {
  font-size: 22px;
  letter-spacing: -0.3px;
}
#${WIDGET_ID} .aw-reminder {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
  color: #202124;
  font-size: 26px;
  font-weight: 700;
  line-height: 1;
}
#${WIDGET_ID} .aw-reminder-icon {
  display: inline-flex;
  flex: 0 0 24px;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
}
#${WIDGET_ID} .aw-reminder-icon svg {
  display: block;
  width: 24px;
  height: 24px;
}
#${WIDGET_ID} .aw-reminder-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#${WIDGET_ID} .aw-reminder--cold .aw-reminder-icon {
  color: #3b82f6;
}
#${WIDGET_ID} .aw-reminder--hot .aw-reminder-icon {
  color: #f97316;
}
#${WIDGET_ID} .aw-reminder--rain .aw-reminder-icon {
  color: #3b82f6;
}
#${WIDGET_ID} .aw-reminder--wind .aw-reminder-icon {
  color: #64748b;
}
#${WIDGET_ID} .aw-reminder--info .aw-reminder-icon {
  color: #64748b;
}
#${WIDGET_ID} .aw-badge {
  flex: 0 0 auto;
  align-self: flex-start;
  padding: 1px 6px;
  border-radius: 999px;
  background: #fff3d6;
  color: #966000;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.5;
}
@media (max-width: 520px) {
  #${WIDGET_ID} {
    right: 10px;
    max-width: calc(100vw - 20px);
    padding: 8px 14px;
  }
  body:has(#cr-bar) #${WIDGET_ID} {
    top: 88px;
  }
}
@keyframes anno-weather-slide-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes anno-weather-slide-out {
  from { opacity: 1; }
  to { opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
  #${WIDGET_ID} .aw-slide--enter {
    animation: none;
    opacity: 1;
  }
  #${WIDGET_ID} .aw-slide--leave {
    animation: none;
    opacity: 0;
  }
}
`;

export interface WidgetRenderOptions {
  /** 当前内容下标：0 = 天气主体；1..n = 第 n 条提醒（默认 0） */
  slideIndex?: number;
  /** 上一个内容下标；给出且与 slideIndex 不同 → 渲染淡出/淡入两层 */
  previousSlideIndex?: number | null;
}

function clampIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  const n = Math.trunc(index);
  if (!Number.isFinite(n)) return 0;
  return ((n % length) + length) % length;
}

/** 内容总数：天气主体 1 条 + 提醒 widgetHints.length 条 */
export function widgetSlideCount(view: WeatherView): number {
  return 1 + view.widgetHints.length;
}

function weatherSlideInner(view: WeatherView): string {
  const compact = [...view.widgetDesc].length > 2;
  return (
    `<span class="aw-weather${compact ? " aw-weather--compact" : ""}">` +
    `<span class="aw-desc">${escapeHtml(view.widgetDesc)}</span>` +
    `<span class="aw-temp">${escapeHtml(view.widgetTemp)}</span>` +
    `</span>`
  );
}

function reminderSlideInner(text: string): string {
  const kind = reminderKindOf(text);
  return (
    `<span class="aw-reminder aw-reminder--${kind}" title="本地天气判断，非官方气象预警">` +
    `<span class="aw-reminder-icon" aria-hidden="true">${reminderIconSvg(kind)}</span>` +
    `<span class="aw-reminder-text">${escapeHtml(text)}</span>` +
    `</span>`
  );
}

function reminderKindOf(text: string): ReminderIconKind {
  if (text.includes("冷")) return "cold";
  if (text.includes("热")) return "hot";
  if (text.includes("雨")) return "rain";
  if (text.includes("风")) return "wind";
  return "info";
}

function slideInnerHtml(view: WeatherView, index: number): string {
  if (index <= 0) return weatherSlideInner(view);
  const hint = view.widgetHints[index - 1];
  return hint === undefined ? weatherSlideInner(view) : reminderSlideInner(hint);
}

function slideClass(view: WeatherView, index: number): string {
  return index <= 0 ? "aw-slide--weather" : "aw-slide--reminder";
}

function slideMarkup(
  view: WeatherView,
  index: number,
  layerClass: string,
  hidden = false,
): string {
  return (
    `<span class="aw-slide ${slideClass(view, index)} ${layerClass}"${
      hidden ? ' aria-hidden="true"' : ""
    }>` +
    slideInnerHtml(view, index) +
    `</span>`
  );
}

function stageMarkup(view: WeatherView, options: WidgetRenderOptions): string {
  const count = widgetSlideCount(view);
  const index = clampIndex(options.slideIndex ?? 0, count);
  const rawPrev = options.previousSlideIndex;
  const prev =
    rawPrev === null || rawPrev === undefined || count <= 1
      ? null
      : clampIndex(rawPrev, count);
  if (prev !== null && prev !== index) {
    return (
      `<span class="aw-stage">` +
      slideMarkup(view, prev, "aw-slide--leave", true) +
      slideMarkup(view, index, "aw-slide--enter aw-slide--visible") +
      `</span>`
    );
  }
  return (
    `<span class="aw-stage">` +
    slideMarkup(view, index, "aw-slide--visible") +
    `</span>`
  );
}

/** 浮窗内部 HTML（根节点固定尺寸；切换时只重绘内部内容区） */
export function widgetHtml(view: WeatherView, options: WidgetRenderOptions = {}): string {
  const badge = view.widgetBadge
    ? `<span class="aw-badge">${escapeHtml(view.widgetBadge)}</span>`
    : "";
  return stageMarkup(view, options) + badge;
}

/** 无障碍标签：一次性列出天气主体与全部提醒（轮播 tick 不频繁改动读屏文案） */
export function widgetAriaLabel(view: WeatherView): string {
  const hints = view.widgetHints.length > 0 ? `，${view.widgetHints.join("，")}` : "";
  const badge = view.widgetBadge ? `，${view.widgetBadge}` : "";
  return `天气：${view.widgetDesc}，${view.widgetTemp}${hints}${badge}。点击查看天气详情`;
}

export interface WidgetHandles {
  root: AnnoElement;
  style: AnnoElement;
  /** 取消 click 订阅（幂等） */
  unsubscribe: () => Promise<void>;
}

export interface MountWidgetOptions {
  dom: AnnoDOMAPI;
  pluginId: string;
  view: WeatherView;
  onClick: () => void;
}

interface WidgetRuntime {
  root: AnnoElement;
  view: WeatherView;
  hints: string[];
  hintKey: string;
  slideIndex: number;
  timer: ReturnType<typeof setInterval> | null;
  disposed: boolean;
  /** 串行化内部渲染（轮播与数据更新不会互相覆盖） */
  queue: Promise<void>;
}

const runtimes = new WeakMap<WidgetHandles, WidgetRuntime>();

function hintKeyOf(hints: readonly string[]): string {
  return hints.join("\u001f");
}

function stopTimer(runtime: WidgetRuntime): void {
  if (runtime.timer !== null) {
    clearInterval(runtime.timer);
    runtime.timer = null;
  }
}

function enqueue(runtime: WidgetRuntime, task: () => Promise<void>): Promise<void> {
  const run = runtime.queue.then(task, task);
  runtime.queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function startTimer(runtime: WidgetRuntime): void {
  stopTimer(runtime);
  if (runtime.disposed || runtime.hints.length === 0) return;
  runtime.timer = setInterval(() => {
    const count = runtime.hints.length + 1;
    const prev = runtime.slideIndex;
    const next = (prev + 1) % count;
    runtime.slideIndex = next;
    void enqueue(runtime, async () => {
      if (runtime.disposed) return;
      await runtime.root.setInnerHTML(
        widgetHtml(runtime.view, { slideIndex: next, previousSlideIndex: prev }),
      );
    }).catch(() => {
      // 句柄失效（页面切换瞬间等）：停止轮播，等上层重挂 / 数据更新时再启动
      stopTimer(runtime);
    });
  }, WIDGET_CAROUSEL_INTERVAL_MS);
}

/** 停止轮播并标记句柄失效（卸载 / 页面 reload 时调用；幂等） */
export function releaseWidget(handles: WidgetHandles): void {
  const runtime = runtimes.get(handles);
  if (!runtime) return;
  runtime.disposed = true;
  stopTimer(runtime);
}

/**
 * 挂载浮窗。调用前上层必须已确认 `readyState.mountAllowed === true`。
 * 任何一步失败都会抛出，由上层决定重试/记录；已创建的节点由上层 unmount 清理。
 */
export async function mountWidget(options: MountWidgetOptions): Promise<WidgetHandles> {
  const { dom, pluginId, view, onClick } = options;
  const root = await dom.getRoot();

  // 样式只注入一次（同一文档里重复挂载时先复用已有 style）
  let style: AnnoElement | null = null;
  const existingStyle = await dom.querySelector(`#${WIDGET_STYLE_ID}`);
  if (existingStyle) {
    style = existingStyle;
    await style.setTextContent(WIDGET_CSS);
  } else {
    style = await dom.createElement("style");
    await style.setAttribute("id", WIDGET_STYLE_ID);
    await style.setAttribute("data-anno-plugin", pluginId);
    await style.setTextContent(WIDGET_CSS);
    await root.appendChild(style);
  }

  // 旧节点（页面 reload 前的残留 / 上一次挂载）先移除，保证始终只有一个浮窗
  const existing = await dom.querySelector(`#${WIDGET_ID}`);
  if (existing) {
    try {
      await existing.remove();
    } catch {
      // 旧句柄可能已失效：忽略
    }
  }

  const element = await dom.createElement("button");
  await element.setAttribute("id", WIDGET_ID);
  await element.setAttribute("data-anno-plugin", pluginId);
  await element.setAttribute("type", "button");
    await element.setAttribute("aria-haspopup", "dialog");
  await element.setAttribute("title", "点击查看天气详情");
  await element.setAttribute("aria-label", widgetAriaLabel(view));
  await element.setInnerHTML(widgetHtml(view, { slideIndex: 0 }));
  await root.appendChild(element);

  const unsubscribe = await element.addEventListener("click", () => {
    try {
      onClick();
    } catch {
      // 点击回调里的异常不应该冒到宿主事件循环
    }
  });

  const handles: WidgetHandles = { root: element, style, unsubscribe };
  const hints = view.widgetHints.slice();
  const runtime: WidgetRuntime = {
    root: element,
    view,
    hints,
    hintKey: hintKeyOf(hints),
    slideIndex: 0,
    timer: null,
    disposed: false,
    queue: Promise.resolve(),
  };
  runtimes.set(handles, runtime);
  startTimer(runtime);
  return handles;
}

/**
 * 更新浮窗内容：只改 root 内部 HTML（容器、点击监听不动）。
 * 提醒集合不变时保留当前轮播位置与定时器；提醒集合变化时回到天气主体并按需重启。
 */
export async function updateWidget(handles: WidgetHandles, view: WeatherView): Promise<void> {
  const runtime = runtimes.get(handles);
  if (!runtime || runtime.disposed) return;
  await enqueue(runtime, async () => {
    if (runtime.disposed) return;
    const nextHints = view.widgetHints.slice();
    const nextKey = hintKeyOf(nextHints);
    runtime.view = view;

    if (nextKey !== runtime.hintKey) {
      stopTimer(runtime);
      runtime.hints = nextHints;
      runtime.hintKey = nextKey;
      runtime.slideIndex = 0;
      await runtime.root.setInnerHTML(widgetHtml(view, { slideIndex: 0 }));
      await runtime.root.setAttribute("aria-label", widgetAriaLabel(view));
      startTimer(runtime);
      return;
    }

    runtime.hints = nextHints;
    const count = runtime.hints.length + 1;
    if (runtime.slideIndex >= count) runtime.slideIndex = 0;
    await runtime.root.setInnerHTML(widgetHtml(view, { slideIndex: runtime.slideIndex }));
    await runtime.root.setAttribute("aria-label", widgetAriaLabel(view));
    if (runtime.hints.length === 0) stopTimer(runtime);
    else if (runtime.timer === null) startTimer(runtime);
  });
}

/** 卸载浮窗：先停轮播、退订事件，再移除节点与样式（顺序固定，避免残留订阅/定时器） */
export async function unmountWidget(handles: WidgetHandles, removeStyle: boolean): Promise<void> {
  releaseWidget(handles);
  try {
    await handles.unsubscribe();
  } catch {
    // 取消订阅是幂等的，失败不影响后续清理
  }
  try {
    await handles.root.remove();
  } catch {
    // 页面已切换/句柄失效：节点随文档消失
  }
  if (removeStyle) {
    try {
      await handles.style.remove();
    } catch {
      // 同上
    }
  }
}
