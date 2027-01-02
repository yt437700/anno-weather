/**
 * 天气数据获取（Open-Meteo 公开接口）。
 * ---------------------------------------------------------------------------
 * 边界说明：
 *   - 当前 Anno Plugin SDK 没有网络 API（SDK-API 参考里没有请求能力），
 *     这里用 Node 内置的 `node:https` 直接请求公开 HTTPS 接口，和宿主既有
 *     weather / class-rain 插件做法一致；不使用 `electron`、不读本地文件、
 *     不绕过 SDK 的 DOM / 存储 / 日志权限（那些仍然全部走 anno.*）。
 *   - 网络层被抽成 `HttpJson` 注入，单元测试可以直接替换，不需要真实网络。
 *   - 任何响应字段缺失都不抛错：能解析多少就解析多少，并把缺失项登记到
 *     `snapshot.missing`（"数据不完整"状态由上层据此判断）。
 */

import {
  computeChinaAqi,
  aqiCategory,
  weatherCodeText,
  weatherIconKind,
} from "./codes";
import type {
  AirQuality,
  DailyPoint,
  HourlyPoint,
  WeatherLocation,
  WeatherSnapshot,
} from "./types";

export type JsonResult = { ok: true; value: unknown } | { ok: false; reason: string };

/** 可注入的 JSON GET 实现（默认走 node:https） */
export type HttpJson = (
  url: string,
  timeoutMs?: number,
  headers?: Record<string, string>,
) => Promise<JsonResult>;

export const REQUEST_TIMEOUT_MS = 15000;
/** 每日预报天数（「未来」页面按天展示；Open-Meteo 的每日接口直接支持 7 天） */
export const FORECAST_DAYS = 7;
export const HOURLY_COUNT = 6;

/** 默认位置：海口美兰区（与宿主内置天气插件的默认值一致） */
export const DEFAULT_LOCATION: WeatherLocation = {
  city: "海口美兰区",
  latitude: 20.0288,
  longitude: 110.3666,
  timezone: "Asia/Shanghai",
};

const FORECAST_BASE = "https://api.open-meteo.com";
const AIR_QUALITY_BASE = "https://air-quality-api.open-meteo.com";

function errorText(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message?: unknown }).message);
  }
  return String(error);
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

// ---------------------------------------------------------------------------
// URL 组装
// ---------------------------------------------------------------------------

function safeTimezone(value: string): string {
  return /^[A-Za-z_]+(?:\/[A-Za-z_+-]+)*$/.test(value) ? value : "Asia/Shanghai";
}

/** 天气预报请求（当前实况 + 逐小时 + 每日） */
export function buildForecastUrl(location: WeatherLocation): string {
  const query = [
    `latitude=${encodeURIComponent(location.latitude)}`,
    `longitude=${encodeURIComponent(location.longitude)}`,
    "current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,uv_index",
    "hourly=temperature_2m,weather_code,precipitation_probability,precipitation",
    "daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,uv_index_max,sunrise,sunset",
    `forecast_days=${FORECAST_DAYS}`,
    `timezone=${encodeURIComponent(safeTimezone(location.timezone))}`,
  ].join("&");
  return `${FORECAST_BASE}/v1/forecast?${query}`;
}

/** 空气质量请求（六项污染物均参与 AQI 计算） */
export function buildAirQualityUrl(location: WeatherLocation): string {
  const query = [
    `latitude=${encodeURIComponent(location.latitude)}`,
    `longitude=${encodeURIComponent(location.longitude)}`,
    "current=pm2_5,pm10,ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide",
    `timezone=${encodeURIComponent(safeTimezone(location.timezone))}`,
  ].join("&");
  return `${AIR_QUALITY_BASE}/v1/air-quality?${query}`;
}

// ---------------------------------------------------------------------------
// 响应解析
// ---------------------------------------------------------------------------

function parseProbability(value: unknown): number | null {
  const probability = toFiniteNumber(value);
  return probability !== null && probability >= 0 && probability <= 100 ? probability : null;
}

