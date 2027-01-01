/**
 * 天气详情 Modal：用 SDK 的 `anno.createModal()` 宿主 Modal + 受控内容容器承载
 * 项目负责人提供的天气 UI（ui/index.html + ui/styles.css），并在同一设计体系下
 * 补充「未来 / 趋势 / 空气 / 设置」四个分页（见 src/ui/pages.ts）。
 * ---------------------------------------------------------------------------
 * 为什么不直接把 HTML 塞进 container.html()：
 *   1) container.html() 的清洗白名单会**整棵移除 <svg>**，而负责人 UI 的全部天气
 *      图形（太阳/云/雨滴/折线图）都是内联 SVG；还会移除 <link>，但样式表也必须注入；
 *   2) 负责人的 HTML 就是完整静态页面，应该原样保留，不做插件侧的“二次设计”。
 *   因此采用 SDK 提供的等价合法路径：
 *        container.createElement("style") + setTextContent(CSS) + appendChild
 *        container.createElement("div")   + setInnerHTML(负责人 HTML + 分页标记) + appendChild
 *   两者内容都是本插件自带的可信静态资源（不是公告正文等外部输入），不涉及注入面。
 *
 * 分页切换：
 *   - 负责人 HTML 的 5 个 `.tab` 按钮绑定 click → 切换 `.tab--active` / `aria-current`；
 *   - 今日页四个 section（.hero/.alert/.hourly/.details）与四个 `.awu-page` 二选一显示
 *     （加 `.awu-hidden` / `.awu-page--visible`），两者高度完全相同（714px）→ 布局不跳动；
 *   - 导航文案按需求把「空气质量」统一为「空气」（只改该标签文字，不改负责人 HTML 源文件）；
 *   - 切换分页时同步宿主 Modal 标题（天气 · 今日/未来/趋势/空气/设置）。
 *
 * 数据绑定：DOM 建好后用 container.querySelector/All（受控容器范围查询）拿句柄并缓存，
 * 之后状态变化只对已缓存的句柄 setTextContent / setAttribute，不再重复查询与重建。
 * 今日页按句柄增量更新；未来/趋势/空气三个分页用 view 重新生成 innerHTML（无交互元素）；
 * 设置页是静态控件，只切 active 类并绑定 click（点击回调交回 main 保存/应用设置）。
 * 页面 reload / 导航后旧句柄全部失效：sessionId 变化即触发重建（见 ensureContent）。
 */

import type {
  AnnoAPI,
  AnnoElement,
  AnnoModal,
  AnnoModalContainer,
} from "@anno/plugin-sdk";
import { WEATHER_UI_CSS, WEATHER_UI_HTML } from "./generated";
import { EXTRA_SYMBOLS_HTML, alertSymbol, hourSymbol } from "./icons";
import {
  PAGES_CSS,
  PAGE_NAMES,
  SETTING_BUTTONS,
  expandOwnerHtml,
  renderAirPage,
  renderFuturePage,
  renderTrendPage,
  type SettingButtonSpec,
} from "./pages";
import { escapeHtml, type HourView, type WeatherView } from "./view";
import { SCENE_CSS } from "./scene";
import { FIRST_SCREEN_CSS, withFirstScreen } from "./firstscreen";
import { FACTS_CSS, withTodayFacts } from "./facts";
import type { WeatherSettings } from "../weather/settings";

/** Modal 外壳（宿主渲染标题栏与关闭按钮）默认标题：取自负责人 HTML 的 <title> */
export const MODAL_TITLE = "天气 · 今日";
/**
 * Modal 外壳尺寸：今日页首屏 v2 高 894px（标签栏 76 + 情景 12+480 + 主卡 12+250 + 底边玻璃条 12+52）
 * + 宿主内容区上下/左右 16px padding + 宿主标题栏 53px = 979，取 984 留 5px 余量，
 * 使首屏「情景 + 大字报 + 主卡 + 底边玻璃条」不滚动即可完整收口；下滑区由宿主内容区 overflow:auto 滚动。
 * 宿主会用 max-width/max-height: calc(100vw/vh - 32px) 夹紧；小窗口下画布由 CSS zoom 缩放
 * （见 scripts/build-ui-assets.js 追加的 @media 规则），因此这里取「刚好装下未缩放首屏」的值。
 */
