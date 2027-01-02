/**
 * 视图模型：WeatherState（+ 设置）→ 界面直接可用的文本 / 数据。
 * ---------------------------------------------------------------------------
 * 界面层（主页面浮窗 / 详情 Modal 各分页）都不自己拼文案，统一从这里取，
 * 保证各处状态描述一致（加载中 / 暂不可用 / 缓存 / 数据不完整）。
 *
 * 文本长度受负责人 HTML 的固定布局约束：今日页是 nowrap 的固定宽度区域，
 * 文案都控制在与参考图相同的长度量级（过长的会被裁剪）。
 * 「未来 / 趋势 / 空气 / 设置」分页使用本文件的 DayView / AirView / SettingsView，
 * 只包含真实数据或明确的缺失占位（null → 「—」），不编造数值与评价。
 */

import {
  kmhToBeaufort,
  primaryPollutantOf,
  uvLevelOf,
  weatherCodeText,
  windDirectionText,
} from "../weather/codes";
import { alarmTimeText } from "../weather/alarm";
import { DEFAULT_LOCATION } from "../weather/client";
import { analyzeWeather, fmtNumber, fmtTemp, type WeatherAnalysis } from "../weather/analysis";
import {
  DEFAULT_SETTINGS,
  REFRESH_MINUTE_OPTIONS,
  settingsKeyOf,
  type WeatherSettings,
} from "../weather/settings";
import type {
  AirQuality,
  AlertIconKind,
  DailyPoint,
  HourlyPoint,
  WeatherIconKind,
  WeatherSnapshot,
  WeatherState,
} from "../weather/types";
import { isNightHour, resolveSceneState, type SceneState } from "../weather/scene";

export interface HourView {
  night: boolean;
  label: string;
  tempText: string;
  icon: WeatherIconKind;
  /** 图表用的温度数值（null = 缺失，不画点） */
  temperature: number | null;
  /** 降水概率（0–100；null = 缺失，不画柱 / 不显示数值） */
  precipProbability: number | null;
}

/** 「未来」与「趋势」共用的每日预报视图 */
export interface DayView {
  /** 日期文本，如「12月28日」；解析失败为「—」 */
  dateText: string;
  /** 日期标签：今天 / 明天 / 周X（解析失败为「—」） */
  tagText: string;
  isToday: boolean;
  icon: WeatherIconKind;
  /** 天气描述（由 WMO code 映射；未知码「未知」） */
  text: string;
  min: number | null;
  max: number | null;
  minText: string;
  maxText: string;
  precipProbability: number | null;
  /** 「降水 70%」；缺失为「—」 */
  precipText: string;
}

export type AqiLevel = "great" | "good" | "light" | "medium" | "heavy" | "severe" | "unknown";

export interface PollutantView {
  key: string;
  name: string;
  /** 浓度取整文本；缺失为「—」 */
  valueText: string;
}

export interface AirView {
  /** 是否有空气质量数据（false → 页面显示「暂无数据」/「—」） */
  available: boolean;
  aqi: number | null;
  aqiText: string;
  category: string;
  level: AqiLevel;
  /** 首要污染物：PM2.5 / PM10 / O₃ / NO₂ / SO₂ / CO / 无 / — */
  primaryText: string;
  pollutants: PollutantView[];
}

export interface RefreshOptionView {
  minutes: number;
  label: string;
  selected: boolean;
}

export interface SettingsView {
  refreshMinutes: number;
  refreshOptions: RefreshOptionView[];
  widgetReminders: boolean;
  locationText: string;
  sourceText: string;
  /** 上次更新时间（无「更新时间：」前缀）；无数据为「—」 */
  updatedText: string;
  /** 当前数据状态：实时数据 / 缓存数据 / 加载中 / 暂不可用 */
  dataStateText: string;
  /** 设置页「气象预警」行的当前状态说明 */
  alarmStateText: string;
  /** 设置页角落预警来源与官方归因原文（用户 2027-01-02 拍板：来源放设置页角落） */
  attributionText: string;
}