function parseRainAmount(value: unknown): number | null {
  const mm = toFiniteNumber(value);
  return mm !== null && mm >= 0 ? mm : null;
}

function parseHourly(
  hourlyBlock: Record<string, unknown>,
  observedAt: string,
): HourlyPoint[] {
  const times = asArray(hourlyBlock.time).map(asText);
  if (times.length === 0) return [];
  const temperatures = asArray(hourlyBlock.temperature_2m);
  const codes = asArray(hourlyBlock.weather_code);
  const probs = asArray(hourlyBlock.precipitation_probability);
  const precips = asArray(hourlyBlock.precipitation);

  // 从「当前观测小时」开始取（observedAt 形如 2026-12-27T02:30）
  // 第一个点在所有视图都标为「现在」，缺当前小时不能拿过去或未来的时段替代。
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:/.test(observedAt)) return [];
  const currentHour = observedAt.slice(0, 13) + ":00";
  // 按当地时间字符串匹配。UTC 仅用于推进日历标签，不用于转换地点时区。
  const currentLabelMs = Date.parse(currentHour + ":00Z");
  if (!Number.isFinite(currentLabelMs)) return [];
  const start = times.indexOf(currentHour);
  if (start < 0) return [];

  const points: HourlyPoint[] = [];
  for (let i = start; i < times.length && points.length < HOURLY_COUNT; i += 1) {
    const expected = new Date(currentLabelMs + points.length * 3_600_000).toISOString().slice(0, 16);
    // 遇到断档或乱序，保留已确认的连续前缀，其余由视图显示缺测。
    if (times[i] !== expected) break;
    const code = toFiniteNumber(codes[i]);
    const codeInt = code === null ? null : Math.round(code);
    points.push({
      time: times[i],
      hour: /^\d{4}-\d{2}-\d{2}T(\d{2}):/.test(times[i])
        ? Number(times[i].slice(11, 13))
        : null,
      temperature: toFiniteNumber(temperatures[i]),
      code: codeInt,
      icon: weatherIconKind(codeInt),
      precipProbability: parseProbability(probs[i]),
      precipMm: parseRainAmount(precips[i]),
    });
  }
  return points;
}

function parseDaily(dailyBlock: Record<string, unknown>): DailyPoint[] {
  const dates = asArray(dailyBlock.time).map(asText);
  const codes = asArray(dailyBlock.weather_code);
  const maxes = asArray(dailyBlock.temperature_2m_max);
  const mins = asArray(dailyBlock.temperature_2m_min);
  const sums = asArray(dailyBlock.precipitation_sum);
  const probs = asArray(dailyBlock.precipitation_probability_max);
  const uvMaxes = asArray(dailyBlock.uv_index_max);
  const sunrises = asArray(dailyBlock.sunrise).map(asText);
  const sunsets = asArray(dailyBlock.sunset).map(asText);

  const days: DailyPoint[] = [];
  for (let i = 0; i < Math.min(dates.length, FORECAST_DAYS); i += 1) {
    const code = toFiniteNumber(codes[i]);
    const codeInt = code === null ? null : Math.round(code);
    days.push({
      date: dates[i],
      code: codeInt,
      icon: weatherIconKind(codeInt),
      max: toFiniteNumber(maxes[i]),
      min: toFiniteNumber(mins[i]),
      precipSum: parseRainAmount(sums[i]),
      precipProbabilityMax: parseProbability(probs[i]),
      sunrise: sunrises[i] ? sunrises[i] : null,
      sunset: sunsets[i] ? sunsets[i] : null,
      uvIndexMax: toFiniteNumber(uvMaxes[i]),
    });
  }
  return days;
}

/**
 * 解析天气预报响应。完全无法解析（既无当前温度也无每日/逐小时预报）时返回 null。
 */
