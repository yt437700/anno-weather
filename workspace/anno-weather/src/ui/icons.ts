/**
 * 天气图形：扩展符号表 + 浮窗小图标。
 * ---------------------------------------------------------------------------
 * 负责人提供的 ui/index.html 里已经有 `#w-sun-cloud`（主视觉）、`#w-cloud` /
 * `#w-rain`（逐小时）与 `#w-alert-rain`（提醒）。天气是有状态的——晴/阴/雨/雪/
 * 雷/雾都需要对应图形，这里**沿用负责人的图形语言**（同一套渐变、云朵路径、
 * 雨滴形状）补齐其余状态，不改变已有符号，也不修改负责人 HTML 的其它内容。
 *
 * 约定：
 *   - 主天气卡符号：viewBox 0 0 160 130，id 形如 `wx-hero-<kind>`
 *   - 逐小时符号：viewBox 0 0 44 28（矮）或 0 0 44 44（高），id 形如 `wx-hour-<kind>`
 *   - 提醒卡符号：viewBox 0 0 44 40，id 形如 `wx-alert-<kind>`
 * 现有符号（`w-sun-cloud` / `w-cloud` / `w-rain` / `w-alert-rain`）直接沿用。
 */

import type { AlertIconKind, WeatherIconKind } from "../weather/types";

export interface SvgRef {
  /** `<use href>` 的值（带 #） */
  href: string;
  /** 宿主 <svg> 需要的 viewBox */
  viewBox: string;
  /** 逐小时图标是否是「高图标」（决定用 .hour__icon--rain 的尺寸与位置） */
  tall?: boolean;
}

// 负责人 HTML 里主云的路径（用于派生其它天气状态，保持同一造型）
const CLOUD_PATH =
  "M39.7 95.9 C27.1 95.9 19.5 86.1 21.2 75.2 C22.9 64.5 32.1 57.5 43.9 59.5 " +
  "C47.2 44.8 57.3 29 71.6 29 C85.9 29 97.6 40.8 98.5 56.5 C110.3 55.6 119.5 67.4 " +
  "119.5 80.1 C119.5 89.1 113.6 95.9 105.2 95.9 Z";
// 负责人逐小时云朵路径（44×28）
const SMALL_CLOUD_PATH =
  "M9.5 27 C4.5 27 1 23.3 1.8 18.6 C2.5 14.2 6.3 11.6 10.5 12.2 C12.1 6.2 17.5 2 " +
  "23.4 2 C29.6 2 34.6 6.4 35.2 12.3 C39.9 12.2 43 15.8 42.4 20 C42 24.2 38.6 27 34 27 Z";

const SUN_RAYS =
  '<line x1="81" y1="57.2" x2="84.4" y2="59.3"/>' +
  '<line x1="64.3" y1="70.8" x2="65.6" y2="74.6"/>' +
  '<line x1="42.7" y1="70.4" x2="41.3" y2="74.1"/>' +
  '<line x1="26.4" y1="56.3" x2="23" y2="58.2"/>' +
  '<line x1="23.1" y1="35" x2="19.2" y2="34.2"/>' +
  '<line x1="34.2" y1="16.5" x2="31.7" y2="13.4"/>' +
  '<line x1="54.5" y1="9.5" x2="54.6" y2="5.5"/>' +
  '<line x1="74.7" y1="17.2" x2="77.3" y2="14.2"/>' +
  '<line x1="85.1" y1="36.1" x2="89.1" y2="35.4"/>';

const SUN_BODY =
  '<g transform="translate(26 24)">' +
  `<g stroke="url(#rayGrad)" stroke-width="6.5" stroke-linecap="round">${SUN_RAYS}</g>` +
  '<circle cx="54" cy="41" r="26.3" fill="url(#sunGrad)" stroke="#ef9f00" stroke-width="1.4"/>' +
  '<ellipse cx="46" cy="32" rx="15" ry="11" fill="#ffe570" opacity="0.42" filter="url(#softBlur)"/>' +
  "</g>";

const HERO_CLOUD =
  '<g transform="translate(10.5 2.5)" filter="url(#cloudShadow)">' +
  `<path d="${CLOUD_PATH}" fill="url(#heroCloudGrad)"/>` +
  '<path d="M33 72 C44 63 58 58 76 59" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" opacity="0.58"/>' +
  '<path d="M43 88 C56 81 71 77 86 78" fill="none" stroke="#b6d1f7" stroke-width="6" stroke-linecap="round" opacity="0.20" filter="url(#softBlur)"/>' +
  "</g>";