/** 今日客观指标（全部是数值/时刻，不含任何行动建议） */
export interface TodayFactsView {
  /** 相对湿度："73%" 或 "—" */
  humidityText: string;
  /** 当前紫外线指数："1.1" 或 "—" */
  uvText: string;
  /** 紫外线档位 + 今日峰值："弱 · 今日最高 5.6（中等）" 或 "—" */
  uvSub: string;
  /** 日出 / 日落："07:12 / 18:09" 或 "—" */
  sunText: string;
  /** 云量："2%" 或 "—" */
  cloudText: string;
}

/** 首屏大字报（叠在校园情景左上，只写客观事实） */
export interface HeadlineView {
  /** 天气现象（如「多云」；无数据时为「加载中」/「暂不可用」） */
  pill: string;
  /** 实时气温数字（如「17」；缺失为「—」） */
  tempText: string;
  /** 最高 / 最低（如「最高 17° 最低 14°」；缺失为「—」） */
  rangeText: string;
}

/** 首屏主卡（Liquid Glass）：降水 + 四项核心客观指标 + 状态注记 */
export interface MainCardView {
  /** 未来 6 小时降水概率最高（如「70%」；缺失为「—」） */
  precipProbText: string;
  /** 预计降水量（未来 6 小时累计，如「预计降水量 1.9 mm」；缺失为「预计降水量 —」） */
  precipSumText: string;
  feelsText: string;
  feelsSub: string;
  /** 风力等级（如「4 级」；缺失为「—」） */
  windText: string;
  /** 风向 + 阵风（如「东南风 · 阵风 6 级」；缺失为「—」） */
  windSub: string;
  /** 空气质量等级 + AQI（如「优 44」；缺失为「—」） */
  airText: string;
  airSub: string;
  uvText: string;
  uvSub: string;
  /** 最高降水概率对应时段 */
  precipWindowText: string;
  /** 仅完整且有差异的序列标出峰值，所有并列时段共享标记。 */
  peakProbability: number | null;
  /** 状态注记：缓存 / 数据不完整 / 加载中 / 暂不可用；正常实时数据时为空串 */
  note: string;
}

export interface WeatherView {
  /** 状态版本号（与 WeatherState.revision 一致） */
  revision: number;
  /** 设置版本（设置变化时不进 WeatherState.revision，用这个键判断是否需要刷新设置页） */
  settingsKey: string;
  // 主页面浮窗
  widgetIcon: WeatherIconKind;
  widgetTemp: string;
  widgetDesc: string;
  /**
   * 浮窗统一内容区里的本地天气提示：浮窗会把它与天气主体放在同一显示区域交替展示。
   * 空数组 = 只静态显示天气主体；有 1 条时在天气主体与该提醒间交替；多条时依次轮播。
   * 这些提示是插件根据现有天气数值做的本地判断，不是官方气象预警。
   */
  widgetHints: string[];
  /** 浮窗右上角状态徽标（例如「缓存」）；空字符串不显示任何徽标 */
  widgetBadge: string;
  // 首屏：大字报（叠在校园情景左上）+ 主卡
  headline: HeadlineView;
  mainCard: MainCardView;
  /** 校园情景状态（天气档位 + 昼夜），只按时间段变化 */
  scene: SceneState;
  // 提醒卡
  alertCountText: string;
  alertText: string;
  alertKind: AlertIconKind;
  /** 首屏官方预警玻璃条（仅 status=ok 且确有官方预警时 show=true；和风天气数据） */
  heroAlert: { show: boolean; levelColor: string; title: string; timeText: string };
  /** 首屏/提醒卡可展开查看的预警正文（官方 description 原样；无官方预警为空串） */
  alertDetailText: string;
  // 未来 6 小时
  hours: HourView[];
  // 更多详情（固定顺序：降水 / 温度 / 风力 / 空气质量）
  detailRain: string;
  detailTemp: string;
  detailWind: string;
  detailAir: string;
  /** 今日客观指标（湿度 / 紫外线 / 日出日落 / 云量）——只给数值与档位，不给行动建议 */
  facts: TodayFactsView;
  // 底部信息
  sourceText: string;
  updatedText: string;
  // 分页数据（未来 / 趋势 / 空气 / 设置）
  /** 无数据时的占位说明（加载中 / 暂不可用） */
  emptyText: string;
  days: DayView[];
  air: AirView;
  settings: SettingsView;
}

