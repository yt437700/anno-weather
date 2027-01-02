/**
 * 天气数据的公共契约（第一版）。
 * ---------------------------------------------------------------------------
 * 约定（与后续 UI / 算法协作者对接时不得随意改动本文件的结构）：
 *   - `WeatherSnapshot` 是**规范化后的原始数据**（上游字段 → 本插件字段），
 *     不包含任何展示文案；缺失项用 `null` 表示，并同时登记到 `missing`；
 *   - 展示文案（"多云"、"东南风 2级" 等）由 `analysis.ts` 计算，不写回 Snapshot；
 *   - `WeatherState` 是数据层对外暴露的唯一状态对象，UI 只看它。
 *
 * 数据来源：Open-Meteo 公开接口（forecast + air-quality），无需 API Key。
 *   说明：当前 SDK 不提供网络能力，插件通过 Node 内置 https 直连接口；
 *   这与宿主既有的内置天气插件/class-rain 保持一致，不触碰宿主权限边界。
 */

import type { AlarmDataSource, AlarmItem } from "./alarm";

/** 天气图形类别（UI 据此在负责人的 SVG 符号表里选图） */
export type WeatherIconKind =
  | "clear"
  | "partly"
  | "cloudy"
  | "overcast"
  | "fog"
  | "rain"
  | "heavy-rain"
  | "snow"
  | "thunder"
  | "unknown";

/** 提醒卡图标类别 */
export type AlertIconKind = "rain" | "wind" | "temp" | "air" | "info";

/** 查询位置（默认海口美兰区，与宿主内置天气插件一致） */
export interface WeatherLocation {
  city: string;
  latitude: number;
  longitude: number;
  timezone: string;
}

/** 单个小时的预报（用于「未来 6 小时」） */
export interface HourlyPoint {
  /** 上游时间字符串（地点本地时间，形如 2026-12-27T14:00） */
  time: string;
  /** 0–23；解析失败为 null */
  hour: number | null;
  temperature: number | null;
  code: number | null;
  icon: WeatherIconKind;
  /** 降水概率（0–100） */
  precipProbability: number | null;
  /** 降水量（mm） */
  precipMm: number | null;
}

/** 每日预报（今天起） */
export interface DailyPoint {
  date: string;
  code: number | null;
  icon: WeatherIconKind;
  max: number | null;
  min: number | null;
  precipSum: number | null;
  precipProbabilityMax: number | null;
  /** 日出 / 日落（地点本地时间字符串，形如 2026-12-30T07:12）；缺失为 null */
  sunrise: string | null;
  sunset: string | null;
  /** 当日紫外线指数最大值；缺失为 null */
  uvIndexMax: number | null;
}

/**
 * 空气质量（中国 AQI，HJ 633-2012：六项污染物 IAQI 取最大值）。
 * PM2.5 / PM10 用 24 小时平均断点，O₃ / NO₂ / SO₂ / CO 用 1 小时平均断点；
 * 字段缺失时一律为 null（不参与该次计算，界面显示「—」，不得显示为 0）。
 */
export interface AirQuality {
  aqi: number;
  category: string;
  pm25: number | null;
  pm10: number | null;
  o3: number | null;
  no2: number | null;
  so2: number | null;
  co: number | null;
}

/** 规范化天气快照（单次获取的完整结果） */
export interface WeatherSnapshot {
  location: WeatherLocation;
  /** 抓取时刻（ISO UTC 字符串） */
  fetchedAt: string;
  /** 上游观测时间（地点本地时间字符串） */
  observedAt: string;
  temperature: number | null;
  apparentTemperature: number | null;
  humidity: number | null;
  code: number | null;
  /** 天气现象中文描述（由 WMO code 映射，未知码给 "未知"） */
  text: string;
  icon: WeatherIconKind;
  windKmh: number | null;
  windDirectionDeg: number | null;
  windGustKmh: number | null;
  /** 云量（0–100 %）；缺失为 null */
  cloudCover: number | null;
  /** 当前紫外线指数（0–12+）；缺失为 null */
  uvIndex: number | null;
  /** 未来 6 小时（第一项是当前小时） */
  hourly: HourlyPoint[];
  /** 今天起的最多 FORECAST_DAYS（7）天 */
  daily: DailyPoint[];
  /** 空气质量；接口失败或字段缺失时为 null */
  air: AirQuality | null;
  /**
   * 缺失 / 不可用的数据项（中文名）。数组非空即代表「数据不完整」，
   * UI 必须据此降级（显示 —）而不是假装数据齐全。
   */
  missing: string[];
}

/** 数据层阶段：初始化中 → 数据加载中 → 成功 / 失败 */
export type WeatherPhase = "initializing" | "loading" | "ready" | "error";

/**
 * 数据层对外状态。
 *   - `phase === "initializing"`：插件刚启动，还没读过缓存、也没发起请求；
 *   - `phase === "loading"`：正在取数（可能同时持有上一份 snapshot 用于占位）；
 *   - `phase === "ready"`：本次取数成功（source=live）或成功回落到缓存（source=cache）；
 *   - `phase === "error"`：取数失败。此时 snapshot 可能为 null（数据暂不可用），
 *     也可能是上一次成功的缓存（降级展示，stale 标明是否过期）。
 */
export interface WeatherState {
  phase: WeatherPhase;
  snapshot: WeatherSnapshot | null;
  source: "live" | "cache" | "none";
  /** 最近一次失败的原因（成功时为空串） */
  error: string;
  /** 当前 snapshot 是否已超过新鲜期（仅 source=cache 时可能为 true） */
  stale: boolean;
  /** 官方气象预警（和风天气 Weather Alert v1）；与天气快照分开，不进缓存 */
  alarms?: AlarmState;
  /** 每次状态变化 +1，UI 可据此跳过重复渲染 */
  revision: number;
}

/**
 * 官方气象预警状态。
 *   - `status === "ok"`：最近一次成功拿到列表（`items: []` 才是「当前没有预警」）；
 *   - `status === "error"`：最近一次取数失败；`items` 仍是上一次成功的结果（可能为空）。
 *   - `status === "idle"`：还没取过。
 */
export interface AlarmState {
  status: "idle" | "ok" | "error";
  items: AlarmItem[];
  error: string;
  /** 预警数据归因声明（和风天气要求与数据共同展示） */
  attributions?: string[];
  /** 预警数据源：qweather = 直连和风（环境变量 Key）；mirror = 公告栏方公共镜像（免 Key） */
  source?: AlarmDataSource;
  /** 最近一次成功获取的时刻（ms）；0 = 从未成功 */
  fetchedAt: number;
}
