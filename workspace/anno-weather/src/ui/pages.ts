/**
 * 详情 Modal 的「未来 / 趋势 / 空气 / 设置」分页：界面结构、样式与 SVG 图表。
 * ---------------------------------------------------------------------------
 * 为什么页面结构放在插件源码里，而不是改 `ui/index.html`：
 *   - `ui/` 是项目负责人提供的正式交付（只读事实来源），本插件不改负责人 HTML/CSS；
 *   - 「今日」页的 HTML/CSS 原样保留（`src/ui/generated.ts`），这里只**追加**其余分页的
 *     DOM 与样式（全部以 `.awu-` 前缀 + `.anno-weather-ui` 作用域，不影响负责人样式）；
 *   - 视觉语言完全沿用「今日」页：同一套配色（#fdfefe 卡片 / #eaeefa 边框 / #eef3fd 渐变块）、
 *     圆角（14 / 11）、阴影（0 5px 16px rgba(65,95,145,.07)）、字号与字重、SVG 图标体系。
 *
 * 页面切换：`expandOwnerHtml()` 把分页插到负责人 HTML 的 `.footer-cap` 之前（同属
 * `.weather-ui` 的纵向 flex 流）。今日页四个 section 与分页容器占据完全相同的高度
 * （18px 上边距 + 696px 内容 = 714px），切换时只切 display，布局不跳动。
 *
 * 数据：所有页面由 `render*Page(view)` 从 WeatherView 生成；缺失值显示「—」，
 * 无数据时显示简洁空状态，绝不伪造曲线 / 数值。
 */

import { escapeHtml, type DayView, type HourView, type WeatherView } from "./view";
import { hourSymbol } from "./icons";

// ---------------------------------------------------------------------------
// 页面切换用的固定元数据
// ---------------------------------------------------------------------------

/** 导航顺序（与负责人 `.tabs` 中五个按钮一致） */
export const PAGE_NAMES: readonly string[] = ["今日", "未来", "趋势", "空气", "设置"];

export interface SettingButtonSpec {
  setting: "refresh" | "reminders";
  value: string;
  selector: string;
}

/** 设置页的可点击控件（选择器与静态标记里的 data-* 一一对应） */
export const SETTING_BUTTONS: readonly SettingButtonSpec[] = [
  { setting: "refresh", value: "10", selector: '[data-setting="refresh"][data-value="10"]' },
  { setting: "refresh", value: "30", selector: '[data-setting="refresh"][data-value="30"]' },
  { setting: "refresh", value: "60", selector: '[data-setting="refresh"][data-value="60"]' },
  { setting: "reminders", value: "on", selector: '[data-setting="reminders"][data-value="on"]' },
  { setting: "reminders", value: "off", selector: '[data-setting="reminders"][data-value="off"]' },
];

// ---------------------------------------------------------------------------
// 样式
// ---------------------------------------------------------------------------