const SOURCE_TEXT = "数据来源：Open-Meteo";
const EMPTY_TEMP = "--°C";

/**
 * 浮窗温度提示阈值（本地启发式，不是官方气象预警）：
 *   - 体感温度（缺失时用当前气温）< 12°C → 今天较冷
 *   - 体感温度 ≥ 26°C → 今天较热
 * 与 analysis.ts 的体感分档边界一致（<12 偏冷 / ≥26 偏热）。
 */
export const WIDGET_COLD_FEELS = 12;
export const WIDGET_HOT_FEELS = 26;
/** 浮窗降雨提示阈值：当天累计降水 ≥ 0.1mm，或任一降水概率 ≥ 50% */
export const WIDGET_RAIN_MM = 0.1;
export const WIDGET_RAIN_PROBABILITY = 50;

/** 浮窗只展示 1–2 个汉字的天气描述（完整描述仍在详情 Modal 里） */
export function shortWeatherText(icon: WeatherIconKind): string {
  switch (icon) {
    case "clear":
      return "晴";
    case "partly":
    case "cloudy":
      return "多云";
    case "overcast":
      return "阴";
    case "fog":
      return "雾";
    case "rain":
      return "雨";
    case "heavy-rain":
      return "大雨";
    case "snow":
      return "雪";
    case "thunder":
      return "雷雨";
    default:
      return "未知";
  }
}

function isFiniteNumber(value: number | null): value is number {
  return value !== null && Number.isFinite(value);
}

/** 当天是否有降雨依据（只看现有快照的降水字段，缺失时不猜测） */
function hasRainToday(snapshot: WeatherSnapshot): boolean {
  const today = snapshot.daily.length > 0 ? snapshot.daily[0] : null;
  if (today) {
    if (isFiniteNumber(today.precipSum) && today.precipSum >= WIDGET_RAIN_MM) return true;
    if (
      isFiniteNumber(today.precipProbabilityMax) &&
      today.precipProbabilityMax >= WIDGET_RAIN_PROBABILITY
    ) {
      return true;
    }
  }
  for (const point of snapshot.hourly) {
    if (
      isFiniteNumber(point.precipProbability) &&
      point.precipProbability >= WIDGET_RAIN_PROBABILITY
    ) {
      return true;
    }
    if (isFiniteNumber(point.precipMm) && point.precipMm > 0) return true;
  }
  return false;
}

/**
 * 浮窗轮播提示：仅依据现有天气数据计算，不引用、不虚构任何官方预警。
 * 顺序固定（温度在前、降雨在后），单条时静态展示，多条时由 widget.ts 轮播。
 */
export function widgetHintsForSnapshot(snapshot: WeatherSnapshot): string[] {
  const hints: string[] = [];
  const feels = snapshot.apparentTemperature ?? snapshot.temperature;
  if (isFiniteNumber(feels)) {
    if (feels < WIDGET_COLD_FEELS) hints.push("今天较冷");
    else if (feels >= WIDGET_HOT_FEELS) hints.push("今天较热");
  }
  if (hasRainToday(snapshot)) hints.push("今天有雨");
  return hints;
}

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
    list.push({
      label: i === 0 ? "现在" : "—",
      tempText: "—",
      icon: "unknown",
      night: false,
      temperature: null,
      precipProbability: null,
    });
  }
  return list;
}

function hourIsDark(time: string, hour: number | null, snapshot: WeatherSnapshot): boolean {
  const day = snapshot.daily.find((d) => d.date === time.slice(0, 10));
  const rise = hhmmOf(day?.sunrise ?? null);
  const set = hhmmOf(day?.sunset ?? null);
  const at = hhmmOf(time);
  if (at && rise && set && rise < set) return at < rise || at >= set;
  return hour !== null && isNightHour(hour);
}