export function parseForecast(
  payload: unknown,
  location: WeatherLocation,
  fetchedAt: string = new Date().toISOString(),
): WeatherSnapshot | null {
  try {
    const root = asRecord(payload);
    const current = asRecord(root.current);
    const hourlyBlock = asRecord(root.hourly);
    const dailyBlock = asRecord(root.daily);

    const rawCode = toFiniteNumber(current.weather_code);
    const code = rawCode === null ? null : Math.round(rawCode);
    const observedAt = asText(current.time);

    const hourly = parseHourly(hourlyBlock, observedAt);
    const daily = parseDaily(dailyBlock);

    const temperature = toFiniteNumber(current.temperature_2m);
    if (temperature === null && hourly.length === 0 && daily.length === 0) {
      return null;
    }

    const snapshot: WeatherSnapshot = {
      location,
      fetchedAt,
      observedAt,
      temperature,
      apparentTemperature: toFiniteNumber(current.apparent_temperature),
      humidity: toFiniteNumber(current.relative_humidity_2m),
      code,
      text: weatherCodeText(code),
      icon: weatherIconKind(code),
      windKmh: toFiniteNumber(current.wind_speed_10m),
      windDirectionDeg: toFiniteNumber(current.wind_direction_10m),
      windGustKmh: toFiniteNumber(current.wind_gusts_10m),
      cloudCover: toFiniteNumber(current.cloud_cover),
      uvIndex: toFiniteNumber(current.uv_index),
      hourly,
      daily,
      air: null,
      missing: [],
    };

    // 缺失项登记：UI 必须据此显示「—」并说明数据不完整，而不是编造数值。
    const missing: string[] = [];
    if (snapshot.temperature === null) missing.push("当前气温");
    if (snapshot.apparentTemperature === null) missing.push("体感温度");
    if (snapshot.humidity === null) missing.push("相对湿度");
    if (snapshot.windKmh === null) missing.push("风速");
    if (snapshot.hourly.length < HOURLY_COUNT) missing.push("逐小时预报");
    if (snapshot.daily.length === 0) missing.push("每日预报");
    snapshot.missing = missing;
    return snapshot;
  } catch {
    return null;
  }
}