export const MODAL_WIDTH = 781;
export const MODAL_HEIGHT = 984;

const HOUR_COUNT = 6;
/** 折线图 6 个点的横坐标（与负责人 HTML 的 svg 坐标一致） */
const CHART_X = [66.25, 182.75, 299.25, 415.75, 532.25, 648.75];
const CHART_BOTTOM = 193.5;
const CHART_TOP_Y = 148;
const CHART_BOTTOM_Y = 172;
const CHART_FLAT_Y = 160;

interface ModalRefs {
  /** 内容所属的页面会话；变化即说明旧文档已销毁、需要重建 */
  sessionId: string | null;
  /** 最近一次写入的 WeatherView.revision */
  revision: number;
  /** 最近一次写入的 WeatherView.settingsKey */
  settingsKey: string;
  /** 当前显示的分页下标（0=今日，1..4=未来/趋势/空气/设置） */
  activePage: number;
  /** 当前设置（设置页按钮改动后与 main 保持一致） */
  currentSettings: WeatherSettings | null;
  /** 校园情景根节点（data-wx / data-night / data-sun 切换天气、昼夜与太阳位置） */
  scene: AnnoElement | null;
  /** 情景里的太阳（位置由 view.scene.sun 的百分比坐标写入 left / top） */
  sunEl: AnnoElement | null;
  factHumidity: AnnoElement | null;
  factUv: AnnoElement | null;
  factUvSub: AnnoElement | null;
  factSun: AnnoElement | null;
  factCloud: AnnoElement | null;
  headlinePill: AnnoElement | null;
  headlineTemp: AnnoElement | null;
  headlineRange: AnnoElement | null;
  mainProb: AnnoElement | null;
  mainSum: AnnoElement | null;
  mainFeels: AnnoElement | null;
  mainFeelsSub: AnnoElement | null;
  mainWind: AnnoElement | null;
  mainWindSub: AnnoElement | null;
  mainAir: AnnoElement | null;
  mainAirSub: AnnoElement | null;
  mainHumidity: AnnoElement | null;
  mainNote: AnnoElement | null;
  alertCount: AnnoElement | null;
  alertText: AnnoElement | null;
  alertUse: AnnoElement | null;
  hourLabels: AnnoElement[];
  hourTemps: AnnoElement[];
  hourIcons: AnnoElement[];
  hourUses: AnnoElement[];
  hourSvgs: AnnoElement[];
  chartPaths: AnnoElement[];
  chartDots: AnnoElement[];
  detailSubs: AnnoElement[];
  sourceText: AnnoElement | null;
  updatedText: AnnoElement | null;
  // 导航与分页
  mainEl: AnnoElement | null;
  tabs: AnnoElement[];
  airTabLabel: AnnoElement | null;
  todaySections: AnnoElement[];
  futurePage: AnnoElement | null;
  trendPage: AnnoElement | null;
  airPage: AnnoElement | null;
  settingPage: AnnoElement | null;
  settingLocation: AnnoElement | null;
  settingUpdated: AnnoElement | null;
  settingState: AnnoElement | null;
  settingButtons: Array<{ spec: SettingButtonSpec; el: AnnoElement }>;
  /** 本内容上的 DOM 事件订阅（重建/销毁前先取消） */
  listeners: Array<() => Promise<void>>;
}