const HERO_CLOUD_UP =
  '<g transform="translate(10.5 -6)" filter="url(#cloudShadow)">' +
  `<path d="${CLOUD_PATH}" fill="url(#heroCloudGrad)"/>` +
  "</g>";

function heroDrops(count: number): string {
  const spots = [
    { x: 50, y: 104 },
    { x: 72, y: 108 },
    { x: 94, y: 104 },
    { x: 61, y: 114 },
    { x: 83, y: 116 },
  ];
  let out = '<g fill="url(#dropGrad)">';
  for (let i = 0; i < Math.min(count, spots.length); i += 1) {
    out += `<use href="#dropShape" transform="translate(${spots[i].x} ${spots[i].y}) scale(2.4)"/>`;
  }
  return out + "</g>";
}

function heroSnow(): string {
  const flakes = [
    { x: 54, y: 112 },
    { x: 80, y: 108 },
    { x: 106, y: 112 },
  ];
  let out = "";
  for (const f of flakes) {
    out +=
      `<g transform="translate(${f.x} ${f.y})" stroke="#5aa9f8" stroke-width="2.6" stroke-linecap="round">` +
      '<line x1="-7" y1="0" x2="7" y2="0"/>' +
      '<line x1="0" y1="-7" x2="0" y2="7"/>' +
      '<line x1="-5" y1="-5" x2="5" y2="5"/>' +
      '<line x1="-5" y1="5" x2="5" y2="-5"/>' +
      "</g>";
  }
  return out;
}

const THUNDER_BOLT =
  '<path d="M84 96 L72 114 H83 L76 128 L98 106 H86 L92 96 Z" fill="url(#rayGrad)" stroke="#f0a300" stroke-width="1.4" stroke-linejoin="round"/>';

/**
 * 追加到负责人 SVG 符号表里的新符号（不改原有符号）。
 * 这些符号的 id 都以 `wx-` 开头，避免与页面/宿主已有 id 冲突。
 */