/** 解析空气质量响应；字段缺失返回 null（上层按「空气质量暂无数据」处理） */
export function parseAirQuality(payload: unknown): AirQuality | null {
  try {
    const root = asRecord(payload);
    const current = asRecord(root.current);
    const pm25 = toFiniteNumber(current.pm2_5);
    const pm10 = toFiniteNumber(current.pm10);
    const o3 = toFiniteNumber(current.ozone);
    const no2 = toFiniteNumber(current.nitrogen_dioxide);
    const so2 = toFiniteNumber(current.sulphur_dioxide);
    const co = toFiniteNumber(current.carbon_monoxide);
    // 六项污染物一起算国标 AQI（O3 必须参与：海口首要污染物多为 O3）
    const aqi = computeChinaAqi({ pm25, pm10, o3, no2, so2, co });
    if (aqi === null) return null;
    return { aqi, category: aqiCategory(aqi), pm25, pm10, o3, no2, so2, co };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 网络（node:https）
// ---------------------------------------------------------------------------

/**
 * node:https 的最小结构类型（插件工程不装 @types/node，只声明本文件实际用到的成员）。
 * 用具体成员类型而不是 any，保持 strict 类型检查有效。
 */
interface HttpsResponseLike {
  statusCode?: number;
  headers?: Record<string, string | string[] | undefined>;
  on(
    event: "data",
    cb: (chunk: { length?: number; toString?: (enc?: string) => string }) => void,
  ): void;
  on(event: "end", cb: () => void): void;
  on(event: "error", cb: (error: unknown) => void): void;
  on(event: "aborted", cb: () => void): void;
  destroy?(): void;
}

interface HttpsRequestLike {
  on(event: "error", cb: (error: unknown) => void): void;
  destroy(): void;
  end(): void;
}

interface HttpsModuleLike {
  get(
    url: string,
    options: Record<string, unknown>,
    cb: (response: HttpsResponseLike) => void,
  ): HttpsRequestLike;
}

// ---------------------------------------------------------------------------
// 响应字节收集与 gzip / deflate 解压（和风 v1 网关强制返回 Content-Encoding: gzip，
// 即使客户端声明 accept-encoding: identity 也不解压；不处理的话 JSON.parse 必失败）
// ---------------------------------------------------------------------------

const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

interface ZlibLike {
  gunzipSync(buffer: unknown, options: { maxOutputLength: number }): { toString(enc: string): string };
  inflateSync(buffer: unknown, options: { maxOutputLength: number }): { toString(enc: string): string };
}
interface BufferCtorLike {
  isBuffer(value: unknown): boolean;
  from(value: string, encoding?: string): unknown;
  concat(list: unknown[]): unknown;
}
interface DecodedBufLike {
  length: number;
  toString(enc: string): string;
  readUInt8(offset: number): number;
}

/**
 * 收集响应原始字节并按需解压（gzip / deflate / 纯文本 UTF-8）。
 * 注意：和风网关即使收到 accept-encoding: identity 也会返回 Content-Encoding: gzip，
 * 所以必须按 content-encoding 或 gzip 魔数（0x1f 0x8b）解压；同时兼容测试桩传入的非 Buffer 块。
 */
function readResponseText(
  response: HttpsResponseLike,
  timeoutMs: number,
  onDone: (text: string) => void,
  onFail: (reason: string) => void,
): void {
  const chunks: unknown[] = [];
  let byteLength = 0;
  let settled = false;
  const timer = setTimeout(() => {
    if (settled) return;
    settled = true;
    onFail(`请求超时（${timeoutMs}ms）`);
  }, timeoutMs);
  const done = (fn: () => void) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    fn();
  };
  response.on("data", (chunk: unknown) => {
    if (settled) return;
    const len = (chunk as { length?: number })?.length ?? 0;
    byteLength += len;
    if (byteLength > MAX_RESPONSE_BYTES) {
      done(() => onFail("响应体过大"));
      try { response.destroy?.(); } catch { /* ignore */ }
      return;
    }
    chunks.push(chunk);
  });
  response.on("end", () => {
    done(() => {
      try {
        const zlib = require("node:zlib") as ZlibLike;
        const BufferLike = (require("node:buffer") as { Buffer: BufferCtorLike }).Buffer;
        const realChunks = chunks.map((c) =>
          BufferLike.isBuffer(c)
            ? c
            : BufferLike.from(String((c as { toString?(enc?: string): string })?.toString?.("utf8") ?? "") as string, "utf8"),
        );
        const buf = BufferLike.concat(realChunks) as DecodedBufLike;
        const headers = response.headers || {};
        const encRaw = headers["content-encoding"];
        const encoding = String(Array.isArray(encRaw) ? encRaw.join(",") : (encRaw || "")).toLowerCase();
        const isGzipMagic = buf.length >= 2 && buf.readUInt8(0) === 0x1f && buf.readUInt8(1) === 0x8b;
        const limits = { maxOutputLength: MAX_RESPONSE_BYTES };
        if (encoding.includes("gzip") || isGzipMagic) {
          onDone(zlib.gunzipSync(buf, limits).toString("utf8"));
        } else if (encoding.includes("deflate")) {
          onDone(zlib.inflateSync(buf, limits).toString("utf8"));
        } else {
          onDone(buf.toString("utf8"));
        }
      } catch (error) {
        onFail(`响应解压失败：${errorText(error)}`);
      }
    });
  });
  response.on("error", () => done(() => onFail("读取响应流失败")));
  response.on("aborted", () => done(() => onFail("响应被中断")));
}

/** 默认实现：Node 内置 https，带超时、响应体上限与 JSON 解析错误归一 */
export const defaultHttpJson: HttpJson = (url, timeoutMs = REQUEST_TIMEOUT_MS, extraHeaders) =>
  new Promise<JsonResult>((resolve) => {
    let settled = false;
    let request: HttpsRequestLike | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const finish = (result: JsonResult): void => {
      if (settled) return;
      settled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      try {
        request?.destroy();
      } catch {
        // 销毁失败不影响结果
      }
      resolve(result);
    };

    try {
      // 插件工程不安装 @types/node，这里只声明用到的极小面。
      const https = require("node:https") as HttpsModuleLike;

      timer = setTimeout(() => {
        finish({ ok: false, reason: `请求超时（${timeoutMs}ms）` });
      }, timeoutMs);

      const headers: Record<string, string> = {
        accept: "application/json",
        "accept-encoding": "gzip",
        "user-agent": "anno-weather/0.1",
      };
      if (extraHeaders) {
        for (const key of Object.keys(extraHeaders)) headers[key] = extraHeaders[key];
      }

      request = https.get(
        url,
        { headers },
        (response) => {
          try {
            const status = typeof response?.statusCode === "number" ? response.statusCode : 0;
            readResponseText(
              response,
              timeoutMs,
              (text) => {
                if (settled) return;
                if (status !== 200) {
                  // 和风错误体（application/problem+json）含 error.title / detail，提取出来便于定位 Key/Host 问题
                  let detail = "";
                  try {
                    const parsed = JSON.parse(text) as {
                      error?: { title?: unknown; detail?: unknown };
                      message?: unknown;
                    };
                    if (parsed && parsed.error) {
                      detail = String(parsed.error.detail || parsed.error.title || "");
                    } else if (parsed && parsed.message) {
                      detail = String(parsed.message);
                    }
                  } catch {
                    // 非 JSON 错误体不强行解析
                  }
                  finish({ ok: false, reason: detail ? `HTTP ${status}：${detail}` : `HTTP ${status}` });
                  return;
                }
                try {
                  finish({ ok: true, value: JSON.parse(text) });
                } catch {
                  finish({ ok: false, reason: "响应不是合法 JSON" });
                }
              },
              (reason) => finish({ ok: false, reason }),
            );
          } catch (error) {
            finish({ ok: false, reason: `处理响应失败：${errorText(error)}` });
          }
        },
      );
      request.on("error", (error: unknown) => {
        finish({ ok: false, reason: `网络错误：${errorText(error)}` });
      });
      request.end();
    } catch (error) {
      finish({ ok: false, reason: `请求发出失败：${errorText(error)}` });
    }
  });

// ---------------------------------------------------------------------------
// 一次完整获取
// ---------------------------------------------------------------------------

export interface FetchWeatherOptions {
  http?: HttpJson;
  timeoutMs?: number;
  /** 便于测试固定时间 */
  now?: () => number;
}

export type FetchWeatherResult =
  | { ok: true; snapshot: WeatherSnapshot }
  | { ok: false; reason: string };

/**
 * 取一次天气：预报必须成功；空气质量是可选增强（失败只记 missing，不影响整体）。
 * 刻意不抛错：所有失败都收敛成 `{ ok: false, reason }`。
 */
export async function fetchWeather(
  location: WeatherLocation,
  options: FetchWeatherOptions = {},
): Promise<FetchWeatherResult> {
  const http = options.http ?? defaultHttpJson;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const nowMs = options.now ? options.now() : Date.now();
  const fetchedAt = new Date(nowMs).toISOString();

  const request = async (url: string): Promise<JsonResult> => {
    try {
      return await http(url, timeoutMs);
    } catch {
      return { ok: false, reason: "网络请求异常" };
    }
  };
  const [forecastRes, airRes] = await Promise.all([
    request(buildForecastUrl(location)),
    request(buildAirQualityUrl(location)),
  ]);

  if (!forecastRes.ok) {
    return { ok: false, reason: `天气数据获取失败：${forecastRes.reason}` };
  }
  const snapshot = parseForecast(forecastRes.value, location, fetchedAt);
  if (!snapshot) {
    return { ok: false, reason: "天气数据获取失败：响应字段缺失或类型异常" };
  }

  const air = airRes.ok ? parseAirQuality(airRes.value) : null;
  snapshot.air = air;
  if (air === null) snapshot.missing.push("空气质量");

  return { ok: true, snapshot };
}