export interface WeatherModalDeps {
  anno: AnnoAPI;
  /** 用户通过宿主外壳关闭 Modal（关闭按钮 / 遮罩 / Escape）后回调 */
  onClose?: () => void;
  /**
   * 用户在设置页修改了设置：由 main 负责保存、应用到 WeatherService / 浮窗，
   * 并用新的 WeatherView 调 `modal.update()` 回显（本函数只上报 next）。
   */
  onSettingsChange?: (next: WeatherSettings) => void | Promise<void>;
}

export interface WeatherModalHandle {
  readonly isOpen: boolean;
  /** 打开详情（内容与数据在打开时刷新；页面切换后会自动重建内容） */
  open(view: WeatherView): Promise<boolean>;
  /** 已打开时跟随数据状态更新内容；未打开则忽略 */
  update(view: WeatherView): Promise<void>;
  /** 页面 reload / 导航：旧文档里的外壳与容器内容都已被销毁 */
  handlePageReload(): void;
  /** 销毁宿主 Modal（幂等）；之后可再次 open() 重新创建 */
  destroy(): Promise<void>;
}

function errorText(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message?: unknown }).message);
  }
  return String(error);
}

function currentSessionId(anno: AnnoAPI): string | null {
  try {
    return anno.mainwindow.webview.readyState.sessionId;
  } catch {
    return null;
  }
}

/** 额外天气符号：作为隐藏 svg 放在内容容器里（id 全局唯一，供 <use> 引用） */
const EXTRA_SYMBOLS_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" ' +
  'style="position:absolute;width:0;height:0;overflow:hidden">' +
  EXTRA_SYMBOLS_HTML +
  "</svg>";