function hoursFromSnapshot(state: WeatherState): HourView[] {
  const snapshot = state.snapshot;
  if (!snapshot) return placeholderHours();
  const list = snapshot.hourly.slice(0, 6).map((point, index) => ({
    label: hourLabel(point, index),
    tempText: fmtTemp(point.temperature),
    icon: point.icon,
    night: hourIsDark(point.time, point.hour, snapshot),
    temperature: point.temperature,
    precipProbability: point.precipProbability,
  }));
  while (list.length < 6) {
    list.push({
      label: "—",
      tempText: "—",
      icon: "unknown",
      night: false,
      temperature: null,
      precipProbability: null,
    });
  }
  return list;
}

// ---------------------------------------------------------------------------
// 分页数据：未来 / 趋势 / 空气 / 设置
// ---------------------------------------------------------------------------

const WEEKDAY_NAMES = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

interface DateParts {
  year: number;
  month: number;
  day: number;
}

function parseDateText(date: string): DateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

function dateKeyOf(parts: DateParts): string {
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

/** 以地点本地日期（observedAt 前 10 位）为「今天」，推导明天；解析失败返回空串 */
function dayKeys(observedAt: string): { today: string; tomorrow: string } {
  const today = /^\d{4}-\d{2}-\d{2}/.test(observedAt) ? observedAt.slice(0, 10) : "";
  if (!today) return { today: "", tomorrow: "" };
  const parts = parseDateText(today);
  if (!parts) return { today: "", tomorrow: "" };
  const next = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + 1));
  return {
    today,
    tomorrow: dateKeyOf({
      year: next.getUTCFullYear(),
      month: next.getUTCMonth() + 1,
      day: next.getUTCDate(),
    }),
  };
}

function dayViewOf(
  point: DailyPoint,
  index: number,
  todayKey: string,
  tomorrowKey: string,
): DayView {
  const parts = parseDateText(point.date);
  let weekday = "—";
  if (parts) {
    const day = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
    weekday = WEEKDAY_NAMES[day] ?? "—";
  }
  const isToday = todayKey ? point.date === todayKey : index === 0;
  const isTomorrow = tomorrowKey !== "" && point.date === tomorrowKey;
  const prob = point.precipProbabilityMax;
  return {
    dateText: parts ? `${parts.month}月${parts.day}日` : "—",
    tagText: isToday ? "今天" : isTomorrow ? "明天" : weekday,
    isToday,
    icon: point.icon,
    text: weatherCodeText(point.code),
    min: point.min,
    max: point.max,
    minText: fmtTemp(point.min),
    maxText: fmtTemp(point.max),
    precipProbability: prob,
    precipText: prob === null || !Number.isFinite(prob) ? "—" : `降水 ${Math.round(prob)}%`,
  };
}

function daysFromSnapshot(snapshot: WeatherSnapshot | null): DayView[] {
  if (!snapshot) return [];
  const keys = dayKeys(snapshot.observedAt);
  return snapshot.daily.map((point, index) => dayViewOf(point, index, keys.today, keys.tomorrow));
}

export function aqiLevelOf(aqi: number | null): AqiLevel {
  if (aqi === null || !Number.isFinite(aqi) || aqi < 0) return "unknown";
  if (aqi <= 50) return "great";
  if (aqi <= 100) return "good";
  if (aqi <= 150) return "light";
  if (aqi <= 200) return "medium";
  if (aqi <= 300) return "heavy";
  return "severe";
}

const POLLUTANT_DEFS: ReadonlyArray<{
  key: keyof Pick<AirQuality, "pm25" | "pm10" | "o3" | "no2" | "so2" | "co">;
  name: string;
}> = [
  { key: "pm25", name: "PM2.5" },
  { key: "pm10", name: "PM10" },
  { key: "o3", name: "O₃" },
  { key: "no2", name: "NO₂" },
  { key: "so2", name: "SO₂" },
  { key: "co", name: "CO" },
];

function pollutantText(value: number | null | undefined): string {
  // 旧缓存快照可能没有新增污染物字段（undefined）→ 与缺失一样显示「—」，不显示 0
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return fmtNumber(value);
}

/** "2026-12-30T07:12" → "07:12"；解析失败返回 null */
function hhmmOf(iso: string | null): string | null {
  if (!iso) return null;
  const m = /T(\d{2}:\d{2})/.exec(iso);
  return m ? m[1] : null;
}

