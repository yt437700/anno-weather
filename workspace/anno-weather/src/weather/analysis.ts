/**
 * 天气分析：把 WeatherSnapshot 变成界面上可用的客观事实文案。
 * ---------------------------------------------------------------------------
 * 口径（用户最终口径第 3 条）：**只客观呈现事实，不代替使用者做主观判断结论**。
 *   - 不出现「建议带伞 / 注意防风 / 建议减少户外活动 / 今天总体舒适」这类结论；
 *   - 只写数值、时刻、等级与国标档位（如「降水概率最高 70%」「阵风可达 6 级」）。
 *
 * 规则都是确定性映射，只依据 snapshot 里的真实数值；缺数据时给「—」或说明文字，
 * 绝不编造数值。文案长度受负责人 HTML 的固定宽度约束（nowrap）。
 */

import { kmhToBeaufort, windDirectionText } from "./codes";
import type { AlertIconKind, DailyPoint, HourlyPoint, WeatherSnapshot } from "./types";

export interface WeatherAlert {
  kind: AlertIconKind;
  text: string;
}

export interface WeatherAnalysis {
  /** 主卡摘要第一行：降水概率 / 降水量（客观事实，≤ 12 字） */
  summaryTop: string;
  /** 主卡摘要第二行：湿度 / 云量（客观事实） */
  summaryBottom: string;
  /** 提醒列表（可能为空） */
  alerts: WeatherAlert[];
  /** 提醒卡文案（无提醒时给兜底文案） */
  alertText: string;
  alertKind: AlertIconKind;
  alertCount: number;
  rainText: string;
  tempRangeText: string;
  windText: string;
  airText: string;
  /** 数据是否完整（snapshot.missing 为空） */
  complete: boolean;
  missing: string[];
}

/** 数字 → 取整文本；null → "—" */
export function fmtNumber(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return String(Math.round(value));
}

export function fmtTemp(value: number | null): string {
  const n = fmtNumber(value);
  return n === "—" ? "—" : `${n}°`;
}

function periodOf(hour: number | null): string {
  if (hour === null) return "今天";
  if (hour < 6) return "凌晨";
  if (hour < 9) return "早上";
  if (hour < 12) return "上午";
  if (hour < 14) return "中午";
  if (hour < 17) return "下午";
  if (hour < 20) return "傍晚";
  return "夜间";
}

function todayOf(snapshot: WeatherSnapshot): DailyPoint | null {
  return snapshot.daily.length > 0 ? snapshot.daily[0] : null;
}

/** 未来 6 小时里第一个降水概率 ≥ 阈值的小时；没有则 null */
function firstRainyHour(
  hourly: readonly HourlyPoint[],
  threshold: number,
): HourlyPoint | null {
  for (const point of hourly) {
    if (
      point.precipProbability !== null &&
      Number.isFinite(point.precipProbability) &&
      point.precipProbability >= threshold
    ) {
      return point;
    }
  }
  return null;
}

/** 主卡摘要第一行：只写降水概率 / 降水量 */
function summaryTopOf(snapshot: WeatherSnapshot): string {
  const today = todayOf(snapshot);
  const prob = today?.precipProbabilityMax ?? null;
  const sum = today?.precipSum ?? null;
  if (prob !== null) return `降水概率最高 ${Math.round(prob)}%`;
  if (sum !== null) return `预计降水 ${sum.toFixed(1)} mm`;
  return "降水概率 —";
}

/** 主卡摘要第二行：只写湿度 / 云量 */
function summaryBottomOf(snapshot: WeatherSnapshot): string {
  const parts: string[] = [];
  if (snapshot.humidity !== null) parts.push(`湿度 ${Math.round(snapshot.humidity)}%`);
  if (snapshot.cloudCover !== null) parts.push(`云量 ${Math.round(snapshot.cloudCover)}%`);
  if (parts.length === 0) return "湿度 — · 云量 —";
  return parts.join(" · ");
}

