"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.defaultHttpJson = exports.DEFAULT_LOCATION = exports.HOURLY_COUNT = exports.FORECAST_DAYS = exports.REQUEST_TIMEOUT_MS = void 0;
exports.buildForecastUrl = buildForecastUrl;
exports.buildAirQualityUrl = buildAirQualityUrl;
exports.parseForecast = parseForecast;
exports.parseAirQuality = parseAirQuality;
exports.fetchWeather = fetchWeather;
const codes_1 = require("./codes");
exports.REQUEST_TIMEOUT_MS = 15000;
exports.FORECAST_DAYS = 3;
exports.HOURLY_COUNT = 6;
/** 默认位置：海口美兰区（与宿主内置天气插件的默认值一致） */
exports.DEFAULT_LOCATION = {
    city: "海口美兰区",
    latitude: 20.0288,
    longitude: 110.3666,
    timezone: "Asia/Shanghai",
};
const FORECAST_BASE = "https://api.open-meteo.com";
const AIR_QUALITY_BASE = "https://air-quality-api.open-meteo.com";
function errorText(error) {
    if (error && typeof error === "object" && "message" in error) {
        return String(error.message);
    }
    return String(error);
}
function toFiniteNumber(value) {
    if (typeof value === "number" && Number.isFinite(value))
        return value;
    if (typeof value === "string" && value.trim() !== "") {
        const parsed = Number(value);
        if (Number.isFinite(parsed))
            return parsed;
    }
    return null;
}
function asRecord(value) {
    return value !== null && typeof value === "object"
        ? value
        : {};
}
function asArray(value) {
    return Array.isArray(value) ? value : [];
}
function asText(value) {
    return typeof value === "string" ? value : "";
}
// ---------------------------------------------------------------------------
// URL 组装
// ---------------------------------------------------------------------------
function safeTimezone(value) {
    return /^[A-Za-z_]+(?:\/[A-Za-z_+-]+)*$/.test(value) ? value : "Asia/Shanghai";
}
/** 天气预报请求（当前实况 + 逐小时 + 每日） */
function buildForecastUrl(location) {
    const query = [
        `latitude=${encodeURIComponent(location.latitude)}`,
        `longitude=${encodeURIComponent(location.longitude)}`,
        "current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m",
        "hourly=temperature_2m,weather_code,precipitation_probability,precipitation",
        "daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max",
        `forecast_days=${exports.FORECAST_DAYS}`,
        `timezone=${encodeURIComponent(safeTimezone(location.timezone))}`,
    ].join("&");
    return `${FORECAST_BASE}/v1/forecast?${query}`;
}
/** 空气质量请求（PM2.5 / PM10 当前值） */
function buildAirQualityUrl(location) {
    const query = [
        `latitude=${encodeURIComponent(location.latitude)}`,
        `longitude=${encodeURIComponent(location.longitude)}`,
        "current=pm2_5,pm10",
        `timezone=${encodeURIComponent(safeTimezone(location.timezone))}`,
    ].join("&");
    return `${AIR_QUALITY_BASE}/v1/air-quality?${query}`;
}
// ---------------------------------------------------------------------------
// 响应解析
// ---------------------------------------------------------------------------
function parseHourly(hourlyBlock, observedAt) {
    const times = asArray(hourlyBlock.time).map(asText);
    if (times.length === 0)
        return [];
    const temperatures = asArray(hourlyBlock.temperature_2m);
    const codes = asArray(hourlyBlock.weather_code);
    const probs = asArray(hourlyBlock.precipitation_probability);
    const precips = asArray(hourlyBlock.precipitation);
    // 从「当前观测小时」开始取（observedAt 形如 2026-12-27T02:30）
    const currentKey = observedAt.length >= 13 ? observedAt.slice(0, 13) + ":00" : "";
    let start = 0;
    if (currentKey) {
        const exact = times.indexOf(currentKey);
        if (exact >= 0) {
            start = exact;
        }
        else {
            const after = times.findIndex((t) => t >= currentKey);
            start = after >= 0 ? after : 0;
        }
    }
    const points = [];
    for (let i = start; i < times.length && points.length < exports.HOURLY_COUNT; i += 1) {
        const code = toFiniteNumber(codes[i]);
        const codeInt = code === null ? null : Math.round(code);
        points.push({
            time: times[i],
            hour: /^\d{4}-\d{2}-\d{2}T(\d{2}):/.test(times[i])
                ? Number(times[i].slice(11, 13))
                : null,
            temperature: toFiniteNumber(temperatures[i]),
            code: codeInt,
            icon: (0, codes_1.weatherIconKind)(codeInt),
            precipProbability: toFiniteNumber(probs[i]),
            precipMm: toFiniteNumber(precips[i]),
        });
    }
    return points;
}
function parseDaily(dailyBlock) {
    const dates = asArray(dailyBlock.time).map(asText);
    const codes = asArray(dailyBlock.weather_code);
    const maxes = asArray(dailyBlock.temperature_2m_max);
    const mins = asArray(dailyBlock.temperature_2m_min);
    const sums = asArray(dailyBlock.precipitation_sum);
    const probs = asArray(dailyBlock.precipitation_probability_max);
    const days = [];
    for (let i = 0; i < Math.min(dates.length, exports.FORECAST_DAYS); i += 1) {
        const code = toFiniteNumber(codes[i]);
        const codeInt = code === null ? null : Math.round(code);
        days.push({
            date: dates[i],
            code: codeInt,
            icon: (0, codes_1.weatherIconKind)(codeInt),
            max: toFiniteNumber(maxes[i]),
            min: toFiniteNumber(mins[i]),
            precipSum: toFiniteNumber(sums[i]),
            precipProbabilityMax: toFiniteNumber(probs[i]),
        });
    }
    return days;
}
/**
 * 解析天气预报响应。完全无法解析（既无当前温度也无每日/逐小时预报）时返回 null。
 */