function emptyFacts(): TodayFactsView {
  return { humidityText: "—", uvText: "—", uvSub: "—", sunText: "—", cloudText: "—" };
}

/** 缓存里可能是旧版快照（没有新字段）：统一把 undefined 归成 null */
function numberOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** 今日客观指标：只拼数值、时刻与国标档位，不出现任何建议 / 结论 */
function factsOf(snapshot: WeatherSnapshot): TodayFactsView {
  const today = snapshot.daily.length > 0 ? snapshot.daily[0] : null;

  const humidity = numberOrNull(snapshot.humidity);
  const humidityText = humidity === null ? "—" : `${fmtNumber(humidity)}%`;

  const uv = numberOrNull(snapshot.uvIndex);
  const uvText = uv === null ? "—" : uv.toFixed(1);
  const uvMax = today ? numberOrNull(today.uvIndexMax) : null;
  let uvSub = "—";
  if (uv !== null) {
    uvSub = uvLevelOf(uv);
    if (uvMax !== null) uvSub += ` · 今日最高 ${uvMax.toFixed(1)}（${uvLevelOf(uvMax)}）`;
  }

  const rise = today ? hhmmOf(today.sunrise ?? null) : null;
  const set = today ? hhmmOf(today.sunset ?? null) : null;
  const sunText = rise && set ? `${rise} / ${set}` : rise || set || "—";

  const cloud = numberOrNull(snapshot.cloudCover);
  const cloudText = cloud === null ? "—" : `${fmtNumber(cloud)}%`;

  return { humidityText, uvText, uvSub, sunText, cloudText };
}

function airViewOf(air: AirQuality | null): AirView {
  if (!air) {
    return {
      available: false,
      aqi: null,
      aqiText: "—",
      category: "暂无数据",
      level: "unknown",
      primaryText: "—",
      pollutants: POLLUTANT_DEFS.map((def) => ({ key: def.key, name: def.name, valueText: "—" })),
    };
  }
  const primary = primaryPollutantOf(air);
  return {
    available: true,
    aqi: air.aqi,
    aqiText: fmtNumber(air.aqi),
    category: air.category,
    level: aqiLevelOf(air.aqi),
    primaryText: primary === null ? "—" : primary,
    pollutants: POLLUTANT_DEFS.map((def) => ({
      key: def.key,
      name: def.name,
      valueText: pollutantText(air[def.key]),
    })),
  };
}

function alarmStateTextOf(state: WeatherState): string {
  const alarms = state.alarms;
  if (!alarms || alarms.status === "idle") return "尚未获取";
  if (alarms.status === "ok") return alarms.items.length > 0 ? `${alarms.items.length} 条生效中` : "当前无生效预警";
  if (alarms.items.length > 0) return `${alarms.items.length} 条（上次结果，本次未更新）`;
  if (/不在预警镜像支持|预警镜像暂无/.test(alarms.error)) return "该城市暂无预警源（不影响其他天气数据）";
  if (/未配置|API Host/.test(alarms.error)) return "未配置（不影响其他天气数据）";
  return "本次未获取成功";
}

export function alarmAttributionTextOf(state: WeatherState): string {
  const alarms = state.alarms;
  const attrs = Array.isArray(alarms?.attributions) ? alarms!.attributions.filter((s) => typeof s === "string" && s.trim()) : [];
  const everSucceeded = alarms?.status === "ok" || attrs.length > 0 || (alarms?.items.length ?? 0) > 0;
  const head = everSucceeded ? "预警数据来源：和风天气" : "预警数据源：和风天气（尚未获取到数据）";
  return attrs.length > 0 ? [head, ...attrs].join("\n") : head;
}