function buildAlerts(snapshot: WeatherSnapshot): WeatherAlert[] {
  const alerts: WeatherAlert[] = [];
  const today = todayOf(snapshot);
  const hourly = snapshot.hourly;

  // 1) 降水
  const rainy = firstRainyHour(hourly, 50);
  const probMax = today?.precipProbabilityMax ?? null;
  const precipSum = today?.precipSum ?? null;
  if (rainy && rainy.precipProbability !== null) {
    const hourText = rainy.hour === null ? "" : `${String(rainy.hour).padStart(2, "0")}:00 `;
    alerts.push({
      kind: "rain",
      text: `${hourText}起降水概率 ${Math.round(rainy.precipProbability)}%`,
    });
  } else if ((probMax !== null && probMax >= 50) || (precipSum !== null && precipSum >= 1)) {
    const detail =
      precipSum !== null && precipSum >= 1
        ? `预计降水量 ${precipSum.toFixed(1)} mm`
        : `降水概率最高 ${Math.round(probMax ?? 0)}%`;
    alerts.push({ kind: "rain", text: detail });
  }

  // 2) 大风（阵风 ≥ 6 级）
  const gustLevel = kmhToBeaufort(snapshot.windGustKmh);
  if (gustLevel !== null && gustLevel >= 6) {
    alerts.push({ kind: "wind", text: `阵风可达 ${gustLevel} 级` });
  }

  // 3) 极端温度
  if (today) {
    if (today.max !== null && today.max >= 35) {
      alerts.push({ kind: "temp", text: `最高气温 ${fmtNumber(today.max)}°` });
    } else if (today.min !== null && today.min <= 0) {
      alerts.push({ kind: "temp", text: `最低气温 ${fmtNumber(today.min)}°` });
    }
  }

  // 4) 空气质量
  if (snapshot.air && snapshot.air.aqi > 100) {
    alerts.push({
      kind: "air",
      text: `空气质量${snapshot.air.category}（AQI ${snapshot.air.aqi}）`,
    });
  }

  return alerts;
}

function rainTextOf(snapshot: WeatherSnapshot): string {
  const today = todayOf(snapshot);
  if (!today) return "暂无降水数据";
  const rainy = firstRainyHour(snapshot.hourly, 50);
  const sum = today.precipSum;
  const sumText = sum === null ? "—" : `${sum.toFixed(1)} mm`;
  if (rainy && rainy.hour !== null) {
    return `${String(rainy.hour).padStart(2, "0")}:00 后有雨，预计 ${sumText}`;
  }
  if (sum !== null && sum >= 0.1) return `今天可能有雨，预计 ${sumText}`;
  if (today.precipProbabilityMax !== null) {
    return `今天无明显降水（${Math.round(today.precipProbabilityMax)}%）`;
  }
  return "今天无明显降水";
}

function windTextOf(snapshot: WeatherSnapshot): string {
  if (snapshot.windKmh === null) return "风力数据暂无";
  const level = kmhToBeaufort(snapshot.windKmh);
  const gust = kmhToBeaufort(snapshot.windGustKmh);
  const dir = windDirectionText(snapshot.windDirectionDeg);
  const base = level === null ? `${dir} 风力未知` : `${dir} ${level}级`;
  return gust === null ? base : `${base}，阵风 ${gust}级`;
}

function tempRangeTextOf(snapshot: WeatherSnapshot): string {
  const today = todayOf(snapshot);
  if (!today) return "暂无温度数据";
  return `最高 ${fmtTemp(today.max)}，最低 ${fmtTemp(today.min)}`;
}

function airTextOf(snapshot: WeatherSnapshot): string {
  if (!snapshot.air) return "暂无数据";
  return `${snapshot.air.category}（AQI ${snapshot.air.aqi}）`;
}

/**
 * 主入口：分析一份天气快照。
 * 所有字段都可能为空（部分数据缺失），函数保证不抛错且返回可用文案。
 */
export function analyzeWeather(snapshot: WeatherSnapshot): WeatherAnalysis {
  const alerts = buildAlerts(snapshot);
  const primary = alerts[0];
  const complete = snapshot.missing.length === 0;
  return {
    summaryTop: summaryTopOf(snapshot),
    summaryBottom: summaryBottomOf(snapshot),
    alerts,
    alertText: primary ? primary.text : "今天暂无天气提醒。",
    alertKind: primary ? primary.kind : "info",
    alertCount: alerts.length,
    rainText: rainTextOf(snapshot),
    tempRangeText: tempRangeTextOf(snapshot),
    windText: windTextOf(snapshot),
    airText: airTextOf(snapshot),
    complete,
    missing: snapshot.missing.slice(),
  };
}