export const EXTRA_SYMBOLS_HTML: string =
  '<g style="display:none">' +
  // ---------------- 主天气卡（160×130） ----------------
  `<symbol id="wx-hero-clear" viewBox="0 0 160 130">${SUN_BODY}</symbol>` +
  `<symbol id="wx-hero-cloudy" viewBox="0 0 160 130">${HERO_CLOUD}</symbol>` +
  `<symbol id="wx-hero-overcast" viewBox="0 0 160 130">` +
  `<g transform="translate(16 -10) scale(0.82)" opacity="0.85"><path d="${CLOUD_PATH}" fill="#c2d5f5"/></g>` +
  HERO_CLOUD +
  `</symbol>` +
  `<symbol id="wx-hero-rain" viewBox="0 0 160 130">${HERO_CLOUD_UP}${heroDrops(3)}</symbol>` +
  `<symbol id="wx-hero-heavy-rain" viewBox="0 0 160 130">${HERO_CLOUD_UP}${heroDrops(5)}</symbol>` +
  `<symbol id="wx-hero-snow" viewBox="0 0 160 130">${HERO_CLOUD_UP}${heroSnow()}</symbol>` +
  `<symbol id="wx-hero-thunder" viewBox="0 0 160 130">${HERO_CLOUD_UP}${THUNDER_BOLT}</symbol>` +
  `<symbol id="wx-hero-fog" viewBox="0 0 160 130">` +
  HERO_CLOUD_UP +
  '<g stroke="#9fc1f2" stroke-width="5.5" stroke-linecap="round">' +
  '<line x1="44" y1="104" x2="116" y2="104"/>' +
  '<line x1="52" y1="113" x2="124" y2="113"/>' +
  '<line x1="44" y1="122" x2="108" y2="122"/>' +
  "</g></symbol>" +
  `<symbol id="wx-hero-unknown" viewBox="0 0 160 130">` +
  '<g transform="translate(10.5 2.5)">' +
  `<path d="${CLOUD_PATH}" fill="#cfdaec"/>` +
  "</g>" +
  '<path d="M74 70a8 8 0 1 1 12 7c-2.4 1.4-3.6 2.7-3.6 5.6" fill="none" stroke="#5b6f92" stroke-width="4" stroke-linecap="round"/>' +
  '<circle cx="82" cy="91" r="2.6" fill="#5b6f92"/>' +
  "</symbol>" +

  '<symbol id="wx-hour-night" viewBox="0 0 44 44">' +
  '<path d="M29 6a17 17 0 1 0 9 23A16 16 0 0 1 29 6Z" fill="#ffe19a" stroke="#c99032"/>' +
  "</symbol>" +
  '<symbol id="wx-hour-night-partly" viewBox="0 0 44 44">' +
  '<use href="#wx-hour-night" width="34" height="34"/>' +
  `<path d="${SMALL_CLOUD_PATH}" transform="translate(10 15) scale(.75)" fill="url(#cloudLightGrad)"/>` +
  "</symbol>" +
  // 逐小时
  '<symbol id="wx-hour-clear" viewBox="0 0 44 44">' +
  '<g stroke="url(#rayGrad)" stroke-width="3.2" stroke-linecap="round">' +
  '<line x1="22" y1="5" x2="22" y2="10"/>' +
  '<line x1="22" y1="34" x2="22" y2="39"/>' +
  '<line x1="5" y1="22" x2="10" y2="22"/>' +
  '<line x1="34" y1="22" x2="39" y2="22"/>' +
  '<line x1="10" y1="10" x2="13.5" y2="13.5"/>' +
  '<line x1="30.5" y1="30.5" x2="34" y2="34"/>' +
  '<line x1="34" y1="10" x2="30.5" y2="13.5"/>' +
  '<line x1="13.5" y1="30.5" x2="10" y2="34"/>' +
  "</g>" +
  '<circle cx="22" cy="22" r="8.6" fill="url(#sunGrad)" stroke="#ef9f00" stroke-width="1.2"/>' +
  "</symbol>" +
  '<symbol id="wx-hour-partly" viewBox="0 0 44 28">' +
  '<g transform="translate(8 2)">' +
  '<g stroke="url(#rayGrad)" stroke-width="2.4" stroke-linecap="round">' +
  '<line x1="8" y1="0.5" x2="8" y2="3.5"/>' +
  '<line x1="8" y1="14.5" x2="8" y2="17.5"/>' +
  '<line x1="0.5" y1="9" x2="3.5" y2="9"/>' +
  '<line x1="12.5" y1="9" x2="15.5" y2="9"/>' +
  "</g>" +
  '<circle cx="8" cy="9" r="5.2" fill="url(#sunGrad)" stroke="#ef9f00" stroke-width="1"/>' +
  "</g>" +
  `<path d="${SMALL_CLOUD_PATH}" transform="translate(15 5) scale(0.66)" fill="url(#cloudLightGrad)"/>` +
  "</symbol>" +
  '<symbol id="wx-hour-overcast" viewBox="0 0 44 28">' +
  `<path d="${SMALL_CLOUD_PATH}" transform="translate(9 0) scale(0.72)" fill="#c6d6f0"/>` +
  `<path d="${SMALL_CLOUD_PATH}" fill="url(#cloudLightGrad)"/>` +
  "</symbol>" +
  '<symbol id="wx-hour-fog" viewBox="0 0 44 44">' +
  `<path d="${SMALL_CLOUD_PATH}" fill="url(#cloudLightGrad)"/>` +
  '<g stroke="#8fb7ee" stroke-width="3" stroke-linecap="round">' +
  '<line x1="8" y1="33" x2="36" y2="33"/>' +
  '<line x1="12" y1="39" x2="34" y2="39"/>' +
  "</g></symbol>" +
  '<symbol id="wx-hour-heavy-rain" viewBox="0 0 44 44">' +
  `<path d="${SMALL_CLOUD_PATH}" fill="url(#rainCloudGrad)"/>` +
  '<g fill="url(#dropGrad)">' +
  '<use href="#dropShape" x="7" y="29"/>' +
  '<use href="#dropShape" x="14" y="33"/>' +
  '<use href="#dropShape" x="21" y="29"/>' +
  '<use href="#dropShape" x="28" y="33"/>' +
  '<use href="#dropShape" x="35" y="29"/>' +
  "</g></symbol>" +
  '<symbol id="wx-hour-snow" viewBox="0 0 44 44">' +
  `<path d="${SMALL_CLOUD_PATH}" fill="url(#rainCloudGrad)"/>` +
  '<g fill="#eaf5ff" stroke="#5aa9f8" stroke-width="1.6">' +
  '<circle cx="12" cy="33" r="2.6"/>' +
  '<circle cx="22" cy="37" r="2.6"/>' +
  '<circle cx="32" cy="33" r="2.6"/>' +
  "</g></symbol>" +
  '<symbol id="wx-hour-thunder" viewBox="0 0 44 44">' +
  `<path d="${SMALL_CLOUD_PATH}" fill="url(#rainCloudGrad)"/>` +
  '<path d="M24 26 L18 35 H23 L20 43 L30 32 H25 L28 26 Z" fill="url(#rayGrad)" stroke="#f0a300" stroke-width="1" stroke-linejoin="round"/>' +
  "</symbol>" +
  '<symbol id="wx-hour-unknown" viewBox="0 0 44 28">' +
  `<path d="${SMALL_CLOUD_PATH}" fill="#cfdaec"/>` +
  '<path d="M19.5 12.6a3.2 3.2 0 1 1 4.8 2.8c-1 .6-1.4 1.1-1.4 2.2" fill="none" stroke="#5b6f92" stroke-width="1.8" stroke-linecap="round"/>' +
  '<circle cx="22.9" cy="21.4" r="1.1" fill="#5b6f92"/>' +
  "</symbol>" +

  // ---------------- 提醒卡（44×40） ----------------
  '<symbol id="wx-alert-wind" viewBox="0 0 44 40">' +
  '<g fill="none" stroke="url(#windIconGrad)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M6 14h22c4 0 6-2.6 5.4-5.2-.6-2.3-3.7-2.8-5.3-1.2-1.4 1.4-1.1 3.9 1 5"/>' +
  '<path d="M6 23h26c4 0 6-2.6 5.4-5.2-.6-2.3-3.7-2.8-5.3-1.2-1.4 1.4-1.1 3.9 1 5"/>' +
  '<path d="M6 32h18c3.6 0 5.8 2.4 5.2 4.8-.5 2-3.4 2.6-5 1.2-1.4-1.3-1.1-3.6 1-4.8"/>' +
  "</g></symbol>" +
  '<symbol id="wx-alert-temp" viewBox="0 0 44 40">' +
  '<path d="M18 22V8a4 4 0 0 1 8 0v14a8.4 8.4 0 1 1-8 0Z" fill="none" stroke="url(#thermoGrad)" stroke-width="3.2" stroke-linejoin="round"/>' +
  '<path d="M22 12v17" stroke="url(#thermoGrad)" stroke-width="3.6" stroke-linecap="round"/>' +
  '<circle cx="22" cy="30" r="4" fill="url(#thermoGrad)"/>' +
  "</symbol>" +
  '<symbol id="wx-alert-air" viewBox="0 0 44 40">' +
  '<path d="M34 8C18 8 8 16 8 28c0 2 .4 4 1 5.4C14 24 22 19 31 17c-7 4-13 8-17 16 15 2 24-6 24-19 0-2.4-.8-4.7-4-6Z" fill="#5bc85a"/>' +
  "</symbol>" +
  '<symbol id="wx-alert-info" viewBox="0 0 44 40">' +
  '<circle cx="22" cy="20" r="14" fill="none" stroke="url(#windIconGrad)" stroke-width="3"/>' +
  '<path d="M22 17v11" stroke="url(#windIconGrad)" stroke-width="3.4" stroke-linecap="round"/>' +
  '<circle cx="22" cy="11.6" r="1.9" fill="#188ff5"/>' +
  "</symbol>" +

  // ---------------- 分页标题图标（与负责人 #u-list 同一套实心圆角风格） ----------------
  '<symbol id="u-calendar" viewBox="0 0 26 24">' +
  '<path fill="currentColor" fill-rule="evenodd" d="M7.2 1.6a1.8 1.8 0 0 1 1.8 1.8v.8h8v-.8a1.8 1.8 0 1 1 3.6 0v.8h.6A2.4 2.4 0 0 1 23.6 6.6v13.5a2.4 2.4 0 0 1-2.4 2.4H4.8a2.4 2.4 0 0 1-2.4-2.4V6.6a2.4 2.4 0 0 1 2.4-2.4h.6v-.8a1.8 1.8 0 0 1 1.8-1.8Zm13.8 8.2H5v10.3h16V9.8Z"/>' +
  "</symbol>" +
  "</g>";

