/**
 * 天气码 / 风力 / 空气质量的纯算法与文案映射。
 * 这里不依赖 SDK、不访问网络，可单独测试。
 */

import type { WeatherIconKind } from "./types";

/** WMO 天气码 → 中文描述（Open-Meteo 使用 WMO 4677 子集） */
const WEATHER_CODE_TEXT: Readonly<Record<number, string>> = {
  0: "晴",
  1: "基本晴",
  2: "多云",
  3: "阴",
  45: "雾",
  48: "雾凇",
  51: "小毛毛雨",
  53: "毛毛雨",
  55: "大毛毛雨",
  56: "冻毛毛雨",
  57: "强冻毛毛雨",
  61: "小雨",
  63: "中雨",
  65: "大雨",
  66: "冻雨",
  67: "强冻雨",
  71: "小雪",
  73: "中雪",
  75: "大雪",
  77: "米雪",
  80: "阵雨",
  81: "中等阵雨",
  82: "强阵雨",
  85: "阵雪",
  86: "强阵雪",
  95: "雷阵雨",
  96: "雷阵雨伴小冰雹",
  99: "雷阵雨伴大冰雹",
};

/** 天气码 → 中文描述；未知码返回 "未知"（绝不抛错） */
export function weatherCodeText(code: number | null): string {
  if (code === null || !Number.isFinite(code)) return "未知";
  return WEATHER_CODE_TEXT[Math.round(code)] ?? "未知";
}

/** 天气码 → 界面图形类别 */
export function weatherIconKind(code: number | null): WeatherIconKind {
  if (code === null || !Number.isFinite(code)) return "unknown";
  const c = Math.round(code);
  if (c === 0) return "clear";
  if (c === 1 || c ===2) return "partly";
  if (c === 3) return "overcast";
  if (c === 45 || c === 48) return "fog";
  if (c === 63 || c === 65 || c === 81 || c === 82) return "heavy-rain";
  if ((c >= 51 && c <= 67) || c === 80) return "rain";
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return "snow";
  if (c >= 95) return "thunder";
  return "unknown";
}

/**
 * 风速（km/h）→ 蒲福风力等级（0–12，采用中国《风力等级》GB/T 28591-2012 的 m/s 分级）。
 */
export function kmhToBeaufort(kmh: number | null): number | null {
  if (kmh === null || !Number.isFinite(kmh) || kmh < 0) return null;
  const ms = kmh / 3.6;
  // 各级上界（m/s）：0 级上界 0.2，1 级上界 1.5，……，11 级上界 32.6，再大是 12 级
  const upper = [0.2, 1.5, 3.3, 5.4, 7.9, 10.7, 13.8, 17.1, 20.7, 24.4, 28.4, 32.6];
  for (let level = 0; level < upper.length; level += 1) {
    if (ms <= upper[level]) return level;
  }
  return 12;
}

/** 风向角度（度）→ 中文方位 + "风"（8 方位）；无效值返回 "风向未知" */
export function windDirectionText(deg: number | null): string {
  if (deg === null || !Number.isFinite(deg)) return "风向未知";
  const names = ["北", "东北", "东", "东南", "南", "西南", "西", "西北"];
  const normalized = ((deg % 360) + 360) % 360;
  const index = Math.round(normalized / 45) % 8;
  return `${names[index]}风`;
}

/** 紫外线指数 → 档位（GB/T 36744-2018 五级：弱 0–2 / 中等 3–5 / 强 6–7 / 很强 8–10 / 极强 11+） */
export function uvLevelOf(uv: number | null): string {
  if (uv === null || !Number.isFinite(uv) || uv < 0) return "—";
  if (uv < 3) return "弱";
  if (uv < 6) return "中等";
  if (uv < 8) return "强";
  if (uv < 11) return "很强";
  return "极强";
}

// ---------------------------------------------------------------------------
// 空气质量（中国 AQI，HJ 633-2012）
// ---------------------------------------------------------------------------

/** 中国 AQI 分级（与数据来源一致的 6 档） */
export function aqiCategory(aqi: number): string {
  if (!Number.isFinite(aqi) || aqi < 0) return "未知";
  if (aqi <= 50) return "优";
  if (aqi <= 100) return "良";
  if (aqi <= 150) return "轻度污染";
  if (aqi <= 200) return "中度污染";
  if (aqi <= 300) return "重度污染";
  return "严重污染";
}

/** 污染物浓度分段（浓度上界 → 对应 IAQI 上界） */
interface Breakpoint {
  lo: number;
  hi: number;
  iaqiLo: number;
  iaqiHi: number;
}