function settingsViewOf(
  settings: WeatherSettings,
  state: WeatherState,
  snapshot: WeatherSnapshot | null,
): SettingsView {
  const fromCache = state.source === "cache";
  let updatedText = "—";
  let dataStateText = "加载中";
  if (snapshot) {
    updatedText =
      formatUpdatedAt(snapshot.fetchedAt, snapshot.location.timezone) + (fromCache ? "（缓存）" : "");
    dataStateText = fromCache ? "缓存数据" : "实时数据";
  } else if (state.phase === "error") {
    dataStateText = "暂不可用";
  }
  return {
    refreshMinutes: settings.refreshMinutes,
    refreshOptions: REFRESH_MINUTE_OPTIONS.map((minutes) => ({
      minutes,
      label: `${minutes} 分钟`,
      selected: minutes === settings.refreshMinutes,
    })),
    widgetReminders: settings.widgetReminders,
    locationText: snapshot?.location.city || DEFAULT_LOCATION.city,
    sourceText: SOURCE_TEXT,
    updatedText,
    dataStateText,
    alarmStateText: alarmStateTextOf(state),
    attributionText: alarmAttributionTextOf(state),
  };
}

/** 预警名称 → 提醒卡图标类别（只决定图标，不改文案） */
function alertKindOfSignal(signal: string): AlertIconKind {
  if (/暴雨|雷|阵雨|雨|冰雹/.test(signal)) return "rain";
  if (/台风|大风|风/.test(signal)) return "wind";
  if (/高温|低温|寒潮|霜冻|寒冷|热/.test(signal)) return "temp";
  if (/空气|霾|沙尘|臭氧|污染/.test(signal)) return "air";
  return "info";
}

/**
 * 提醒卡内容：官方预警优先（原样转述标题），没有官方预警时退回本地客观要点。
 *   - 有官方预警：`countText = "N 条预警"`，`text` = 官方标题原文（不改写、不追加建议）；
 *   - 取数失败且无历史结果：`countText = "官方预警未获取"`（≠「无预警」）；
 *   - 成功且为空：`countText = "无官方预警"`；
 *   - 还没取过：沿用本地要点计数。
 */
function alertCardOf(
  state: WeatherState,
  analysis: WeatherAnalysis | null,
  fallbackText: string,
): { countText: string; text: string; kind: AlertIconKind } {
  const alarms = state.alarms;
  const items = alarms?.items ?? [];
  if (items.length > 0) {
    return {
      countText: alarms?.status === "error" ? `${items.length} 条预警（非实时）` : `${items.length} 条预警`,
      text: items[0].title,
      kind: alertKindOfSignal(items[0].signal),
    };
  }
  const text = analysis?.alertText ?? fallbackText;
  const kind = analysis?.alertKind ?? "info";
  if (alarms && alarms.status === "error") {
    return { countText: "官方预警未获取", text, kind };
  }
  if (alarms && alarms.status === "ok") {
    return { countText: "无官方预警", text, kind };
  }
  return {
    countText: analysis ? `${analysis.alertCount} 项` : "—",
    text,
    kind,
  };
}

function headlineOf(snapshot: WeatherSnapshot): HeadlineView {
  const today = snapshot.daily.length > 0 ? snapshot.daily[0] : null;
  return {
    pill: snapshot.text,
    tempText: fmtNumber(snapshot.temperature),
    rangeText: `最高 ${fmtTemp(today ? today.max : null)} 最低 ${fmtTemp(today ? today.min : null)}`,
  };
}

function emptyHeadline(unavailable: boolean): HeadlineView {
  return {
    pill: unavailable ? "暂不可用" : "加载中",
    tempText: "—",
    rangeText: "最高 — 最低 —",
  };
}

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * 首屏主卡：降水（未来 6 小时最高概率 + 未来 6 小时预计降水量）+ 四项客观指标。
 * 全部取自 snapshot 的真实数值；缺失一律「—」，不编造。
 */