export const PAGES_CSS: string = `
/* ---- 分页（未来 / 趋势 / 空气 / 设置）：复用今日页的配色、圆角、阴影与字号 ---- */
.anno-weather-ui .awu-hidden { display: none !important; }

/* 导航文案统一为两字后，五个标签按 706px 均分（原「空气质量」四字标签 176px 的宽度回填） */
.anno-weather-ui .tab,
.anno-weather-ui .tab--active,
.anno-weather-ui .tab--future,
.anno-weather-ui .tab--trend,
.anno-weather-ui .tab--air,
.anno-weather-ui .tab--setting { width: 141px; }
.anno-weather-ui .tab--future,
.anno-weather-ui .tab--setting { padding-left: 0; }

.anno-weather-ui .awu-defs {
  position: absolute;
  width: 0;
  height: 0;
  overflow: hidden;
  pointer-events: none;
}

/* 分页容器：与今日页四个 section 完全同高（18px 上边距 + 696px = 714px） */
.anno-weather-ui .awu-page {
  display: none;
  flex: 0 0 736px;
  flex-direction: column;
  min-height: 0;
  margin: 10px 18px 0;
}
.anno-weather-ui .awu-page--visible { display: flex; }

.anno-weather-ui .awu-card {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  border: 1px solid #eaeefa;
  border-radius: 14px;
  background: #fdfefe;
  box-shadow: 0 5px 16px rgba(65, 95, 145, 0.07);
}
.anno-weather-ui .awu-card__head {
  display: flex;
  flex: 0 0 60px;
  align-items: center;
  gap: 12px;
  padding: 0 22px;
}
.anno-weather-ui .awu-card__bi {
  color: var(--accent);
  font-size: 21px;
  line-height: 1;
  -webkit-text-stroke: 0.25px currentColor;
}
.anno-weather-ui .awu-card__bi--grad {
  background-image: linear-gradient(150deg, #8de65e 0%, #58cf50 46%, #25ad4b 100%);
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  color: transparent;
  -webkit-text-stroke: 0;
}
.anno-weather-ui .awu-card__svg {
  width: 25px;
  height: 22px;
  color: var(--accent);
}
.anno-weather-ui .awu-card__title {
  margin: 0;
  color: #142343;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.3px;
  line-height: 28px;
}
.anno-weather-ui .awu-card__meta {
  margin-left: auto;
  color: var(--muted);
  font-size: 15.5px;
  font-weight: 400;
  letter-spacing: -0.1px;
  white-space: nowrap;
}

/* 空状态（无数据 / 数据不足） */
.anno-weather-ui .awu-empty {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 18px 24px 30px;
  text-align: center;
}
.anno-weather-ui .awu-empty__art {
  width: 92px;
  height: 75px;
  margin-bottom: 4px;
  opacity: 0.9;
}
.anno-weather-ui .awu-empty__title {
  margin: 0;
  color: #243457;
  font-size: 19px;
  font-weight: 600;
}
.anno-weather-ui .awu-empty__desc {
  margin: 0;
  color: var(--muted);
  font-size: 15.5px;
}
.anno-weather-ui .awu-chart-empty {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  padding: 6px 20px 26px;
  color: var(--muted);
  font-size: 15.5px;
}

/* ---- 未来 ---- */
.anno-weather-ui .awu-future { display: flex; flex: 1 1 auto; flex-direction: column; min-height: 0; }
.anno-weather-ui .awu-future > .awu-card { flex: 1 1 auto; }
.anno-weather-ui .awu-days {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  margin: 0;
  padding: 0 12px 10px;
  list-style: none;
}
.anno-weather-ui .awu-day {
  display: grid;
  flex: 1 1 0;
  min-height: 0;
  max-height: 96px;
  grid-template-columns: 146px 48px minmax(0, 1fr) 96px 242px;
  align-items: center;
  column-gap: 10px;
  padding: 0 12px;
  border-top: 1px solid #eef2fa;
}
.anno-weather-ui .awu-day:first-child { border-top: 0; }
.anno-weather-ui .awu-day--today {
  border-top-color: transparent;
  border-radius: 11px;
  background: linear-gradient(90deg, #f1f7ff 0%, #f8fbff 100%);
}
.anno-weather-ui .awu-day--today + .awu-day { border-top-color: transparent; }
.anno-weather-ui .awu-day__date {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.anno-weather-ui .awu-day__tag {
  display: inline-flex;
  flex: 0 0 46px;
  height: 27px;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  color: var(--ink);
  font-size: 18px;
  font-weight: 600;
  line-height: 1;
}
.anno-weather-ui .awu-day--today .awu-day__tag {
  background: #105ecb;
  box-shadow: 0 3px 8px rgba(35, 111, 238, 0.24);
  color: #fff;
}
.anno-weather-ui .awu-day__md {
  color: #1a294b;
  font-size: 16.5px;
  font-weight: 500;
  letter-spacing: -0.2px;
  white-space: nowrap;
}
.anno-weather-ui .awu-day--today .awu-day__md { color: var(--accent); font-weight: 600; }
.anno-weather-ui .awu-day__icon {
  display: flex;
  width: 48px;
  height: 44px;
  align-items: center;
  justify-content: center;
}
.anno-weather-ui .awu-day__icon svg {
  display: block;
  width: 42px;
  height: 34px;
  overflow: visible;
}
.anno-weather-ui .awu-day__desc {
  overflow: hidden;
  color: #243457;
  font-size: 17px;
  font-weight: 500;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.anno-weather-ui .awu-day__rain {
  color: #46587c;
  font-size: 16px;
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}
.anno-weather-ui .awu-day__temps {
  display: flex;
  align-items: center; justify-content: flex-end; gap: 10px;
  font-variant-numeric: tabular-nums; white-space: nowrap;
}
.anno-weather-ui .awu-day__min, .anno-weather-ui .awu-day__max { width: 48px; font-size: 19px; text-align: center; }
.anno-weather-ui .awu-day__min { color: var(--muted); }
.anno-weather-ui .awu-future__labels { display: flex; justify-content: space-between; width: 242px; margin-right: 2px; }
.anno-weather-ui .awu-future__labels span { width: 48px; text-align: center; }
.anno-weather-ui .awu-day__max { color: var(--ink); font-weight: 600; }
.anno-weather-ui .awu-range { position: relative; width: 126px; height: 8px; background: rgba(122,152,189,.22); border-radius: 4px; }
.anno-weather-ui .awu-range i {
  position: absolute; height: 100%; min-width: 2px; border-radius: inherit;
  background: linear-gradient(90deg, var(--low), #40b3cd 36%, #f3b24a 75%, var(--high));
}

/* ---- 趋势 ---- */
.anno-weather-ui .awu-trend {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}
.anno-weather-ui .awu-trend > .awu-card { flex: 1 1 0; }
.anno-weather-ui .awu-chart {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  padding: 0 16px 8px;
}
.anno-weather-ui .awu-chart__svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.anno-weather-ui .awu-legend {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  color: #46587c;
  font-size: 15px;
  white-space: nowrap;
}
.anno-weather-ui .awu-legend__dot {
  display: inline-block;
  width: 9px;
  height: 9px;
  margin-left: 8px;
  border-radius: 50%;
}
.anno-weather-ui .awu-legend__dot--max { background: var(--high); }
.anno-weather-ui .awu-legend__dot--min { background: var(--low); }
.anno-weather-ui .awu-chart__svg .awu-low { stroke-dasharray: 6 5; }

/* ---- 空气 ---- */
.anno-weather-ui .awu-air {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}
.anno-weather-ui .awu-air__hero { flex: 0 0 212px; padding: 18px 26px 14px; }
.anno-weather-ui .awu-air__top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
}
.anno-weather-ui .awu-air__label { color: #46587c; font-size: 16.5px; font-weight: 500; }
.anno-weather-ui .awu-air__number {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-top: 6px;
}
.anno-weather-ui .awu-air__value {
  color: #192747;
  font-size: 62px;
  font-weight: 700;
  letter-spacing: -1px;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.anno-weather-ui .awu-air__pill {
  display: inline-flex;
  height: 44px;
  align-items: center;
  justify-content: center;
  padding: 0 16px;
  border-radius: 18px;
  font-size: 19px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
}
.anno-weather-ui .awu-air__primary {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 5px;
  padding-top: 6px;
}
.anno-weather-ui .awu-air__primary-label { color: var(--muted); font-size: 15px; }
.anno-weather-ui .awu-air__primary-value {
  color: #1a294b;
  font-size: 19px;
  font-weight: 600;
}
.anno-weather-ui .awu-air__scale {
  position: relative;
  display: flex;
  height: 12px;
  gap: 0;
  margin: 24px 12px 0;
}
.anno-weather-ui .awu-air__seg { flex: 1 1 0; height: 12px; }
.anno-weather-ui .awu-air__seg:first-child { border-radius: 6px 0 0 6px; }
.anno-weather-ui .awu-air__seg--severe { border-radius: 0 6px 6px 0; }
.anno-weather-ui .awu-air__seg--great { background: #7ddc8a; }
.anno-weather-ui .awu-air__seg--good { background: #f2d06b; }
.anno-weather-ui .awu-air__seg--light { background: #f5a55b; }
.anno-weather-ui .awu-air__seg--medium { background: #f07171; }
.anno-weather-ui .awu-air__seg--heavy { background: #b483e0; }
.anno-weather-ui .awu-air__seg--severe { background: #b05a6b; }
.anno-weather-ui .awu-air__marker {
  position: absolute;
  top: -5px;
  width: 4px;
  height: 22px;
  margin-left: -2px;
  border-radius: 2px;
  background: #192747;
  box-shadow: 0 0 0 2.5px #fff;
}
.anno-weather-ui .awu-air__ticks {
  display: flex; justify-content: space-between;
  margin: 10px 12px 0;
  color: var(--muted);
  font-size: 15px;
  font-variant-numeric: tabular-nums;
}
.anno-weather-ui .awu-air__ticks span { display: flex; width: 0; justify-content: center; }
.anno-weather-ui .awu-air__pill--great { background: #e3f7e7; color: #106534; }
.anno-weather-ui .awu-air__pill--good { background: #fbf4d9; color: #705309; }
.anno-weather-ui .awu-air__pill--light { background: #fdeede; color: #884204; }
.anno-weather-ui .awu-air__pill--medium { background: #fde7e7; color: #a83434; }
.anno-weather-ui .awu-air__pill--heavy { background: #f1e8fb; color: #6a3d9c; }
.anno-weather-ui .awu-air__pill--severe { background: #f7e3e8; color: #7d2f3f; }
.anno-weather-ui .awu-air__pill--unknown { background: #eef3fd; color: #46587c; }
.anno-weather-ui .awu-page[data-page="air"] { flex: none; }
.anno-weather-ui .awu-air .awu-air__pollutants { flex: none; display: block; }
.anno-weather-ui .awu-air__pollutants summary { padding: 20px 24px; font-size: 17px; color: var(--ink); cursor: pointer; }
.anno-weather-ui .awu-air__grades { padding: 0 24px; }
.anno-weather-ui .awu-air__grade { display: flex; gap: 14px; align-items: center; height: 66px; font-size: 17px; color: var(--ink); }
.anno-weather-ui .awu-air__grade + .awu-air__grade { border-top: 1px solid rgba(126,151,187,.26); }
.anno-weather-ui .awu-air__grade i { width: 12px; height: 12px; border-radius: 50%; }
.anno-weather-ui .awu-air__grade b { font-size: 14px; color: var(--accent); }
.anno-weather-ui .awu-air__grade span { margin-left: auto; font-variant-numeric: tabular-nums; color: var(--muted); }
.anno-weather-ui .awu-air__grid {
  display: grid;
  flex: 1 1 auto;
  min-height: 0;
  grid-template-columns: repeat(3, 1fr);
  grid-template-rows: repeat(2, 1fr);
  gap: 0;
  padding: 4px 22px 22px;
}
.anno-weather-ui .awu-pollutant {
  display: flex; flex-direction: column; justify-content: center;
  gap: 6px; padding: 16px 24px;
}
.anno-weather-ui .awu-pollutant:not(:nth-child(3n+1)) { border-left: 1px solid rgba(126,151,187,.28); }
.anno-weather-ui .awu-pollutant:nth-child(n+4) { border-top: 1px solid rgba(126,151,187,.28); }
.anno-weather-ui .awu-pollutant__name {
  color: #46587c;
  font-size: 16.5px;
  font-weight: 500;
}
.anno-weather-ui .awu-pollutant__value {
  color: #1a294b;
  font-size: 34px;
  font-weight: 700;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
}
.anno-weather-ui .awu-pollutant__value--none { color: var(--muted); font-size: 24px; font-weight: 600; }
.anno-weather-ui .awu-pollutant__caption { color: var(--muted); font-size: 15px; }
.anno-weather-ui .awu-air__note {
  margin: 0;
  padding: 0 24px 22px;
  color: var(--muted);
  font-size: 14.5px;
  line-height: 20px;
}

.anno-weather-ui .awu-about__nav {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  min-height: 44px; padding: 0 12px; border: 0; border-radius: 12px;
  font: inherit; font-size: 16px; font-weight: 600; color: var(--accent); background: transparent; cursor: pointer;
}
.anno-weather-ui .awu-about__nav span { font: 24px/1 Arial, sans-serif; }
.anno-weather-ui .awu-about__open { margin-left: auto; margin-right: -8px; }
.anno-weather-ui .awu-about__nav:hover, .anno-weather-ui .awu-about summary:hover { background: rgba(96,156,224,.13); }
.anno-weather-ui .awu-page.awu-about { flex: none; gap: 12px; color: var(--ink); }
.anno-weather-ui .awu-about .awu-card { flex: none; }
.anno-weather-ui .awu-about__header { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; }
.anno-weather-ui .awu-about__back { justify-self: start; }
.anno-weather-ui .awu-about h2, .anno-weather-ui .awu-about h3, .anno-weather-ui .awu-about p { margin: 0; }
.anno-weather-ui .awu-about h2 { font-size: 22px; }
.anno-weather-ui .awu-about h3 { font-size: 18px; line-height: 26px; }
.anno-weather-ui .awu-about p { color: var(--muted); font-size: 16px; line-height: 25px; }
.anno-weather-ui .awu-about__notice { padding: 19px 24px; gap: 9px; }
.anno-weather-ui .awu-about__notice h3 { border-left: 4px solid #e9982d; padding-left: 10px; }
.anno-weather-ui .awu-about__notice strong { font-size: 17px; line-height: 27px; }
.anno-weather-ui .awu-about .awu-about__credits { display: grid; grid-template-columns: 3fr 2fr; padding: 20px 24px; }
.anno-weather-ui .awu-about__credits h3 { color: var(--accent); font-size: 15px; }
.anno-weather-ui .awu-about__credits strong { display: block; font-size: 25px; line-height: 38px; margin-bottom: 5px; }
.anno-weather-ui .awu-about__credits div + div { padding-left: 32px; border-left: 1px solid rgba(126,151,187,.32); }
.anno-weather-ui .awu-about details + details { border-top: 1px solid rgba(126,151,187,.25); }
.anno-weather-ui .awu-about summary { display: flex; align-items: center; justify-content: space-between; cursor: pointer; padding: 0 24px; min-height: 55px; font-size: 16px; font-weight: 500; }
.anno-weather-ui .awu-about summary::after { content: ""; width: 8px; height: 8px; border: solid var(--muted); border-width: 0 2px 2px 0; transform: rotate(45deg); }
.anno-weather-ui .awu-about details[open] summary::after { transform: rotate(225deg); }
.anno-weather-ui .awu-about details p { padding: 0 48px 18px 24px; }

/* ---- 设置 ---- */
.anno-weather-ui .awu-setting {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}
.anno-weather-ui .awu-setting__card--main { flex: 0 0 auto; }
.anno-weather-ui .awu-setting__card--about {
  flex: 1 1 auto;
  min-height: 0;
}
.anno-weather-ui .awu-setting__rows {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  padding: 0 14px 12px;
}
.anno-weather-ui .awu-setting__row {
  display: flex;
  flex: 1 1 0;
  min-height: 82px;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  padding: 10px 10px;
  border-top: 1px solid #eef2fa;
}
.anno-weather-ui .awu-setting__row:first-child { border-top: 0; }
.anno-weather-ui .awu-setting__row--plain { min-height: 52px; }
.anno-weather-ui .awu-setting__label { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.anno-weather-ui .awu-setting__name {
  color: #1a294b;
  font-size: 18px;
  font-weight: 600;
  white-space: nowrap;
}
.anno-weather-ui .awu-setting__desc {
  color: var(--muted);
  font-size: 15px;
  line-height: 20px;
}
.anno-weather-ui .awu-setting__value {
  color: #243457;
  font-size: 16.5px;
  font-weight: 500;
  white-space: nowrap;
}
.anno-weather-ui .awu-seg {
  display: flex;
  flex: 0 0 auto;
  gap: 3px;
  padding: 3px;
  border-radius: 12px;
  background: #eef3fd;
}
.anno-weather-ui .awu-seg__btn {
  height: 44px;
  padding: 0 16px;
  border-radius: 9px;
  color: #46587c;
  font-size: 15.5px;
  font-weight: 500;
  line-height: 36px;
  white-space: nowrap;
  cursor: pointer;
  transition: color 140ms ease, background-color 140ms ease;
}
.anno-weather-ui .awu-seg__btn:not(.awu-seg__btn--active):hover { color: #2e4978; }
.anno-weather-ui .awu-seg__btn:focus-visible {
  outline: 2px solid #2a70e9;
  outline-offset: 2px;
}
.anno-weather-ui .awu-seg__btn--active {
  background: #105ecb;
  box-shadow: 0 3px 8px rgba(35, 111, 238, 0.24);
  color: #fff;
  font-weight: 600;
}
.anno-weather-ui .awu-setting__note {
  margin: 0;
  padding: 0 24px;
  color: var(--muted);
  font-size: 14.5px;
  line-height: 20px;
}
`;