/** PM2.5 24 小时平均 */
const PM25_BREAKPOINTS: readonly Breakpoint[] = [
  { lo: 0, hi: 35, iaqiLo: 0, iaqiHi: 50 },
  { lo: 35, hi: 75, iaqiLo: 50, iaqiHi: 100 },
  { lo: 75, hi: 115, iaqiLo: 100, iaqiHi: 150 },
  { lo: 115, hi: 150, iaqiLo: 150, iaqiHi: 200 },
  { lo: 150, hi: 250, iaqiLo: 200, iaqiHi: 300 },
  { lo: 250, hi: 350, iaqiLo: 300, iaqiHi: 400 },
  { lo: 350, hi: 500, iaqiLo: 400, iaqiHi: 500 },
];

/** PM10 24 小时平均 */
const PM10_BREAKPOINTS: readonly Breakpoint[] = [
  { lo: 0, hi: 50, iaqiLo: 0, iaqiHi: 50 },
  { lo: 50, hi: 150, iaqiLo: 50, iaqiHi: 100 },
  { lo: 150, hi: 250, iaqiLo: 100, iaqiHi: 150 },
  { lo: 250, hi: 350, iaqiLo: 150, iaqiHi: 200 },
  { lo: 350, hi: 420, iaqiLo: 200, iaqiHi: 300 },
  { lo: 420, hi: 500, iaqiLo: 300, iaqiHi: 400 },
  { lo: 500, hi: 600, iaqiLo: 400, iaqiHi: 500 },
];

/** O3 1 小时平均（实时报口径；海口首要污染物多为 O3，必须参与 AQI） */
const O3_1H_BREAKPOINTS: readonly Breakpoint[] = [
  { lo: 0, hi: 160, iaqiLo: 0, iaqiHi: 50 },
  { lo: 160, hi: 200, iaqiLo: 50, iaqiHi: 100 },
  { lo: 200, hi: 300, iaqiLo: 100, iaqiHi: 150 },
  { lo: 300, hi: 400, iaqiLo: 150, iaqiHi: 200 },
  { lo: 400, hi: 800, iaqiLo: 200, iaqiHi: 300 },
  { lo: 800, hi: 1200, iaqiLo: 300, iaqiHi: 400 },
];

/** NO2 1 小时平均 */
const NO2_1H_BREAKPOINTS: readonly Breakpoint[] = [
  { lo: 0, hi: 100, iaqiLo: 0, iaqiHi: 50 },
  { lo: 100, hi: 200, iaqiLo: 50, iaqiHi: 100 },
  { lo: 200, hi: 700, iaqiLo: 100, iaqiHi: 150 },
  { lo: 700, hi: 1200, iaqiLo: 150, iaqiHi: 200 },
  { lo: 1200, hi: 2340, iaqiLo: 200, iaqiHi: 300 },
  { lo: 2340, hi: 3090, iaqiLo: 300, iaqiHi: 400 },
  { lo: 3090, hi: 3840, iaqiLo: 400, iaqiHi: 500 },
];

/** SO2 1 小时平均（HJ 633：1h 高于 800 时改用 24h 分指数） */
const SO2_1H_BREAKPOINTS: readonly Breakpoint[] = [
  { lo: 0, hi: 150, iaqiLo: 0, iaqiHi: 50 },
  { lo: 150, hi: 500, iaqiLo: 50, iaqiHi: 100 },
  { lo: 500, hi: 650, iaqiLo: 100, iaqiHi: 150 },
  { lo: 650, hi: 800, iaqiLo: 150, iaqiHi: 200 },
];

/** SO2 24 小时平均 */
const SO2_24H_BREAKPOINTS: readonly Breakpoint[] = [
  { lo: 0, hi: 50, iaqiLo: 0, iaqiHi: 50 },
  { lo: 50, hi: 150, iaqiLo: 50, iaqiHi: 100 },
  { lo: 150, hi: 475, iaqiLo: 100, iaqiHi: 150 },
  { lo: 475, hi: 800, iaqiLo: 150, iaqiHi: 200 },
  { lo: 800, hi: 1600, iaqiLo: 200, iaqiHi: 300 },
  { lo: 1600, hi: 2100, iaqiLo: 300, iaqiHi: 400 },
  { lo: 2100, hi: 2620, iaqiLo: 400, iaqiHi: 500 },
];