/** 主天气卡符号（160×130） */
export function heroSymbol(kind: WeatherIconKind): SvgRef {
  switch (kind) {
    case "clear":
      return { href: "#wx-hero-clear", viewBox: "0 0 160 130" };
    case "partly":
      return { href: "#w-sun-cloud", viewBox: "0 0 160 130" };
    case "cloudy":
      return { href: "#wx-hero-cloudy", viewBox: "0 0 160 130" };
    case "overcast":
      return { href: "#wx-hero-overcast", viewBox: "0 0 160 130" };
    case "fog":
      return { href: "#wx-hero-fog", viewBox: "0 0 160 130" };
    case "rain":
      return { href: "#wx-hero-rain", viewBox: "0 0 160 130" };
    case "heavy-rain":
      return { href: "#wx-hero-heavy-rain", viewBox: "0 0 160 130" };
    case "snow":
      return { href: "#wx-hero-snow", viewBox: "0 0 160 130" };
    case "thunder":
      return { href: "#wx-hero-thunder", viewBox: "0 0 160 130" };
    default:
      return { href: "#wx-hero-unknown", viewBox: "0 0 160 130" };
  }
}

/** 逐小时符号（矮 44×28 / 高 44×44） */
export function hourSymbol(kind: WeatherIconKind, night = false): SvgRef {
  if (night && (kind === "clear" || kind === "partly")) {
    return { href: kind === "clear" ? "#wx-hour-night" : "#wx-hour-night-partly", viewBox: "0 0 44 44", tall: true };
  }
  switch (kind) {
    case "clear":
      return { href: "#wx-hour-clear", viewBox: "0 0 44 44", tall: true };
    case "partly":
      return { href: "#wx-hour-partly", viewBox: "0 0 44 28", tall: false };
    case "cloudy":
      return { href: "#w-cloud", viewBox: "0 0 44 28", tall: false };
    case "overcast":
      return { href: "#wx-hour-overcast", viewBox: "0 0 44 28", tall: false };
    case "fog":
      return { href: "#wx-hour-fog", viewBox: "0 0 44 44", tall: true };
    case "rain":
      return { href: "#w-rain", viewBox: "0 0 44 44", tall: true };
    case "heavy-rain":
      return { href: "#wx-hour-heavy-rain", viewBox: "0 0 44 44", tall: true };
    case "snow":
      return { href: "#wx-hour-snow", viewBox: "0 0 44 44", tall: true };
    case "thunder":
      return { href: "#wx-hour-thunder", viewBox: "0 0 44 44", tall: true };
    default:
      return { href: "#wx-hour-unknown", viewBox: "0 0 44 28", tall: false };
  }
}