// ---------------------------------------------------------------------------
// 静态标记：隐藏的渐变定义 + 四个分页容器（设置页为静态控件，其余由数据渲染）
// ---------------------------------------------------------------------------

const PAGES_DEFS_HTML =
  '<svg class="awu-defs" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">' +
  "<defs>" +
  '<linearGradient id="awuAreaGrad" x1="0%" y1="0%" x2="0%" y2="100%">' +
  '<stop offset="0%" stop-color="var(--low)" stop-opacity=".24"/>' +
  '<stop offset="100%" stop-color="var(--low)" stop-opacity=".015"/>' +
  "</linearGradient>" +
  '<linearGradient id="awuBarGrad" x1="0%" y1="0%" x2="0%" y2="100%">' +
  '<stop offset="0%" stop-color="var(--low)" stop-opacity=".82"/>' +
  '<stop offset="100%" stop-color="var(--low)"/>' +
  "</linearGradient>" +
  "</defs>" +
  "</svg>";

const SETTING_PAGE_HTML =
  '<section class="awu-page" data-page="setting">' +
  '<div class="awu-setting">' +
  '<div class="awu-card awu-setting__card awu-setting__card--main">' +
  '<div class="awu-card__head">' +
  '<i class="bi bi-gear-fill awu-card__bi" aria-hidden="true"></i>' +
  '<h2 class="awu-card__title">常规设置</h2>' +
  '<button type="button" class="awu-about__nav awu-about__open">关于 <span aria-hidden="true">›</span></button>' +
  "</div>" +
  '<div class="awu-setting__rows">' +
  '<div class="awu-setting__row">' +
  '<span class="awu-setting__label">' +
  '<span class="awu-setting__name">天气更新间隔</span>' +
  '<span class="awu-setting__desc">按所选间隔自动刷新天气</span>' +
  "</span>" +
  '<span class="awu-seg" role="group" aria-label="天气更新间隔">' +
  '<button class="awu-seg__btn" type="button" data-setting="refresh" data-value="10">10 分钟</button>' +
  '<button class="awu-seg__btn" type="button" data-setting="refresh" data-value="30">30 分钟</button>' +
  '<button class="awu-seg__btn" type="button" data-setting="refresh" data-value="60">60 分钟</button>' +
  "</span>" +
  "</div>" +
  '<div class="awu-setting__row">' +
  '<span class="awu-setting__label">' +
  '<span class="awu-setting__name">浮窗天气提醒</span>' +
  '<span class="awu-setting__desc">在气温与冷暖、降雨提示之间轮播</span>' +
  "</span>" +
  '<span class="awu-seg" role="group" aria-label="浮窗天气提醒">' +
  '<button class="awu-seg__btn" type="button" data-setting="reminders" data-value="on">开启</button>' +
  '<button class="awu-seg__btn" type="button" data-setting="reminders" data-value="off">关闭</button>' +
  "</span>" +
  "</div>" +
  "</div>" +
  "</div>" +
  '<div class="awu-card awu-setting__card awu-setting__card--about">' +
  '<div class="awu-card__head">' +
  '<i class="bi bi-info-circle awu-card__bi" aria-hidden="true"></i>' +
  '<h2 class="awu-card__title">当前信息</h2>' +
  "</div>" +
  '<div class="awu-setting__rows">' +
  '<div class="awu-setting__row awu-setting__row--plain">' +
  '<span class="awu-setting__name">当前位置</span>' +
  '<span class="awu-setting__value awu-setting__location">—</span>' +
  "</div>" +
  '<div class="awu-setting__row awu-setting__row--plain">' +
  '<span class="awu-setting__name">数据来源</span>' +
  '<span class="awu-setting__value">Open-Meteo</span>' +
  "</div>" +
  '<div class="awu-setting__row awu-setting__row--plain">' +
  '<span class="awu-setting__name">上次更新</span>' +
  '<span class="awu-setting__value awu-setting__updated">—</span>' +
  "</div>" +
  '<div class="awu-setting__row awu-setting__row--plain">' +
  '<span class="awu-setting__name">数据状态</span>' +
  '<span class="awu-setting__value awu-setting__state">—</span>' +
  "</div>" +
  '<div class="awu-setting__row awu-setting__row--plain">' +
  '<span class="awu-setting__name">气象预警</span>' +
  '<span class="awu-setting__value awu-setting__alarm">—</span>' +
  "</div>" +
  "</div>" +
  "</div>" +
  '<p class="awu-setting__attribution"></p>' +
  '<p class="awu-setting__note">更改立即生效，设置保存在本机。</p>' +
  "</div>" +
  "</section>";