function mainCardOf(
  state: WeatherState,
  snapshot: WeatherSnapshot,
  analysis: WeatherAnalysis,
): MainCardView {
  const hours = snapshot.hourly.slice(0, 6);
  const probabilities = hours
    .map((point) => finiteOrNull(point.precipProbability))
    .filter((value): value is number => value !== null);
  const probMax = probabilities.length > 0 ? Math.max(...probabilities) : null;
  const precipMm = hours
    .map((point) => finiteOrNull(point.precipMm))
    .filter((value): value is number => value !== null);
  const precipSum = precipMm.length === 6 ? precipMm.reduce((sum, value) => sum + value, 0) : null;

  const temperature = finiteOrNull(snapshot.temperature);
  const feels = finiteOrNull(snapshot.apparentTemperature);
  const windLevel = kmhToBeaufort(snapshot.windKmh);
  const gustLevel = kmhToBeaufort(snapshot.windGustKmh);
  const windParts: string[] = [];
  if (finiteOrNull(snapshot.windDirectionDeg) !== null) {
    windParts.push(windDirectionText(snapshot.windDirectionDeg));
  }
  if (gustLevel !== null) windParts.push(`阵风 ${gustLevel} 级`);

  let note = "";
  if (state.source === "cache" || state.phase === "error" || state.stale) {
    note = "显示缓存数据，可能不是最新天气。";
  } else if (!analysis.complete) {
    const missing = analysis.missing.length > 0 ? `：缺少 ${analysis.missing.join("、")}` : "";
    note = `数据不完整${missing}`;
  }

  const peaks = hours.flatMap((p, i) => p.precipProbability === probMax ? [hourLabel(p, i)] : []);
  const precipWindowText =
    probMax === null ? "—"
      : probabilities.length < 6 ? "部分时段缺测"
      : peaks.length === 6 ? "各时段相同"
      : peaks.length <= 2 ? peaks.join("、")
      : `${peaks[0]}等 ${peaks.length} 个时段`;
  const delta = temperature === null || feels === null ? null : Math.round(feels) - Math.round(temperature);
  const uv = numberOrNull(snapshot.uvIndex);
  const peakUv = numberOrNull(snapshot.daily[0]?.uvIndexMax);

  return {
    precipProbText: probMax === null ? "—" : `${Math.round(probMax)}%`,
    precipSumText: precipSum === null ? "预计降水量 —" : `预计降水量 ${precipSum.toFixed(1)} mm`,
    precipWindowText,
    peakProbability: probabilities.length === 6 && peaks.length < 6 ? probMax : null,
    feelsText: fmtTemp(feels),
    feelsSub: delta === null ? "" : delta === 0 ? "与气温相同" : `比气温${delta > 0 ? "高" : "低"} ${Math.abs(delta)}°`,
    windText: windLevel === null ? "—" : `${windLevel} 级`,
    windSub: windParts.length > 0 ? windParts.join(" · ") : "—",
    airText: snapshot.air?.category ?? "—",
    airSub: snapshot.air ? `AQI ${fmtNumber(snapshot.air.aqi)}` : "暂无数据",
    uvText: uv === null ? "—" : uvLevelOf(uv),
    uvSub: peakUv === null ? "" : `今日最高 · ${uvLevelOf(peakUv)}`,
    note,
  };
}

function emptyMainCard(unavailable: boolean): MainCardView {
  return {
    precipProbText: "—",
    precipSumText: "预计降水量 —",
    precipWindowText: "—",
    peakProbability: null,
    feelsText: "—",
    feelsSub: "",
    windText: "—",
    windSub: "—",
    airText: "—",
    airSub: "暂无数据",
    uvText: "—",
    uvSub: "",
    note: unavailable ? "天气数据暂不可用，请稍后重试。" : "正在获取天气数据…",
  };
}


function levelColorKey(level: string, colorCode?: string): string {
  const c = String(colorCode || "").toLowerCase();
  if (c === "red" || c === "orange" || c === "yellow" || c === "blue") return c;
  if (c === "amber") return "orange";
  if (level === "红色") return "red";
  if (level === "橙色") return "orange";
  if (level === "黄色") return "yellow";
  if (level === "蓝色") return "blue";
  return "unknown";
}

function heroAlertOf(state: WeatherState): WeatherView["heroAlert"] {
  const alarms = state.alarms;
  const items = alarms ? alarms.items : [];
  if (items.length === 0) return { show: false, levelColor: "blue", title: "", timeText: "" };
  const first = items[0];
  return {
    show: true,
    levelColor: levelColorKey(first.level, first.colorCode),
    title: first.title,
    timeText: [first.time ? `${alarmTimeText(first.time)} 发布` : "", alarms?.status === "error" ? "非实时" : ""].filter(Boolean).join(" · "),
  };
}