/** CO 1 小时平均（单位 mg/m³，上游给的 μg/m³ 需 /1000） */
const CO_1H_BREAKPOINTS: readonly Breakpoint[] = [
  { lo: 0, hi: 5, iaqiLo: 0, iaqiHi: 50 },
  { lo: 5, hi: 10, iaqiLo: 50, iaqiHi: 100 },
  { lo: 10, hi: 35, iaqiLo: 100, iaqiHi: 150 },
  { lo: 35, hi: 60, iaqiLo: 150, iaqiHi: 200 },
  { lo: 60, hi: 90, iaqiLo: 200, iaqiHi: 300 },
  { lo: 90, hi: 120, iaqiLo: 300, iaqiHi: 400 },
  { lo: 120, hi: 150, iaqiLo: 400, iaqiHi: 500 },
];

function iaqiOf(value: number, table: readonly Breakpoint[]): number {
  const v = Math.max(0, value);
  for (const bp of table) {
    if (v <= bp.hi) {
      const span = bp.hi - bp.lo;
      const ratio = span > 0 ? (v - bp.lo) / span : 0;
      return bp.iaqiLo + ratio * (bp.iaqiHi - bp.iaqiLo);
    }
  }
  // 超过最高分段：取表顶（HJ 633 对超限值不再升级别）
  const last = table[table.length - 1];
  return last.iaqiHi;
}

/** 六项污染物浓度（单位与 Open-Meteo 上游一致：CO 为 μg/m³，其余 μg/m³） */
export interface AirConcentrations {
  pm25: number | null;
  pm10: number | null;
  o3: number | null;
  no2: number | null;
  so2: number | null;
  co: number | null;
}

function usable(value: number | null | undefined): value is number {
  return value !== null && value !== undefined && Number.isFinite(value);
}

/** 各污染物的 IAQI（缺失的项不进列表）；供 AQI 与首要污染物共用同一口径 */
function pollutantIaqis(air: Partial<AirConcentrations>): Array<{ name: string; iaqi: number }> {
  const items: Array<{ name: string; iaqi: number }> = [];
  if (usable(air.pm25)) items.push({ name: "PM2.5", iaqi: iaqiOf(air.pm25, PM25_BREAKPOINTS) });
  if (usable(air.pm10)) items.push({ name: "PM10", iaqi: iaqiOf(air.pm10, PM10_BREAKPOINTS) });
  if (usable(air.o3)) items.push({ name: "O₃", iaqi: iaqiOf(air.o3, O3_1H_BREAKPOINTS) });
  if (usable(air.no2)) items.push({ name: "NO₂", iaqi: iaqiOf(air.no2, NO2_1H_BREAKPOINTS) });
  if (usable(air.so2)) {
    // HJ 633：SO2 1h 高于 800 μg/m³ 时，改用 24h 分指数表
    const table = air.so2 > 800 ? SO2_24H_BREAKPOINTS : SO2_1H_BREAKPOINTS;
    items.push({ name: "SO₂", iaqi: iaqiOf(air.so2, table) });
  }
  if (usable(air.co)) {
    // 上游 CO 是 μg/m³，国标 CO 断点是 mg/m³
    items.push({ name: "CO", iaqi: iaqiOf(air.co / 1000, CO_1H_BREAKPOINTS) });
  }
  return items;
}

/**
 * 中国 AQI（HJ 633-2012）：六项污染物 IAQI 取最大值并四舍五入。
 * 断点口径：PM2.5 / PM10 用 24 小时平均表；O₃ / NO₂ / SO₂ / CO 用 1 小时平均表（实时报）。
 * 缺项的污染物不参与计算；全部缺项返回 null（界面显示暂无数据）。
 */
export function computeChinaAqi(air: Partial<AirConcentrations>): number | null {
  const items = pollutantIaqis(air);
  if (items.length === 0) return null;
  return Math.round(Math.max(...items.map((item) => item.iaqi)));
}

/**
 * 首要污染物（与 computeChinaAqi 同一口径）。
 *   - 无任何数据 → null（界面显示「—」）；
 *   - AQI ≤ 50（分指数最大值 ≤ 50）→ "无"（HJ 633：空气质量为优时不设首要污染物）；
 *   - 否则取分指数最大者（并列时按 pollutantIaqis 的先后顺序）。
 */
export function primaryPollutantOf(air: Partial<AirConcentrations>): string | null {
  const items = pollutantIaqis(air);
  if (items.length === 0) return null;
  const top = items.reduce((best, item) => (item.iaqi > best.iaqi ? item : best));
  return Math.round(top.iaqi) <= 50 ? "无" : top.name;
}