const ABOUT_PAGE_HTML = `
<section class="awu-page awu-about" data-page="about" aria-label="关于">
  <header class="awu-about__header">
    <button type="button" class="awu-about__nav awu-about__back"><span aria-hidden="true">‹</span> 返回设置</button>
    <h2>关于</h2>
  </header>
  <section class="awu-card awu-about__notice">
    <h3>免责声明</h3>
    <p>本插件由学生开发，仅供参考，不代表学校或气象机构。<br>天气预报可能有误差，预警转发可能有延迟。</p>
    <strong>停课、集会、运动会和户外活动安排，请以学校通知为准。<br>气象预警请以气象台最新发布为准。</strong>
    <p>请勿将插件截图作为正式通知转发。</p>
  </section>
  <section class="awu-card awu-about__credits">
    <div><h3>开发者</h3><strong>薯条切片</strong>
      <p>一根在学校被大雨淋怕了的薯条</p>
      <p>抖音、小红书、微信等平台同名</p>
    </div>
    <div><h3>审核</h3><strong>TheFlashStar</strong></div>
  </section>
  <div class="awu-card awu-about__notes">
    <details><summary>天气与预警数据来源</summary><p>天气预报来自 Open-Meteo。预警来自和风天气，可直接获取或通过公告栏公共镜像转发。镜像仅覆盖部分地区。</p></details>
    <details><summary>降水概率和雨量有什么区别？</summary><p>概率表示下雨或下雪的可能性，雨量表示预计会下多少雨。概率高，不一定雨大。</p></details>
    <details><summary>为什么预报和实际天气会有差异？</summary><p>预报覆盖一定范围，附近各处的天气可能不同。局地雷阵雨的时间和位置尤其容易变化。</p></details>
    <details><summary>图表与数据状态</summary><p>今日页的柱高表示每小时的降水概率，高亮表示这六个时段中的最高值。趋势页的降水柱表示每天的最高概率。“—”表示缺少数据，缓存数据来自上次成功更新。</p></details>
  </div>
</section>`;

