/**
 * 视图模型：WeatherState → 界面直接可用的文本。
 * ---------------------------------------------------------------------------
 * 界面层（主页面浮窗 / 详情 Modal）都不自己拼文案，统一从这里取，保证两处
 * 状态描述一致（加载中 / 暂不可用 / 缓存 / 数据不完整）。
 *
 * 文本长度受负责人 HTML 的固定布局约束：这里是 nowrap 的固定宽度区域，
 * 文案都控制在与参考图相同的长度量级（过长的会被裁剪）。
 */

import { analyzeWeather, fmtNumber, fmtTemp, type WeatherAnalysis } from "../weather/analysis";
import type {
  AlertIconKind,
  HourlyPoint,
  WeatherIconKind,
  WeatherState,
} from "../weather/types";

export interface HourView {
  label: string;
  tempText: string;
  icon: WeatherIconKind;
  /** 图表用的温度数值（null = 缺失，不画点） */
  temperature: number | null;
}

export interface WeatherView {
  /** 状态版本号（与 WeatherState.revision 一致） */
  revision: number;
  // 主页面浮窗
  widgetIcon: WeatherIconKind;
  widgetTemp: string;
  widgetDesc: string;
  // 主天气卡
  heroIcon: WeatherIconKind;
  heroTempText: string;
  heroPill: string;
  heroMeta: string;
  heroSummaryHtml: string;
  // 提醒卡
  alertCountText: string;
  alertText: string;
  alertKind: AlertIconKind;
  // 未来 6 小时
  hours: HourView[];
  // 更多详情（固定顺序：降水 / 温度 / 风力 / 空气质量）
  detailRain: string;
  detailTemp: string;
  detailWind: string;
  detailAir: string;
  // 底部信息
  sourceText: string;
  updatedText: string;
}

const SOURCE_TEXT = "数据来源：Open-Meteo";
const EMPTY_TEMP = "--°";

function hourLabel(point: HourlyPoint, index: number): string {
  if (index === 0) return "现在";
  if (point.hour === null) return "—";
  return `${point.hour}时`;
}

/** 把任意字符串转义成可安全放进 innerHTML 的文本（文案都来自本插件，仍做一次防护） */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatUpdatedAt(iso: string, timezone: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "—";
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: timezone || "Asia/Shanghai",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return "—";
  }
}

/** 没有快照时的占位小时（保证 6 列始终有内容，布局不塌） */
function placeholderHours(): HourView[] {
  const list: HourView[] = [];
  for (let i = 0; i < 6; i += 1) {
    list.push({ label: i === 0 ? "现在" : "—", tempText: "—", icon: "unknown", temperature: null });
  }
  return list;
}

function hoursFromSnapshot(state: WeatherState): HourView[] {
  const snapshot = state.snapshot;
  if (!snapshot) return placeholderHours();
  const list: HourView[] = snapshot.hourly.slice(0, 6).map((point, index) => ({
    label: hourLabel(point, index),
    tempText: fmtTemp(point.temperature),
    icon: point.icon,
    temperature: point.temperature,
  }));
  while (list.length < 6) {
    list.push({ label: "—", tempText: "—", icon: "unknown", temperature: null });
  }
  return list;
}

function summaryHtml(state: WeatherState, analysis: WeatherAnalysis | null): string {
  if (state.snapshot && state.phase === "error") {
    return "显示缓存数据，<br>可能不是最新天气。";
  }
  if (state.snapshot && state.stale) {
    return "显示缓存数据，<br>可能不是最新天气。";
  }
  if (!analysis) {
    if (state.phase === "error") return "天气数据暂不可用，<br>请稍后重试。";
    return "正在获取天气数据…";
  }
  return `${escapeHtml(analysis.comfort)}，<br>${escapeHtml(analysis.outlook)}`;
}

/** 主入口：把天气状态转成界面文本 */
export function buildWeatherView(state: WeatherState): WeatherView {
  const snapshot = state.snapshot;
  const analysis = snapshot ? analyzeWeather(snapshot) : null;

  if (!snapshot || !analysis) {
    const unavailable = state.phase === "error";
    return {
      revision: state.revision,
      widgetIcon: "unknown",
      widgetTemp: EMPTY_TEMP,
      widgetDesc: unavailable ? "天气暂不可用" : "加载中",
      heroIcon: "unknown",
      heroTempText: "—",
      heroPill: unavailable ? "暂不可用" : "加载中",
      heroMeta: "体感 — · 最高 — · 最低 —",
      heroSummaryHtml: unavailable
        ? "天气数据暂不可用，<br>请稍后重试。"
        : "正在获取天气数据…",
      alertCountText: "—",
      alertText: unavailable ? "天气数据暂不可用，请稍后重试。" : "正在获取天气数据…",
      alertKind: "info",
      hours: placeholderHours(),
      detailRain: "—",
      detailTemp: "—",
      detailWind: "—",
      detailAir: "—",
      sourceText: SOURCE_TEXT,
      updatedText: "更新时间：—",
    };
  }

  const today = snapshot.daily.length > 0 ? snapshot.daily[0] : null;
  const fromCache = state.source === "cache";
  const widgetDesc = fromCache ? `${snapshot.text} · 缓存` : snapshot.text;

  return {
    revision: state.revision,
    widgetIcon: snapshot.icon,
    widgetTemp: snapshot.temperature === null ? EMPTY_TEMP : `${fmtNumber(snapshot.temperature)}°`,
    widgetDesc,
    heroIcon: snapshot.icon,
    heroTempText: fmtNumber(snapshot.temperature),
    heroPill: snapshot.text,
    heroMeta:
      `体感 ${fmtTemp(snapshot.apparentTemperature)} · ` +
      `最高 ${fmtTemp(today ? today.max : null)} · 最低 ${fmtTemp(today ? today.min : null)}`,
    heroSummaryHtml: summaryHtml(state, analysis),
    alertCountText: `${analysis.alertCount} 项`,
    alertText: analysis.alertText,
    alertKind: analysis.alertKind,
    hours: hoursFromSnapshot(state),
    detailRain: analysis.rainText,
    detailTemp: analysis.tempRangeText,
    detailWind: analysis.windText,
    detailAir: analysis.airText,
    sourceText: SOURCE_TEXT,
    updatedText:
      `更新时间：${formatUpdatedAt(snapshot.fetchedAt, snapshot.location.timezone)}` +
      (fromCache ? "（缓存）" : ""),
  };
}