/** 提醒卡符号（44×40） */
export function alertSymbol(kind: AlertIconKind): SvgRef {
  switch (kind) {
    case "rain":
      return { href: "#w-alert-rain", viewBox: "0 0 44 40" };
    case "wind":
      return { href: "#wx-alert-wind", viewBox: "0 0 44 40" };
    case "temp":
      return { href: "#wx-alert-temp", viewBox: "0 0 44 40" };
    case "air":
      return { href: "#wx-alert-air", viewBox: "0 0 44 40" };
    default:
      return { href: "#wx-alert-info", viewBox: "0 0 44 40" };
  }
}

// ---------------------------------------------------------------------------
// 主页面浮窗用的小图标（独立 inline SVG，不依赖 Modal 里的符号表）
// ---------------------------------------------------------------------------

function mini(inner: string): string {
  return (
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" ' +
    'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    inner +
    "</svg>"
  );
}

const MINI_CLOUD = '<path d="M6.5 18h11a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 8.3 9.6 3.8 3.8 0 0 0 6.5 18z"/>';

/** 浮窗天气图标（22×22，描边风格，跟随文字颜色） */
export function widgetIconSvg(kind: WeatherIconKind): string {
  switch (kind) {
    case "clear":
      return mini(
        '<circle cx="12" cy="12" r="4.2"/>' +
          '<path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5 5l1.7 1.7M17.3 17.3 19 19M19 5l-1.7 1.7M6.7 17.3 5 19"/>'
      );
    case "partly":
      return mini(
        '<circle cx="8.2" cy="8.2" r="3.2"/>' +
          '<path d="M8.2 1.8v1.8M1.8 8.2h1.8M3.6 3.6l1.3 1.3M12.8 3.6l-1.3 1.3"/>' +
          '<path d="M10.5 20h7.5a3 3 0 0 0 .3-5.98A4.2 4.2 0 0 0 11 12.5 3.2 3.2 0 0 0 10.5 20z"/>'
      );
    case "overcast":
      return mini(MINI_CLOUD + '<path d="M5.5 11.5A4.5 4.5 0 0 1 12 7.6"/>');
    case "fog":
      return mini(MINI_CLOUD + '<path d="M7 20.2h10M9.5 22.6h6"/>');
    case "rain":
      return mini(MINI_CLOUD + '<path d="M8.5 19.8v1.8M12 19.8v2.6M15.5 19.8v1.8"/>');
    case "heavy-rain":
      return mini(
        MINI_CLOUD + '<path d="M7.6 19.6v1.8M10.4 20.4v2.4M13.2 19.6v1.8M16 20.4v2.4"/>'
      );
    case "snow":
      return mini(MINI_CLOUD + '<path d="M8.6 20.2h.01M12 21.4h.01M15.4 20.2h.01"/>');
    case "thunder":
      return mini(MINI_CLOUD + '<path d="M12.5 18.5 10.3 21.8h3l-1.8 2.7"/>');
    default:
      return mini(
        '<circle cx="12" cy="12" r="8.4"/>' +
          '<path d="M9.7 9.7a2.4 2.4 0 1 1 3.4 2.2c-.7.4-1.1.8-1.1 1.6"/>' +
          '<path d="M12 16.6h.01"/>'
      );
  }
}