export const PAGES_MARKUP: string =
  PAGES_DEFS_HTML +
  '<section class="awu-page" data-page="future"></section>' +
  '<section class="awu-page" data-page="trend"></section>' +
  '<section class="awu-page" data-page="air"></section>' +
  SETTING_PAGE_HTML + ABOUT_PAGE_HTML;

const FOOTER_CAP_MARKER = '<div class="footer-cap"';
const TOPBAR_END_MARKER = "</header>";
const SCROLL_OPEN = '<div class="awu-scroll" tabindex="0" role="region" aria-label="天气详情"><div class="awu-scroll__inner">';
const SCROLL_CLOSE = "</div></div>";

/**
 * 把分页标记插入负责人 HTML，并把「页面主体」包进独立滚动容器（不改负责人节点与样式）：
 *
 *   main.weather-ui（flex 纵向）
 *     ├─ header.topbar            导航区：固定在滚动区之外，始终可见
 *     ├─ .awu-scroll              唯一的纵向滚动容器（flex:1 + min-height:0 + overflow-y:auto）
 *     │    └─ .awu-scroll__inner  固定 749px 宽（保持负责人原始画布宽度，不被滚动条挤压）
 *     │         ├─ 今日页四个 section（.hero/.alert/.hourly/.details）
 *     │         └─ 未来 / 趋势 / 空气 / 设置 分页（.awu-page）
 *     ├─ .footer-cap
 *     └─ footer.footer            底部信息条：同样留在滚动区之外
 *
 * 分页标记放在 `.footer-cap` 之前（滚动区内的末尾），与负责人原本的纵向顺序一致。
 */
export function expandOwnerHtml(ownerHtml: string): string {
  const footerIndex = ownerHtml.indexOf(FOOTER_CAP_MARKER);
  const mainEnd = ownerHtml.lastIndexOf("</main>");
  const closeIndex = footerIndex >= 0 ? footerIndex : mainEnd;
  if (closeIndex < 0) return ownerHtml + PAGES_MARKUP;

  const headerEnd = ownerHtml.indexOf(TOPBAR_END_MARKER);
  if (headerEnd >= 0 && headerEnd < closeIndex) {
    const afterHeader = headerEnd + TOPBAR_END_MARKER.length;
    return (
      ownerHtml.slice(0, afterHeader) +
      SCROLL_OPEN +
      ownerHtml.slice(afterHeader, closeIndex) +
      PAGES_MARKUP +
      SCROLL_CLOSE +
      ownerHtml.slice(closeIndex)
    );
  }
  // 负责人 HTML 结构变化（找不到 </header>）时兜底：整段 main 内容进滚动容器
  return (
    ownerHtml.slice(0, closeIndex) +
    SCROLL_OPEN +
    PAGES_MARKUP +
    SCROLL_CLOSE +
    ownerHtml.slice(closeIndex)
  );
}

// ---------------------------------------------------------------------------
// 空状态
// ---------------------------------------------------------------------------

function emptyState(title: string, desc: string): string {
  return (
    '<div class="awu-empty">' +
    '<svg class="awu-empty__art" viewBox="0 0 160 130" aria-hidden="true"><use href="#wx-hero-unknown"/></svg>' +
    `<p class="awu-empty__title">${escapeHtml(title)}</p>` +
    `<p class="awu-empty__desc">${escapeHtml(desc)}</p>` +
    "</div>"
  );
}

// ---------------------------------------------------------------------------
// 未来
// ---------------------------------------------------------------------------

function futureRow(day: DayView, low: number, high: number): string {
  const min = finiteOrNull(day.min);
  const max = finiteOrNull(day.max);
  let range = "";
  if (min !== null && max !== null && max >= min) {
    const left = high === low ? 50 : (min - low) * 100 / (high - low);
    const width = high === low ? 0 : (max - min) * 100 / (high - low);
    range = `<i style="left:${left}%;width:${width}%"></i>`;
  }
  const sym = hourSymbol(day.icon);
  return (
    `<li class="awu-day${day.isToday ? " awu-day--today" : ""}">` +
    '<span class="awu-day__date">' +
    `<span class="awu-day__tag">${escapeHtml(day.tagText)}</span>` +
    `<span class="awu-day__md">${escapeHtml(day.dateText)}</span>` +
    "</span>" +
    '<span class="awu-day__icon">' +
    `<svg viewBox="${sym.viewBox}" aria-hidden="true"><use href="${sym.href}"/></svg>` +
    "</span>" +
    `<span class="awu-day__desc">${escapeHtml(day.text)}</span>` +
    `<span class="awu-day__rain">${escapeHtml(day.precipText)}</span>` +
    '<span class="awu-day__temps">' +
    `<span class="awu-day__min">${escapeHtml(day.minText)}</span>` +
    `<span class="awu-range" aria-hidden="true">${range}</span>` +
    `<span class="awu-day__max">${escapeHtml(day.maxText)}</span>` +
    "</span>" +
    "</li>"
  );
}

export function renderFuturePage(view: WeatherView): string {
  const days = view.days;
  if (days.length === 0) {
    return (
      '<div class="awu-future">' +
      '<div class="awu-card">' +
      '<div class="awu-card__head">' +
      '<svg class="awu-card__svg" viewBox="0 0 26 24" aria-hidden="true"><use href="#u-calendar"/></svg>' +
      '<h2 class="awu-card__title">未来天气预报</h2>' +
      "</div>" +
      emptyState("暂无预报数据", view.emptyText) +
      "</div>" +
      "</div>"
    );
  }
  const temps = days.flatMap(day => [day.min, day.max]).filter((v): v is number => finiteOrNull(v) !== null);
  const low = Math.min(...temps);
  const high = Math.max(...temps);
  const rows = days.map(day => futureRow(day, low, high)).join("");
  return (
    '<div class="awu-future">' +
    '<div class="awu-card">' +
    '<div class="awu-card__head">' +
    '<svg class="awu-card__svg" viewBox="0 0 26 24" aria-hidden="true"><use href="#u-calendar"/></svg>' +
    `<h2 class="awu-card__title">未来 ${days.length} 天</h2>` +
    '<span class="awu-card__meta awu-future__labels"><span>最低</span><span>最高</span></span>' +
    "</div>" +
    `<ul class="awu-days">${rows}</ul>` +
    "</div>" +
    "</div>"
  );
}

// ---------------------------------------------------------------------------
// 趋势（SVG 图表：只画真实数据点；数据不足给空状态）
// ---------------------------------------------------------------------------

const CHART_W = 640;
const CHART_H = 156;
/** 图表纵向留白：上方给数值标签，下方给横轴标签 */
const CHART_TOP = 24;
const CHART_BOTTOM = 44;
const CHART_PLOT_BOTTOM = CHART_H - CHART_BOTTOM;
/** 首尾数据点与绘图区左右边界的内缩（避免点上的数值标签压到纵轴刻度） */
const CHART_SIDE_INSET = 14;