function alertDetailTextOf(state: WeatherState): string {
  const alarms = state.alarms;
  const items = alarms ? alarms.items : [];
  if (items.length === 0) return "";
  return items
    .map((item, idx) => {
      const body = item.body || item.title;
      if (items.length === 1) return body;
      const meta = [item.issuer, item.time].filter(Boolean).join(" " );
      return `【${idx + 1}】${item.title}` + (meta ? `（${meta}）` : "") + "\n" + body;
    })
    .join("\n\n");
}

/** 下方「降水预报」统一未来 6 小时口径（不再与首屏全天口径打架） */
function detailRain6hOf(card: MainCardView): string {
  if (card.precipProbText === "—") return "未来 6 小时降水数据暂缺";
  const sum = card.precipSumText.replace(/^预计降水量\s*/, "");
  return `6 小时最高 ${card.precipProbText}，累计 ${sum}`;
}

/** 主入口：把天气状态 + 设置转成界面文本 */
export function buildWeatherView(
  state: WeatherState,
  settings: WeatherSettings = DEFAULT_SETTINGS,
): WeatherView {
  const snapshot = state.snapshot;
  const analysis = snapshot ? analyzeWeather(snapshot) : null;
  const settingsView = settingsViewOf(settings, state, snapshot);
  const settingsKey = settingsKeyOf(settings);
  const emptyText =
    state.phase === "error" ? "天气数据暂不可用，请稍后重试。" : "正在获取天气数据…";

  // 官方预警独立于天气快照，主源离线时仍须完整展示。
  const alertCard = alertCardOf(state, analysis, emptyText);
  if (!snapshot || !analysis) {
    const unavailable = state.phase === "error";
    return {
      revision: state.revision,
      settingsKey,
      widgetIcon: "unknown",
      widgetTemp: EMPTY_TEMP,
      widgetDesc: unavailable ? "天气暂不可用" : "加载中",
      widgetHints: [],
      widgetBadge: "",
      headline: emptyHeadline(unavailable),
      mainCard: emptyMainCard(unavailable),
      scene: resolveSceneState(null),
      alertCountText: alertCard.countText,
      alertText: alertCard.text,
      alertKind: alertCard.kind,
      heroAlert: heroAlertOf(state),
      alertDetailText: alertDetailTextOf(state),
      hours: placeholderHours(),
      detailRain: "—",
      detailTemp: "—",
      detailWind: "—",
      detailAir: "—",
      facts: emptyFacts(),
      sourceText: SOURCE_TEXT,
      updatedText: "更新时间：—",
      emptyText,
      days: [],
      air: airViewOf(null),
      settings: settingsView,
    };
  }

  const fromCache = state.source === "cache";
  const mainCard = mainCardOf(state, snapshot, analysis);

  return {
    revision: state.revision,
    settingsKey,
    widgetIcon: snapshot.icon,
    widgetTemp:
      snapshot.temperature === null ? EMPTY_TEMP : `${fmtNumber(snapshot.temperature)}°C`,
    widgetDesc: shortWeatherText(snapshot.icon),
    widgetHints: settings.widgetReminders ? widgetHintsForSnapshot(snapshot) : [],
    widgetBadge: fromCache ? "缓存" : "",
    headline: headlineOf(snapshot),
    mainCard,
    scene: resolveSceneState(snapshot),
    alertCountText: alertCard.countText,
    alertText: alertCard.text,
    alertKind: alertCard.kind,
    heroAlert: heroAlertOf(state),
    alertDetailText: alertDetailTextOf(state),
    hours: hoursFromSnapshot(state),
    detailRain: detailRain6hOf(mainCard),
    detailTemp: analysis.tempRangeText,
    detailWind: analysis.windText,
    detailAir: analysis.airText,
    facts: factsOf(snapshot),
    sourceText: SOURCE_TEXT,
    updatedText:
      `更新时间：${formatUpdatedAt(snapshot.fetchedAt, snapshot.location.timezone)}` +
      (fromCache ? "（缓存）" : ""),
    emptyText,
    days: daysFromSnapshot(snapshot),
    air: airViewOf(snapshot.air),
    settings: settingsView,
  };
}