function parseForecast(payload, location, fetchedAt = new Date().toISOString()) {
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
        const snapshot = {
            location,
            fetchedAt,
            observedAt,
            temperature,
            apparentTemperature: toFiniteNumber(current.apparent_temperature),
            humidity: toFiniteNumber(current.relative_humidity_2m),
            code,
            text: (0, codes_1.weatherCodeText)(code),
            icon: (0, codes_1.weatherIconKind)(code),
            windKmh: toFiniteNumber(current.wind_speed_10m),
            windDirectionDeg: toFiniteNumber(current.wind_direction_10m),
            windGustKmh: toFiniteNumber(current.wind_gusts_10m),
            hourly,
            daily,
            air: null,
            missing: [],
        };
        // 缺失项登记：UI 必须据此显示「—」并说明数据不完整，而不是编造数值。
        const missing = [];
        if (snapshot.temperature === null)
            missing.push("当前气温");
        if (snapshot.apparentTemperature === null)
            missing.push("体感温度");
        if (snapshot.humidity === null)
            missing.push("相对湿度");
        if (snapshot.windKmh === null)
            missing.push("风速");
        if (snapshot.hourly.length === 0)
            missing.push("逐小时预报");
        if (snapshot.daily.length === 0)
            missing.push("每日预报");
        snapshot.missing = missing;
        return snapshot;
    }
    catch {
        return null;
    }
}
/** 解析空气质量响应；字段缺失返回 null（上层按「空气质量暂无数据」处理） */
function parseAirQuality(payload) {
    try {
        const root = asRecord(payload);
        const current = asRecord(root.current);
        const pm25 = toFiniteNumber(current.pm2_5);
        const pm10 = toFiniteNumber(current.pm10);
        const aqi = (0, codes_1.computeChinaAqi)(pm25, pm10);
        if (aqi === null)
            return null;
        return { aqi, category: (0, codes_1.aqiCategory)(aqi), pm25, pm10 };
    }
    catch {
        return null;
    }
}
// ---------------------------------------------------------------------------
// 网络（node:https）
// ---------------------------------------------------------------------------
/** 默认实现：Node 内置 https，带超时、响应体上限与 JSON 解析错误归一 */
const defaultHttpJson = (url, timeoutMs = exports.REQUEST_TIMEOUT_MS) => new Promise((resolve) => {
    let settled = false;
    let request = null;
    let timer = null;
    const finish = (result) => {
        if (settled)
            return;
        settled = true;
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
        try {
            request?.destroy();
        }
        catch {
            // 销毁失败不影响结果
        }
        resolve(result);
    };
    try {
        // 插件工程不安装 @types/node，这里只声明用到的极小面。
        const https = require("node:https");
        timer = setTimeout(() => {
            finish({ ok: false, reason: `请求超时（${timeoutMs}ms）` });
        }, timeoutMs);
        request = https.get(url, { headers: { accept: "application/json", "user-agent": "anno-weather/0.1" } }, (response) => {
            try {
                const status = typeof response?.statusCode === "number" ? response.statusCode : 0;
                if (status !== 200) {
                    finish({ ok: false, reason: `HTTP ${status}` });
                    try {
                        response?.destroy?.();
                    }
                    catch {
                        // 忽略
                    }
                    return;
                }
                const chunks = [];
                let length = 0;
                response.on("data", (chunk) => {
                    if (settled)
                        return;
                    length += typeof chunk?.length === "number" ? chunk.length : 0;
                    if (length > 1024 * 1024) {
                        finish({ ok: false, reason: "响应体过大" });
                        try {
                            response?.destroy?.();
                        }
                        catch {
                            // 忽略
                        }
                        return;
                    }
                    chunks.push(String(chunk?.toString?.("utf8") ?? ""));
                });
                response.on("end", () => {
                    if (settled)
                        return;
                    try {
                        finish({ ok: true, value: JSON.parse(chunks.join("")) });
                    }
                    catch {
                        finish({ ok: false, reason: "响应不是合法 JSON" });
                    }
                });
                response.on("error", () => finish({ ok: false, reason: "读取响应流失败" }));
                response.on("aborted", () => finish({ ok: false, reason: "响应被中断" }));
            }
            catch (error) {
                finish({ ok: false, reason: `处理响应失败：${errorText(error)}` });
            }
        });
        request.on("error", (error) => {
            finish({ ok: false, reason: `网络错误：${errorText(error)}` });
        });
        request.end();
    }
    catch (error) {
        finish({ ok: false, reason: `请求发出失败：${errorText(error)}` });
    }
});
exports.defaultHttpJson = defaultHttpJson;
/**
 * 取一次天气：预报必须成功；空气质量是可选增强（失败只记 missing，不影响整体）。
 * 刻意不抛错：所有失败都收敛成 `{ ok: false, reason }`。
 */
async function fetchWeather(location, options = {}) {
    const http = options.http ?? exports.defaultHttpJson;
    const timeoutMs = options.timeoutMs ?? exports.REQUEST_TIMEOUT_MS;
    const nowMs = options.now ? options.now() : Date.now();
    const fetchedAt = new Date(nowMs).toISOString();
    const [forecastRes, airRes] = await Promise.all([
        http(buildForecastUrl(location), timeoutMs),
        http(buildAirQualityUrl(location), timeoutMs),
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
    if (air === null)
        snapshot.missing.push("空气质量");
    return { ok: true, snapshot };
}