interface ChartPoint {
  index: number;
  value: number;
}

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function segmentsOf(points: ChartPoint[]): ChartPoint[][] {
  const segments: ChartPoint[][] = [];
  let current: ChartPoint[] = [];
  let lastIndex = Number.NaN;
  for (const point of points) {
    if (Number.isFinite(lastIndex) && point.index !== lastIndex + 1) {
      if (current.length > 0) segments.push(current);
      current = [];
    }
    current.push(point);
    lastIndex = point.index;
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

function smoothPath(pts: ChartPoint[], xOf: (i: number) => number, yOf: (v: number) => number): string {
  let d = `M ${xOf(pts[0].index).toFixed(1)} ${yOf(pts[0].value).toFixed(1)}`;
  for (let k = 1; k < pts.length; k += 1) {
    const x0 = xOf(pts[k - 1].index);
    const y0 = yOf(pts[k - 1].value);
    const x1 = xOf(pts[k].index);
    const y1 = yOf(pts[k].value);
    const cx1 = x0 + (x1 - x0) / 3;
    const cx2 = x1 - (x1 - x0) / 3;
    d +=
      ` C ${cx1.toFixed(1)} ${y0.toFixed(1)} ${cx2.toFixed(1)} ${y1.toFixed(1)}` +
      ` ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  return d;
}

function gridLines(ys: number[], x0: number, x1: number): string {
  return ys
    .map(
      (y) =>
        `<line x1="${x0}" y1="${y.toFixed(1)}" x2="${x1}" y2="${y.toFixed(1)}" stroke="#edf2fb" stroke-width="1"/>`,
    )
    .join("");
}

/** 数值标签（点上的数据）：四舍五入到整数 */
function roundLabel(value: number): string {
  return `${Math.round(value)}°`;
}

/** 纵轴刻度标签：跨度小时保留 1 位小数，避免多行刻度重复（如 13°/13°/12°） */
function axisLabel(value: number, span: number): string {
  return span >= 2 && Number.isInteger(value) ? `${Math.round(value)}°` : `${value.toFixed(1)}°`;
}

/** 纵轴刻度：跨度 < 2 时只有上下两条线（不挤占绘图区） */
function axisTicks(
  scaleMin: number,
  scaleMax: number,
  yOf: (v: number) => number,
  left: number,
  span: number,
): string {
  const values = span < 2 ? [scaleMax, scaleMin] : [scaleMax, (scaleMax + scaleMin) / 2, scaleMin];
  return values
    .map(
      (v) =>
        `<text x="${left - 10}" y="${(yOf(v) + 4).toFixed(1)}">${axisLabel(v, span)}</text>`,
    )
    .join("");
}

/** 逐小时温度趋势（6 个点，对应「未来 6 小时」） */
function hourlyTempChart(hours: HourView[]): string {
  const points: ChartPoint[] = [];
  for (let i = 0; i < hours.length; i += 1) {
    const value = finiteOrNull(hours[i].temperature);
    if (value !== null) points.push({ index: i, value });
  }
  if (points.length < 2) return '<div class="awu-chart-empty">数据不足，暂无法绘制趋势</div>';

  const left = 80;
  const right = 30;
  const n = hours.length;
  const xOf = (i: number): number =>
    left +
    CHART_SIDE_INSET +
    (n <= 1 ? 0 : (i / (n - 1)) * (CHART_W - left - right - CHART_SIDE_INSET * 2));
  const values = points.map((p) => p.value);
  const dataMin = Math.min(...values);
  const dataMax = Math.max(...values);
  const span = dataMax - dataMin;
  const scaleMin = span < 1 ? dataMin - 0.5 : dataMin;
  const scaleMax = span < 1 ? dataMax + 0.5 : dataMax;
  const yOf = (v: number): number =>
    CHART_TOP + ((scaleMax - v) / (scaleMax - scaleMin)) * (CHART_PLOT_BOTTOM - CHART_TOP);
  const baseline = CHART_PLOT_BOTTOM + 4;

  const segments = segmentsOf(points);
  const charts: string[] = [];
  let area = "";
  if (segments.length === 1 && segments[0].length === points.length && points.length > 1) {
    const d = smoothPath(points, xOf, yOf);
    area =
      `<path d="${d} L ${xOf(points[points.length - 1].index).toFixed(1)} ${baseline.toFixed(1)}` +
      ` L ${xOf(points[0].index).toFixed(1)} ${baseline.toFixed(1)} Z" fill="url(#awuAreaGrad)"/>`;
  }
  for (const segment of segments) {
    if (segment.length === 1) continue;
    charts.push(
      `<path d="${smoothPath(segment, xOf, yOf)}" fill="none" stroke="var(--low)" stroke-width="2.4" stroke-linecap="round"/>`,
    );
  }

  const dots = points
    .map(
      (p) =>
        `<circle cx="${xOf(p.index).toFixed(1)}" cy="${yOf(p.value).toFixed(1)}" r="4.2" fill="var(--low)" stroke="#f8fbff" stroke-width="1.4"/>`,
    )
    .join("");
  const valueLabels = points
    .map((p) => {
      const y = yOf(p.value);
      const ly = y - 11 < 12 ? y + 20 : y - 11;
      return `<text x="${xOf(p.index).toFixed(1)}" y="${ly.toFixed(1)}">${roundLabel(p.value)}</text>`;
    })
    .join("");
  const xLabels = hours
    .map(
      (hour, i) =>
        `<text x="${xOf(i).toFixed(1)}" y="${CHART_H - 8}">${escapeHtml(hour.label)}</text>`,
    )
    .join("");
  const gridYs = span < 2 ? [yOf(scaleMax), yOf(scaleMin)] : [yOf(scaleMax), yOf((scaleMax + scaleMin) / 2), yOf(scaleMin)];

  return (
    `<svg class="awu-chart__svg" viewBox="0 0 ${CHART_W} ${CHART_H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="逐小时温度趋势，${escapeHtml(hours.map(h => h.label + (h.temperature === null ? "缺测" : roundLabel(h.temperature))).join("，"))}">` +
    gridLines(gridYs, left, CHART_W - right) +
    area +
    charts.join("") +
    `<g fill="var(--low)" stroke="#f8fbff" stroke-width="1.4">${dots}</g>` +
    `<g class="awu-line-labels" font-size="16" font-weight="600" text-anchor="middle">${valueLabels}</g>` +
    `<g font-size="14" text-anchor="middle">${xLabels}</g>` +
    `<g font-size="13" text-anchor="end">${axisTicks(scaleMin, scaleMax, yOf, left, span)}</g>` +
    "</svg>"
  );
}

/** 未来几日最高 / 最低温度趋势（每日两点） */
function dailyTempChart(days: DayView[]): string {
  const n = days.length;
  const maxPoints: ChartPoint[] = [];
  const minPoints: ChartPoint[] = [];
  for (let i = 0; i < n; i += 1) {
    const max = finiteOrNull(days[i].max);
    const min = finiteOrNull(days[i].min);
    if (max !== null) maxPoints.push({ index: i, value: max });
    if (min !== null) minPoints.push({ index: i, value: min });
  }
  const all = [...maxPoints, ...minPoints].map((p) => p.value);
  if (n === 0 || maxPoints.length + minPoints.length < 2 || all.length === 0) {
    return '<div class="awu-chart-empty">暂无每日温度数据</div>';
  }

  const left = 80;
  const right = 30;
  const xOf = (i: number): number =>
    left +
    CHART_SIDE_INSET +
    (n <= 1 ? 0 : (i / (n - 1)) * (CHART_W - left - right - CHART_SIDE_INSET * 2));
  const dataMin = Math.min(...all);
  const dataMax = Math.max(...all);
  const span = dataMax - dataMin;
  const scaleMin = span < 1 ? dataMin - 0.5 : dataMin;
  const scaleMax = span < 1 ? dataMax + 0.5 : dataMax;
  const yOf = (v: number): number =>
    CHART_TOP + ((scaleMax - v) / (scaleMax - scaleMin)) * (CHART_PLOT_BOTTOM - CHART_TOP);

  const line = (points: ChartPoint[], color: string): string =>
    segmentsOf(points)
      .filter((segment) => segment.length > 1)
      .map(
        (segment) =>
          `<path d="${smoothPath(segment, xOf, yOf)}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round"/>`,
      )
      .join("");
  const dots = (points: ChartPoint[], color: string): string =>
    points
      .map(
        (p) =>
          `<circle cx="${xOf(p.index).toFixed(1)}" cy="${yOf(p.value).toFixed(1)}" r="4" fill="${color}" stroke="#f8fbff" stroke-width="1.4"/>`,
      )
      .join("");
  const maxLabels = maxPoints
    .map((p) => {
      const y = yOf(p.value);
      const ly = y - 9 < 13 ? y + 18 : y - 9;
      return `<text x="${xOf(p.index).toFixed(1)}" y="${ly.toFixed(1)}">${roundLabel(p.value)}</text>`;
    })
    .join("");
  // 最低温标签在点下方（绘图区底部到横轴标签之间留了足够空位，不会压到「今天/明天」）
  const minLabels = minPoints
    .map(
      (p) =>
        `<text x="${xOf(p.index).toFixed(1)}" y="${(yOf(p.value) + 16).toFixed(1)}" font-size="14">${roundLabel(p.value)}</text>`,
    )
    .join("");
  const xLabels = days
    .map(
      (day, i) =>
        `<text x="${xOf(i).toFixed(1)}" y="${CHART_H - 8}">${escapeHtml(day.tagText)}</text>`,
    )
    .join("");
  const gridYs = span < 2 ? [yOf(scaleMax), yOf(scaleMin)] : [yOf(scaleMax), yOf((scaleMax + scaleMin) / 2), yOf(scaleMin)];

  return (
    `<svg class="awu-chart__svg" viewBox="0 0 ${CHART_W} ${CHART_H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="未来 ${n} 日气温趋势，${escapeHtml(days.map(d => d.tagText + d.minText + "至" + d.maxText).join("，"))}">` +
    gridLines(gridYs, left, CHART_W - right) +
    line(maxPoints, "var(--high)") +
    `<g class="awu-low">${line(minPoints, "var(--low)")}</g>` +
    `<g font-size="14" font-weight="600" class="awu-line-labels" text-anchor="middle">${maxLabels}${minLabels}</g>` +
    `<g>${dots(maxPoints, "var(--high)")}${dots(minPoints, "var(--low)")}</g>` +
    `<g font-size="14" text-anchor="middle">${xLabels}</g>` +
    `<g font-size="13" text-anchor="end">${axisTicks(scaleMin, scaleMax, yOf, left, span)}</g>` +
    "</svg>"
  );
}

/** 每日降水概率最大值（柱状；纵轴取 50% 或 100% 的整齐刻度） */
function dailyPrecipChart(days: DayView[]): string {
  const n = days.length;
  const probs = days.map((day) => finiteOrNull(day.precipProbability));
  if (n === 0 || probs.every((p) => p === null)) {
    return '<div class="awu-chart-empty">暂无降水概率数据</div>';
  }
  const left = 80;
  const right = 30;
  const top = CHART_TOP;
  const slot = (CHART_W - left - right - CHART_SIDE_INSET * 2) / Math.max(1, n - 1);
  const barW = Math.min(42, Math.max(18, slot * 0.46));
  const maxProb = Math.max(0, ...probs.map((p) => (p === null ? 0 : p)));
  const scaleMax = maxProb <= 50 ? 50 : 100;
  const yOf = (prob: number): number =>
    CHART_PLOT_BOTTOM - (Math.max(0, Math.min(scaleMax, prob)) / scaleMax) * (CHART_PLOT_BOTTOM - top);
  const bars: string[] = [];
  const valueLabels: string[] = [];
  const xLabels: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const cx = left + CHART_SIDE_INSET + slot * i;
    const prob = probs[i];
    if (prob !== null) {
      const y = yOf(prob);
      const height = CHART_PLOT_BOTTOM - y;
      bars.push(
        `<rect x="${(cx - barW / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${height.toFixed(1)}" rx="6" fill="url(#awuBarGrad)"/>`,
      );
      valueLabels.push(
        `<text x="${cx.toFixed(1)}" y="${(y - 8).toFixed(1)}">${Math.round(prob)}%</text>`,
      );
    }
    xLabels.push(
      `<text x="${cx.toFixed(1)}" y="${CHART_H - 8}">${escapeHtml(days[i].tagText)}</text>`,
    );
  }
  const ticks = [scaleMax, scaleMax / 2]
    .map(
      (value) =>
        `<text x="${left - 10}" y="${(yOf(value) + 4).toFixed(1)}">${Math.round(value)}%</text>`,
    )
    .join("");
  return (
    `<svg class="awu-chart__svg" viewBox="0 0 ${CHART_W} ${CHART_H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="每日降水概率趋势，${escapeHtml(days.map(d => d.tagText + d.precipText).join("，"))}">` +
    gridLines([yOf(scaleMax), yOf(scaleMax / 2), CHART_PLOT_BOTTOM], left, CHART_W - right) +
    bars.join("") +
    `<g font-size="14" font-weight="600" fill="#24365c" class="awu-bar-labels" text-anchor="middle">${valueLabels.join("")}</g>` +
    `<g font-size="14" text-anchor="middle">${xLabels.join("")}</g>` +
    `<g font-size="13" text-anchor="end">${ticks}</g>` +
    "</svg>"
  );
}

export function renderTrendPage(view: WeatherView): string {
  const hasHourly = view.hours.some((hour) => finiteOrNull(hour.temperature) !== null);
  const hasDaily = view.days.length > 0;
  if (!hasHourly && !hasDaily) {
    return (
      '<div class="awu-trend">' +
      '<div class="awu-card">' +
      '<div class="awu-card__head">' +
      '<i class="bi bi-bar-chart-fill awu-card__bi" aria-hidden="true"></i>' +
      '<h2 class="awu-card__title">天气趋势</h2>' +
      "</div>" +
      emptyState("暂无趋势数据", view.emptyText) +
      "</div>" +
      "</div>"
    );
  }
  const hourlyCard =
    '<div class="awu-card">' +
    '<div class="awu-card__head">' +
    '<i class="bi bi-clock awu-card__bi" aria-hidden="true"></i>' +
    '<h2 class="awu-card__title">逐小时温度趋势</h2>' +
    '<span class="awu-card__meta">未来 6 小时</span>' +
    "</div>" +
    `<div class="awu-chart">${hourlyTempChart(view.hours)}</div>` +
    "</div>";
  const dailyCard =
    '<div class="awu-card">' +
    '<div class="awu-card__head">' +
    '<i class="bi bi-bar-chart-fill awu-card__bi" aria-hidden="true"></i>' +
    '<h2 class="awu-card__title">未来每日气温趋势</h2>' +
    '<span class="awu-legend">' +
    '<i class="awu-legend__dot awu-legend__dot--max"></i>最高' +
    '<i class="awu-legend__dot awu-legend__dot--min"></i>最低' +
    "</span>" +
    "</div>" +
    `<div class="awu-chart">${dailyTempChart(view.days)}</div>` +
    "</div>";
  const precipCard =
    '<div class="awu-card">' +
    '<div class="awu-card__head">' +
    '<i class="bi bi-droplet-fill awu-card__bi" aria-hidden="true"></i>' +
    '<h2 class="awu-card__title">每日降水概率趋势</h2>' +
    '<span class="awu-card__meta">降水概率最大值</span>' +
    "</div>" +
    `<div class="awu-chart">${dailyPrecipChart(view.days)}</div>` +
    "</div>";
  return `<div class="awu-trend">${hourlyCard}${dailyCard}${precipCard}</div>`;
}

// ---------------------------------------------------------------------------
// 空气
// ---------------------------------------------------------------------------

const AQI_SCALE_BOUNDS = [0, 50, 100, 150, 200, 300, 500];
const AQI_SCALE_CLASSES = ["great", "good", "light", "medium", "heavy", "severe"];


/** AQI 数值在 6 段量表上的位置（百分比）；无数据返回 null（不画指针） */
function aqiMarkerPercent(aqi: number | null): number | null {
  if (aqi === null || !Number.isFinite(aqi) || aqi < 0) return null;
  const clamped = Math.min(aqi, AQI_SCALE_BOUNDS[AQI_SCALE_BOUNDS.length - 1]);
  for (let i = 0; i < AQI_SCALE_CLASSES.length; i += 1) {
    const lo = AQI_SCALE_BOUNDS[i];
    const hi = AQI_SCALE_BOUNDS[i + 1];
    if (clamped <= hi) {
      const ratio = hi > lo ? (clamped - lo) / (hi - lo) : 0;
      return ((i + ratio) / AQI_SCALE_CLASSES.length) * 100;
    }
  }
  return 100;
}

export function renderAirPage(view: WeatherView): string {
  const air = view.air;
  const segs = AQI_SCALE_CLASSES.map(
    (level) => `<span class="awu-air__seg awu-air__seg--${level}"></span>`,
  ).join("");
  const marker = aqiMarkerPercent(air.aqi);
  const markerHtml =
    marker === null
      ? ""
      : `<span class="awu-air__marker" style="left: ${marker.toFixed(1)}%"></span>`;
  const ticks = AQI_SCALE_BOUNDS.map((tick) => `<span>${tick}</span>`).join("");
  const names: Record<string, string> = {
    pm25: "细颗粒物", pm10: "可吸入颗粒物", o3: "臭氧", no2: "二氧化氮", so2: "二氧化硫", co: "一氧化碳",
  };
  const tiles = air.pollutants
    .map((item) => {
      const none = item.valueText === "—";
      return (
        '<div class="awu-pollutant">' +
        `<span class="awu-pollutant__name">${escapeHtml(item.name)}</span>` +
        `<span class="awu-pollutant__value${none ? " awu-pollutant__value--none" : ""}">${escapeHtml(item.valueText)}</span>` +
        `<span class="awu-pollutant__caption">${escapeHtml(names[item.key] ?? "")}</span>` +
        "</div>"
      );
    })
    .join("");
  return (
    '<div class="awu-air">' +
    '<div class="awu-card awu-air__hero">' +
    '<div class="awu-air__top">' +
    '<div class="awu-air__main">' +
    '<span class="awu-air__label">空气质量指数（AQI）</span>' +
    '<div class="awu-air__number">' +
    `<span class="awu-air__value">${escapeHtml(air.aqiText)}</span>` +
    `<span class="awu-air__pill awu-air__pill--${air.level}">${escapeHtml(air.category)}</span>` +
    "</div>" +
    "</div>" +
    '<div class="awu-air__primary">' +
    '<span class="awu-air__primary-label">首要污染物</span>' +
    `<span class="awu-air__primary-value">${escapeHtml(air.primaryText)}</span>` +
    "</div>" +
    "</div>" +
    `<div class="awu-air__scale" aria-hidden="true">${segs}${markerHtml}</div>` +
    `<div class="awu-air__ticks" aria-hidden="true">${ticks}</div>` +
    "</div>" +
    '<div class="awu-card awu-air__grades">' +
    ["优", "良", "轻度污染", "中度污染", "重度污染", "严重污染"].map((name, i) => {
      const level = AQI_SCALE_CLASSES[i];
      const range = i === 5 ? "大于 300" : `${AQI_SCALE_BOUNDS[i] + (i ? 1 : 0)}–${AQI_SCALE_BOUNDS[i+1]}`;
      return `<div class="awu-air__grade"><i class="awu-air__seg--${level}"></i>${name}${air.level === level ? "<b>当前</b>" : ""}<span>${range}</span></div>`;
    }).join("") +
    "</div>" +
    '<details class="awu-card awu-air__pollutants"><summary>污染物浓度与指数计算方式</summary>' +
    '<div class="awu-card__head">' +
    '<i class="bi bi-leaf-fill awu-card__bi awu-card__bi--grad" aria-hidden="true"></i>' +
    '<h2 class="awu-card__title">污染物浓度</h2>' +
    '<span class="awu-card__meta">单位 μg/m³</span>' +
    "</div>" +
    `<div class="awu-air__grid">${tiles}</div>` +
    '<p class="awu-air__note">AQI 按中国标准（HJ 633-2012）由六项污染物分指数取最大值：PM2.5 / PM10 用 24 小时平均表，O₃ / NO₂ / SO₂ / CO 用 1 小时平均表；污染物缺失时显示「—」。</p>' +
    "</details>" +
    "</div>"
  );
}