export function createWeatherModal(deps: WeatherModalDeps): WeatherModalHandle {
  const { anno } = deps;
  let modal: AnnoModal | null = null;
  let refs: ModalRefs | null = null;
  let openFlag = false;

  function ensureModal(): AnnoModal | null {
    if (modal && !modal.destroyed) return modal;
    try {
      modal = anno.createModal({
        title: MODAL_TITLE,
        width: MODAL_WIDTH,
        height: MODAL_HEIGHT,
        onClose: () => {
          openFlag = false;
          try {
            deps.onClose?.();
          } catch {
            // 回调异常不影响宿主
          }
        },
      });
      return modal;
    } catch (error) {
      // 例如上一实例未销毁（modal-already-exists）或参数非法
      anno.logger.warn("weather 创建天气详情 Modal 失败", errorText(error));
      modal = null;
      return null;
    }
  }

  /** 取消当前内容的 DOM 订阅（重建 / 销毁前调用；旧句柄失效时静默忽略） */
  async function disposeRefs(): Promise<void> {
    const current = refs;
    refs = null;
    if (!current) return;
    for (const off of current.listeners) {
      try {
        await off();
      } catch {
        // 旧文档句柄已失效：订阅随文档消失
      }
    }
    current.listeners.length = 0;
  }

  async function collectRefs(
    container: AnnoModalContainer,
    sessionId: string | null,
  ): Promise<ModalRefs> {
    const todaySections: AnnoElement[] = [];
    for (const selector of [
      ".awc-scene",
      ".hero",
      ".awc-dock",
      ".alert",
      ".hourly",
      ".details",
      ".awu-facts",
    ]) {
      const el = await container.querySelector(selector);
      if (el) todaySections.push(el);
    }
    return {
      sessionId,
      revision: -1,
      settingsKey: "",
      activePage: 0,
      currentSettings: null,
      scene: await container.querySelector(".awc-scene"),
      sunEl: await container.querySelector(".awc-sun"),
      factHumidity: await container.querySelector(".awu-fact__value--humidity"),
      factUv: await container.querySelector(".awu-fact__value--uv"),
      factUvSub: await container.querySelector(".awu-fact__sub--uv"),
      factSun: await container.querySelector(".awu-fact__value--sun"),
      factCloud: await container.querySelector(".awu-fact__value--cloud"),
      headlinePill: await container.querySelector(".awc-hero__pill"),
      headlineTemp: await container.querySelector(".awc-hero__temp"),
      headlineRange: await container.querySelector(".awc-hero__range"),
      mainProb: await container.querySelector(".awc-main__big--prob"),
      mainSum: await container.querySelector(".awc-main__sum--precip"),
      mainFeels: await container.querySelector(".awc-main__v--feels"),
      mainFeelsSub: await container.querySelector(".awc-main__s--feels"),
      mainWind: await container.querySelector(".awc-main__v--wind"),
      mainWindSub: await container.querySelector(".awc-main__s--wind"),
      mainAir: await container.querySelector(".awc-main__v--air"),
      mainAirSub: await container.querySelector(".awc-main__s--air"),
      mainHumidity: await container.querySelector(".awc-main__v--humidity"),
      mainNote: await container.querySelector(".awc-main__note--state"),
      alertCount: await container.querySelector(".alert__count"),
      alertText: await container.querySelector(".alert__text"),
      alertUse: await container.querySelector(".alert__rain use"),
      hourLabels: await container.querySelectorAll(".hour__label"),
      hourTemps: await container.querySelectorAll(".hour__temp"),
      hourIcons: await container.querySelectorAll(".hour__icon"),
      hourUses: await container.querySelectorAll(".hour__icon use"),
      hourSvgs: await container.querySelectorAll(".hour__icon svg"),
      chartPaths: await container.querySelectorAll(".hourly__chart path"),
      chartDots: await container.querySelectorAll(".hourly__chart circle"),
      detailSubs: await container.querySelectorAll(".detail-tile__sub"),
      sourceText: (await container.querySelectorAll(".footer__item--source span"))[0] ?? null,
      updatedText: (await container.querySelectorAll(".footer__item--updated span"))[1] ?? null,
      mainEl: await container.querySelector(".weather-ui"),
      tabs: await container.querySelectorAll(".tab"),
      airTabLabel: await container.querySelector(".tab--air span"),
      todaySections,
      futurePage: await container.querySelector('[data-page="future"]'),
      trendPage: await container.querySelector('[data-page="trend"]'),
      airPage: await container.querySelector('[data-page="air"]'),
      settingPage: await container.querySelector('[data-page="setting"]'),
      settingLocation: await container.querySelector(".awu-setting__location"),
      settingUpdated: await container.querySelector(".awu-setting__updated"),
      settingState: await container.querySelector(".awu-setting__state"),
      settingButtons: [],
      listeners: [],
    };
  }

  /** 切换分页（只切 class / 标题，不重建 DOM，布局高度不变） */
  async function selectPage(r: ModalRefs, index: number, updateTitle: boolean): Promise<void> {
    const pageIndex = Math.max(0, Math.min(PAGE_NAMES.length - 1, Math.trunc(index)));
    r.activePage = pageIndex;
    for (let i = 0; i < r.tabs.length; i += 1) {
      const tab = r.tabs[i];
      if (i === pageIndex) {
        await tab.addClass("tab--active");
        await tab.setAttribute("aria-current", "page");
      } else {
        await tab.removeClass("tab--active");
        await tab.removeAttribute("aria-current");
      }
    }
    for (const section of r.todaySections) {
      if (pageIndex === 0) await section.removeClass("awu-hidden");
      else await section.addClass("awu-hidden");
    }
    const pages = [r.futurePage, r.trendPage, r.airPage, r.settingPage];
    for (let i = 0; i < pages.length; i += 1) {
      const page = pages[i];
      if (!page) continue;
      if (i + 1 === pageIndex) await page.addClass("awu-page--visible");
      else await page.removeClass("awu-page--visible");
    }
    if (r.mainEl) {
      await r.mainEl.setAttribute("aria-label", `天气界面（${PAGE_NAMES[pageIndex]}）`);
    }
    const m = modal;
    if (updateTitle && m && !m.destroyed) {
      try {
        await m.setTitle(`天气 · ${PAGE_NAMES[pageIndex]}`);
      } catch {
        // 标题同步失败不影响分页切换
      }
    }
  }

  /** 设置页按钮点击：算出下一份设置并交回 main（保存 / 应用 / 回推新视图） */
  async function handleSettingClick(r: ModalRefs, spec: SettingButtonSpec): Promise<void> {
    if (refs !== r) return;
    const current = r.currentSettings;
    if (!current || !deps.onSettingsChange) return;
    let next: WeatherSettings;
    if (spec.setting === "refresh") {
      const minutes = Number(spec.value);
      if (!Number.isFinite(minutes)) return;
      next = { refreshMinutes: minutes, widgetReminders: current.widgetReminders };
    } else {
      next = { refreshMinutes: current.refreshMinutes, widgetReminders: spec.value === "on" };
    }
    if (
      next.refreshMinutes === current.refreshMinutes &&
      next.widgetReminders === current.widgetReminders
    ) {
      return;
    }
    await deps.onSettingsChange(next);
  }

  /** 绑定导航标签与设置按钮的 click（在内容重建后调用一次） */
  async function bindContent(
    container: AnnoModalContainer,
    r: ModalRefs,
  ): Promise<void> {
    // 需求：导航文案「空气质量」统一改为「空气」（只改文字，不动负责人 HTML 源文件）
    if (r.airTabLabel) await r.airTabLabel.setTextContent("空气");

    for (let i = 0; i < r.tabs.length; i += 1) {
      const off = await r.tabs[i].addEventListener("click", () => {
        void selectPage(r, i, true).catch((error) => {
          anno.logger.warn("weather 切换详情分页失败", errorText(error));
        });
      });
      r.listeners.push(off);
    }
    for (const spec of SETTING_BUTTONS) {
      const el = await container.querySelector(spec.selector);
      if (!el) continue;
      r.settingButtons.push({ spec, el });
      const off = await el.addEventListener("click", () => {
        void handleSettingClick(r, spec).catch((error) => {
          anno.logger.warn("weather 应用设置失败", errorText(error));
        });
      });
      r.listeners.push(off);
    }
    // 初始状态：今日页 + 对应 tab / 标题
    await selectPage(r, 0, true);
  }

  /** 重建内容：清空容器 → 注入负责人 CSS（+ 分页 CSS）→ 注入负责人 HTML（+ 分页 + 扩展符号）→ 缓存句柄 */
  async function buildContent(sessionId: string | null): Promise<ModalRefs | null> {
    const m = ensureModal();
    if (!m) return null;
    const container = m.container;

    await disposeRefs();
    await container.clear();

    const styleEl = await container.createElement("style");
    await styleEl.setTextContent(
      WEATHER_UI_CSS + PAGES_CSS + SCENE_CSS + FACTS_CSS + FIRST_SCREEN_CSS,
    );
    await container.appendChild(styleEl);

    const hostEl = await container.createElement("div");
    await hostEl.setAttribute("id", "anno-weather-ui-host");
    await hostEl.setInnerHTML(
      withFirstScreen(withTodayFacts(expandOwnerHtml(WEATHER_UI_HTML))) + EXTRA_SYMBOLS_SVG,
    );
    await container.appendChild(hostEl);

    const collected = await collectRefs(container, sessionId);
    refs = collected;
    await bindContent(container, collected);
    return collected;
  }

  async function setHourIconClass(el: AnnoElement, tall: boolean): Promise<void> {
    const current = (await el.getAttribute("class")) ?? "hour__icon";
    const base = current
      .replace(/\bhour__icon--(cloud|rain)\b/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const next = `${base || "hour__icon"} ${tall ? "hour__icon--rain" : "hour__icon--cloud"}`;
    if (next !== current) await el.setAttribute("class", next);
  }

  async function setHourTempClass(el: AnnoElement, tall: boolean): Promise<void> {
    const current = (await el.getAttribute("class")) ?? "hour__temp";
    const base = current
      .replace(/\bhour__temp--rain\b/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const next = tall ? `${base || "hour__temp"} hour__temp--rain` : base || "hour__temp";
    if (next !== current) await el.setAttribute("class", next);
  }

  /** 用真实温度重画 6 小时折线图（沿用负责人 svg 的坐标与配色，只改 d / cx / cy） */
  async function applyChart(r: ModalRefs, hours: HourView[]): Promise<void> {
    if (r.chartPaths.length < 2 || r.chartDots.length < HOUR_COUNT) return;
    const temps = hours.map((h) => h.temperature);
    const valid = temps.filter(
      (t): t is number => typeof t === "number" && Number.isFinite(t),
    );

    const ys: number[] = new Array<number>(HOUR_COUNT).fill(CHART_FLAT_Y);
    if (valid.length > 0) {
      const max = Math.max(...valid);
      const min = Math.min(...valid);
      const span = max - min;
      for (let i = 0; i < HOUR_COUNT; i += 1) {
        const t = temps[i];
        if (typeof t === "number" && Number.isFinite(t)) {
          ys[i] =
            span <= 0.01
              ? CHART_FLAT_Y
              : CHART_TOP_Y + ((max - t) / span) * (CHART_BOTTOM_Y - CHART_TOP_Y);
        }
      }
      // 缺失点借用最近的有效点高度，只用于保持曲线连续（不会写成界面数值）
      for (let i = 0; i < HOUR_COUNT; i += 1) {
        if (temps[i] !== null) continue;
        let left = i - 1;
        while (left >= 0 && temps[left] === null) left -= 1;
        let right = i + 1;
        while (right < HOUR_COUNT && temps[right] === null) right += 1;
        if (left >= 0) ys[i] = ys[left];
        else if (right < HOUR_COUNT) ys[i] = ys[right];
      }
    }

    let line = `M 5 ${ys[0].toFixed(2)} L ${CHART_X[0]} ${ys[0].toFixed(2)}`;
    for (let i = 1; i < HOUR_COUNT; i += 1) {
      const x0 = CHART_X[i - 1];
      const x1 = CHART_X[i];
      const cx1 = x0 + (x1 - x0) / 3;
      const cx2 = x1 - (x1 - x0) / 3;
      line += ` C ${cx1} ${ys[i - 1].toFixed(2)} ${cx2} ${ys[i].toFixed(2)} ${x1} ${ys[i].toFixed(2)}`;
    }
    line += ` L 711 ${ys[HOUR_COUNT - 1].toFixed(2)}`;
    const area = `${line} L 711 ${CHART_BOTTOM} L 5 ${CHART_BOTTOM} Z`;

    await r.chartPaths[0].setAttribute("d", area);
    await r.chartPaths[1].setAttribute("d", line);

    for (let i = 0; i < HOUR_COUNT; i += 1) {
      const dot = r.chartDots[i];
      await dot.setAttribute("cx", String(CHART_X[i]));
      await dot.setAttribute("cy", ys[i].toFixed(2));
      // 没有温度数据的小时不画点（不伪造数据点）
      await dot.setAttribute("r", temps[i] === null ? "0" : "4.7");
    }
  }

  /** 设置页回显：选中态 + 当前位置 / 上次更新 / 数据状态 */
  async function applySettingsUi(r: ModalRefs, view: WeatherView): Promise<void> {
    const s = view.settings;
    r.currentSettings = {
      refreshMinutes: s.refreshMinutes,
      widgetReminders: s.widgetReminders,
    };
    for (const { spec, el } of r.settingButtons) {
      const active =
        spec.setting === "refresh"
          ? Number(spec.value) === s.refreshMinutes
          : (spec.value === "on") === s.widgetReminders;
      if (active) {
        await el.addClass("awu-seg__btn--active");
        await el.setAttribute("aria-pressed", "true");
      } else {
        await el.removeClass("awu-seg__btn--active");
        await el.setAttribute("aria-pressed", "false");
      }
    }
    if (r.settingLocation) await r.settingLocation.setTextContent(s.locationText);
    if (r.settingUpdated) await r.settingUpdated.setTextContent(s.updatedText);
    if (r.settingState) await r.settingState.setTextContent(s.dataStateText);
  }

  async function applyData(r: ModalRefs, view: WeatherView): Promise<void> {
    // ---- 首屏大字报（叠在校园情景左上：天气现象胶囊 / 实时气温 / 最高最低）----
    if (r.headlineTemp) {
      if (view.headline.tempText === "—") {
        await r.headlineTemp.setTextContent("—");
      } else {
        await r.headlineTemp.setInnerHTML(
          `${escapeHtml(view.headline.tempText)}<span class="deg" aria-hidden="true">°</span>`,
        );
      }
      await r.headlineTemp.setAttribute("aria-label", `当前气温 ${view.headline.tempText} 度`);
    }
    if (r.headlinePill) await r.headlinePill.setTextContent(view.headline.pill);
    if (r.headlineRange) await r.headlineRange.setTextContent(view.headline.rangeText);
    // ---- 首屏主卡（降水 + 体感 / 风力 / 空气质量 / 湿度）----
    if (r.mainProb) {
      await r.mainProb.setTextContent(view.mainCard.precipProbText);
      await r.mainProb.setAttribute(
        "aria-label",
        `未来 6 小时降水概率最高 ${view.mainCard.precipProbText}`,
      );
    }
    if (r.mainSum) await r.mainSum.setTextContent(view.mainCard.precipSumText);
    if (r.mainFeels) await r.mainFeels.setTextContent(view.mainCard.feelsText);
    if (r.mainFeelsSub) await r.mainFeelsSub.setTextContent(view.mainCard.feelsSub);
    if (r.mainWind) await r.mainWind.setTextContent(view.mainCard.windText);
    if (r.mainWindSub) await r.mainWindSub.setTextContent(view.mainCard.windSub);
    if (r.mainAir) await r.mainAir.setTextContent(view.mainCard.airText);
    if (r.mainAirSub) await r.mainAirSub.setTextContent(view.mainCard.airSub);
    if (r.mainHumidity) await r.mainHumidity.setTextContent(view.mainCard.humidityText);
    if (r.mainNote) await r.mainNote.setTextContent(view.mainCard.note);
    // ---- 校园情景：只按天气档位与昼夜切换（不重建 DOM） ----
    if (r.scene) {
      await r.scene.setAttribute("data-wx", view.scene.weather);
      await r.scene.setAttribute("data-night", view.scene.night ? "1" : "0");
      // 太阳位置来自真实太阳位置计算（小时角 → 横向，高度角 → 纵向）
      const sun = view.scene.sun;
      if (sun) {
        await r.scene.setAttribute("data-sun", "1");
        if (r.sunEl) {
          await r.sunEl.setStyle("left", `${sun.xPct}%`);
          await r.sunEl.setStyle("top", `${sun.yPct}%`);
        }
      } else {
        await r.scene.setAttribute("data-sun", "0");
      }
    }

    // ---- 今日客观指标（只填数值与档位） ----
    if (r.factHumidity) await r.factHumidity.setTextContent(view.facts.humidityText);
    if (r.factUv) await r.factUv.setTextContent(view.facts.uvText);
    if (r.factUvSub) await r.factUvSub.setTextContent(view.facts.uvSub);
    if (r.factSun) await r.factSun.setTextContent(view.facts.sunText);
    if (r.factCloud) await r.factCloud.setTextContent(view.facts.cloudText);

    // ---- 提醒卡 ----
    if (r.alertCount) await r.alertCount.setTextContent(view.alertCountText);
    if (r.alertText) await r.alertText.setTextContent(view.alertText);
    if (r.alertUse) await r.alertUse.setAttribute("href", alertSymbol(view.alertKind).href);

    // ---- 未来 6 小时 ----
    for (let i = 0; i < HOUR_COUNT; i += 1) {
      const hour = view.hours[i];
      const sym = hourSymbol(hour.icon);
      const tall = sym.tall === true;
      if (r.hourLabels[i]) await r.hourLabels[i].setTextContent(hour.label);
      if (r.hourTemps[i]) {
        await r.hourTemps[i].setTextContent(hour.tempText);
        await setHourTempClass(r.hourTemps[i], tall);
      }
      if (r.hourIcons[i]) await setHourIconClass(r.hourIcons[i], tall);
      if (r.hourSvgs[i]) await r.hourSvgs[i].setAttribute("viewBox", sym.viewBox);
      if (r.hourUses[i]) await r.hourUses[i].setAttribute("href", sym.href);
    }
    await applyChart(r, view.hours);

    // ---- 更多详情（固定顺序：降水 / 温度 / 风力 / 空气质量）----
    const details = [view.detailRain, view.detailTemp, view.detailWind, view.detailAir];
    for (let i = 0; i < details.length; i += 1) {
      if (r.detailSubs[i]) await r.detailSubs[i].setTextContent(details[i]);
    }

    // ---- 底部来源与更新时间 ----
    if (r.sourceText) await r.sourceText.setTextContent(view.sourceText);
    if (r.updatedText) await r.updatedText.setTextContent(view.updatedText);

    // ---- 分页：未来 / 趋势 / 空气（数据变化时整体重绘，无交互元素）----
    const dataChanged = r.revision !== view.revision;
    if (dataChanged) {
      if (r.futurePage) await r.futurePage.setInnerHTML(renderFuturePage(view));
      if (r.trendPage) await r.trendPage.setInnerHTML(renderTrendPage(view));
      if (r.airPage) await r.airPage.setInnerHTML(renderAirPage(view));
    }

    // ---- 设置页回显（设置变化时更新选中态；数据变化时更新「上次更新 / 数据状态」）----
    if (dataChanged || r.settingsKey !== view.settingsKey) {
      await applySettingsUi(r, view);
    }

    r.settingsKey = view.settingsKey;
    r.revision = view.revision;
  }

  async function render(view: WeatherView): Promise<void> {
    const sessionId = currentSessionId(anno);
    if (!refs || refs.sessionId !== sessionId) {
      await buildContent(sessionId);
    }
    if (!refs) return;
    await applyData(refs, view);
  }

  return {
    get isOpen(): boolean {
      return openFlag;
    },

    async open(view: WeatherView): Promise<boolean> {
      const m = ensureModal();
      if (!m) return false;
      try {
        await render(view);
        await m.show();
        openFlag = true;
        anno.logger.info("weather 详情 Modal 已打开");
        return true;
      } catch (error) {
        anno.logger.warn("weather 打开详情 Modal 失败", errorText(error));
        return false;
      }
    },

    async update(view: WeatherView): Promise<void> {
      if (!openFlag) return;
      if (!modal || modal.destroyed) return;
      if (!refs || refs.sessionId !== currentSessionId(anno)) return;
      if (refs.revision === view.revision && refs.settingsKey === view.settingsKey) return;
      try {
        await applyData(refs, view);
      } catch (error) {
        anno.logger.warn("weather 更新详情 Modal 失败", errorText(error));
      }
    },

    handlePageReload(): void {
      // 旧文档里的宿主外壳与容器内容已经随页面销毁，句柄全部作废
      refs = null;
      openFlag = false;
    },

    async destroy(): Promise<void> {
      const current = modal;
      modal = null;
      openFlag = false;
      await disposeRefs();
      if (!current) return;
      try {
        await current.destroy();
      } catch (error) {
        anno.logger.warn("weather 销毁详情 Modal 失败", errorText(error));
      }
    },
  };
}