// ---------------------------------------------------------------------------
// 浮窗提醒内容的小图标（24×24，描边风格，颜色由外层 CSS 控制）
// ---------------------------------------------------------------------------

export type ReminderIconKind = "cold" | "hot" | "rain" | "wind" | "info";

function reminderIcon(inner: string): string {
  return (
    '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" ' +
    'stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    inner +
    "</svg>"
  );
}

/** 浮窗提醒图标：冷（雪花）/ 热（太阳）/ 雨（云雨）/ 风 / 兜底信息 */
export function reminderIconSvg(kind: ReminderIconKind): string {
  switch (kind) {
    case "cold":
      return reminderIcon(
        '<path d="M12 3v18"/>' +
          '<path d="M4.2 7.5l15.6 9M19.8 7.5 4.2 16.5"/>' +
          '<path d="M9.4 4.5 12 6.2l2.6-1.7M9.4 19.5 12 17.8l2.6 1.7"/>'
      );
    case "hot":
      return reminderIcon(
        '<circle cx="12" cy="12" r="4.2"/>' +
          '<path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.2 5.2l1.7 1.7M17.1 17.1l1.7 1.7M18.8 5.2l-1.7 1.7M6.9 17.1l-1.7 1.7"/>'
      );
    case "rain":
      return reminderIcon(
        '<path d="M6.8 15.5h10.4a3.5 3.5 0 0 0 .4-6.97A5.2 5.2 0 0 0 7.7 7.4 3.9 3.9 0 0 0 6.8 15.5Z"/>' +
          '<path d="M8.3 18.4l-.7 2M12 18.4l-.7 2M15.7 18.4l-.7 2"/>'
      );
    case "wind":
      return reminderIcon(
        '<path d="M3.5 9h9.2a2.6 2.6 0 1 0-2.4-3.6"/>' +
          '<path d="M3.5 13h13.2a2.8 2.8 0 1 1-2.6 3.9"/>' +
          '<path d="M3.5 17h7.2a2.2 2.2 0 1 1-2 3.2"/>'
      );
    default:
      return reminderIcon(
        '<circle cx="12" cy="12" r="8.6"/>' +
          '<path d="M12 11v5"/>' +
          '<path d="M12 7.7h.01"/>'
      );
  }
}
