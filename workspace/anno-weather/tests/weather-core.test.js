/**
 * 天气核心逻辑的单元测试（纯函数 + 注入的 HTTP mock，不需要 Electron）。
 * 运行：npm test（会先构建到独立产物目录：<kit>/workspace/plugins/anno-weather/）
 */

"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");

/**
 * 测试针对的是 tsc 编译产物（CommonJS），产物在 DevKit 加载目录，不在源码工程内：
 *   workspace/plugins/anno-weather/  （可用 ANNO_WEATHER_PLUGIN_DIR 覆盖）
 */
const ARTIFACT_DIR = process.env.ANNO_WEATHER_PLUGIN_DIR
  ? path.resolve(process.env.ANNO_WEATHER_PLUGIN_DIR)
  : path.resolve(__dirname, "..", "..", "plugins", "anno-weather");
const artifactModule = (relative) => require(path.join(ARTIFACT_DIR, relative));

const {
  weatherCodeText,
  weatherIconKind,
  kmhToBeaufort,
  windDirectionText,
  computeChinaAqi,
  aqiCategory,
} = artifactModule("weather/codes.js");
const {
  buildForecastUrl,
  buildAirQualityUrl,
  parseForecast,
  parseAirQuality,
  fetchWeather,
  DEFAULT_LOCATION,
} = artifactModule("weather/client.js");
const { analyzeWeather } = artifactModule("weather/analysis.js");
const { buildWeatherView } = artifactModule("ui/view.js");

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

function forecastPayload(overrides = {}) {
  return {
    current: {
      time: "2026-12-27T02:30",
      temperature_2m: 14.8,
      relative_humidity_2m: 60,
      apparent_temperature: 10.9,
      weather_code: 2,
      wind_speed_10m: 21.5,
      wind_direction_10m: 43,
      wind_gusts_10m: 43.6,
    },
    hourly: {
      time: [
        "2026-12-27T00:00",
        "2026-12-27T01:00",
        "2026-12-27T02:00",
        "2026-12-27T03:00",
        "2026-12-27T04:00",
        "2026-12-27T05:00",
        "2026-12-27T06:00",
        "2026-12-27T07:00",
      ],
      temperature_2m: [15.3, 15.2, 15.0, 14.6, 14.2, 14.0, 13.8, 14.5],
      weather_code: [1, 2, 2, 3, 61, 61, 3, 2],
      precipitation_probability: [0, 0, 5, 10, 55, 70, 30, 10],
      precipitation: [0, 0, 0, 0, 0.4, 0.8, 0.1, 0],
    },
    daily: {
      time: ["2026-12-27", "2026-12-28", "2026-12-29"],
      weather_code: [2, 3, 51],
      temperature_2m_max: [15.3, 21.5, 20.7],
      temperature_2m_min: [13.2, 13.4, 16.9],
      precipitation_sum: [1.3, 0, 0.3],
      precipitation_probability_max: [70, 0, 16],
    },
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. 天气码 / 风力 / 空气质量
// ---------------------------------------------------------------------------

test("WMO 天气码 → 中文描述", () => {
  assert.equal(weatherCodeText(0), "晴");
  assert.equal(weatherCodeText(3), "阴");
  assert.equal(weatherCodeText(61), "小雨");
  assert.equal(weatherCodeText(95), "雷阵雨");
  assert.equal(weatherCodeText(null), "未知");
  assert.equal(weatherCodeText(9999), "未知");
});

test("WMO 天气码 → 图形类别", () => {
  assert.equal(weatherIconKind(0), "clear");
  assert.equal(weatherIconKind(1), "partly");
  assert.equal(weatherIconKind(3), "overcast");
  assert.equal(weatherIconKind(45), "fog");
  assert.equal(weatherIconKind(61), "rain");
  assert.equal(weatherIconKind(65), "heavy-rain");
  assert.equal(weatherIconKind(73), "snow");
  assert.equal(weatherIconKind(95), "thunder");
  assert.equal(weatherIconKind(null), "unknown");
});

test("风速 km/h → 蒲福风力等级", () => {
  assert.equal(kmhToBeaufort(0), 0);
  assert.equal(kmhToBeaufort(5), 1);
  assert.equal(kmhToBeaufort(21.5), 4); // 5.97 m/s
  assert.equal(kmhToBeaufort(43.6), 6); // 12.11 m/s
  assert.equal(kmhToBeaufort(120), 12);
  assert.equal(kmhToBeaufort(null), null);
});

test("风向角度 → 中文方位", () => {
  assert.equal(windDirectionText(0), "北风");
  assert.equal(windDirectionText(43), "东北风");
  assert.equal(windDirectionText(180), "南风");
  assert.equal(windDirectionText(225), "西南风");
  assert.equal(windDirectionText(315), "西北风");
  assert.equal(windDirectionText(350), "北风");
  assert.equal(windDirectionText(null), "风向未知");
});

test("中国 AQI：PM2.5/PM10 分指数取最大 + 分级", () => {
  assert.equal(computeChinaAqi(30.7, 34.6), 44); // 30.7/35*50 ≈ 43.9
  assert.equal(aqiCategory(44), "优");
  assert.equal(aqiCategory(50), "优");
  assert.equal(aqiCategory(51), "良");
  assert.equal(aqiCategory(101), "轻度污染");
  assert.equal(aqiCategory(301), "严重污染");
  assert.equal(computeChinaAqi(null, null), null);
  assert.equal(computeChinaAqi(75, null), 100);
});

// ---------------------------------------------------------------------------
// 2. 请求 URL 与响应解析
// ---------------------------------------------------------------------------

test("请求 URL 带齐参数并使用 HTTPS", () => {
  const forecast = buildForecastUrl(DEFAULT_LOCATION);
  assert.match(forecast, /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?/);
  assert.ok(forecast.includes("latitude=20.0288"));
  assert.ok(forecast.includes("current=temperature_2m"));
  assert.ok(forecast.includes("hourly=temperature_2m"));
  assert.ok(forecast.includes("daily=weather_code"));
  assert.ok(forecast.includes("forecast_days=3"));
  assert.ok(forecast.includes("timezone=Asia%2FShanghai"));

  const air = buildAirQualityUrl(DEFAULT_LOCATION);
  assert.match(air, /^https:\/\/air-quality-api\.open-meteo\.com\/v1\/air-quality\?/);
  assert.ok(air.includes("current=pm2_5,pm10"));
});

test("解析完整预报：当前值 / 逐小时（从当前小时起 6 个）/ 每日", () => {
  const snapshot = parseForecast(
    forecastPayload(),
    DEFAULT_LOCATION,
    "2026-12-27T02:35:00.000Z",
  );
  assert.ok(snapshot);
  assert.equal(snapshot.temperature, 14.8);
  assert.equal(snapshot.apparentTemperature, 10.9);
  assert.equal(snapshot.text, "多云");
  assert.equal(snapshot.icon, "partly");
  assert.equal(snapshot.humidity, 60);
  assert.equal(snapshot.windDirectionDeg, 43);
  // 从 02:00 起 6 个：02,03,04,05,06,07
  assert.equal(snapshot.hourly.length, 6);
  assert.equal(snapshot.hourly[0].time, "2026-12-27T02:00");
  assert.equal(snapshot.hourly[0].hour, 2);
  assert.equal(snapshot.hourly[0].temperature, 15.0);
  assert.equal(snapshot.hourly[0].precipProbability, 5);
  assert.equal(snapshot.hourly[2].icon, "rain"); // 04 时 code 61
  assert.equal(snapshot.hourly[5].temperature, 14.5);
  assert.equal(snapshot.daily.length, 3);
  assert.equal(snapshot.daily[0].max, 15.3);
  assert.equal(snapshot.daily[0].min, 13.2);
  assert.deepEqual(snapshot.missing, []);
});

test("解析不完整预报：缺失字段逐项登记，不编造数值", () => {
  const payload = forecastPayload();
  delete payload.current.apparent_temperature;
  delete payload.current.wind_speed_10m;
  delete payload.daily;
  const snapshot = parseForecast(payload, DEFAULT_LOCATION, "2026-12-27T02:35:00.000Z");
  assert.ok(snapshot);
  assert.equal(snapshot.apparentTemperature, null);
  assert.equal(snapshot.windKmh, null);
  assert.equal(snapshot.daily.length, 0);
  assert.ok(snapshot.missing.includes("体感温度"));
  assert.ok(snapshot.missing.includes("风速"));
  assert.ok(snapshot.missing.includes("每日预报"));
});

test("完全无效的预报响应返回 null", () => {
  assert.equal(parseForecast({}, DEFAULT_LOCATION), null);
  assert.equal(parseForecast(null, DEFAULT_LOCATION), null);
  assert.equal(parseForecast({ current: {} }, DEFAULT_LOCATION), null);
});

test("解析空气质量：计算 AQI 与分级；缺字段返回 null", () => {
  const air = parseAirQuality({ current: { pm2_5: 30.7, pm10: 34.6 } });
  assert.ok(air);
  assert.equal(air.aqi, 44);
  assert.equal(air.category, "优");
  assert.equal(parseAirQuality({ current: { pm2_5: null, pm10: null } }), null);
  assert.equal(parseAirQuality(null), null);
});

// ---------------------------------------------------------------------------
// 3. fetchWeather 编排（预报必须成功、空气质量可选）
// ---------------------------------------------------------------------------

test("fetchWeather：预报 + 空气质量都成功", async () => {
  const http = async (url) => {
    if (url.includes("air-quality")) {
      return { ok: true, value: { current: { pm2_5: 30.7, pm10: 34.6 } } };
    }
    return { ok: true, value: forecastPayload() };
  };
  const result = await fetchWeather(DEFAULT_LOCATION, { http, now: () => 0 });
  assert.equal(result.ok, true);
  assert.equal(result.snapshot.air.aqi, 44);
  assert.deepEqual(result.snapshot.missing, []);
});

test("fetchWeather：天气预报失败 → 整体失败（不返回半成品）", async () => {
  const http = async (url) => {
    if (url.includes("air-quality")) return { ok: true, value: { current: {} } };
    return { ok: false, reason: "HTTP 500" };
  };
  const result = await fetchWeather(DEFAULT_LOCATION, { http });
  assert.equal(result.ok, false);
  assert.ok(result.reason.includes("HTTP 500"));
});

test("fetchWeather：空气质量失败 → 预报仍可用，missing 标记空气质量", async () => {
  const http = async (url) => {
    if (url.includes("air-quality")) return { ok: false, reason: "HTTP 503" };
    return { ok: true, value: forecastPayload() };
  };
  const result = await fetchWeather(DEFAULT_LOCATION, { http });
  assert.equal(result.ok, true);
  assert.equal(result.snapshot.air, null);
  assert.ok(result.snapshot.missing.includes("空气质量"));
});

// ---------------------------------------------------------------------------
// 4. 分析
// ---------------------------------------------------------------------------

function snapshotOf(payload, air = { aqi: 44, category: "优", pm25: 30.7, pm10: 34.6 }) {
  const snapshot = parseForecast(payload, DEFAULT_LOCATION, "2026-12-27T02:35:00.000Z");
  snapshot.air = air;
  return snapshot;
}

test("分析：降水提醒（小时概率 ≥ 50%）与详情文案", () => {
  const snapshot = snapshotOf(forecastPayload());
  const analysis = analyzeWeather(snapshot);
  // 体感 10.9 < 12 → 天气偏冷
  assert.equal(analysis.comfort, "天气偏冷");
  assert.equal(analysis.alerts[0].kind, "rain");
  assert.ok(analysis.alerts[0].text.includes("04:00"));
  assert.equal(analysis.alertCount, 2); // 降水 + 阵风 6 级
  assert.equal(analysis.alerts[1].kind, "wind");
  assert.equal(analysis.rainText, "04:00 后有雨，预计 1.3 mm");
  assert.equal(analysis.tempRangeText, "最高 15°，最低 13°");
  assert.equal(analysis.windText, "东北风 4级，阵风 6级");
  assert.equal(analysis.airText, "优（AQI 44）");
  assert.equal(analysis.complete, true);
});

test("分析：无降水 / 无大风时给兜底提醒", () => {
  const payload = forecastPayload();
  payload.hourly.precipitation_probability = [0, 0, 0, 0, 0, 0, 0, 0];
  payload.hourly.precipitation = [0, 0, 0, 0, 0, 0, 0, 0];
  payload.daily.precipitation_sum = [0, 0, 0];
  payload.daily.precipitation_probability_max = [0, 0, 0];
  payload.current.wind_gusts_10m = 12;
  const analysis = analyzeWeather(snapshotOf(payload));
  assert.equal(analysis.alertCount, 0);
  assert.equal(analysis.alertText, "今天暂无需特别注意的天气。");
  assert.equal(analysis.alertKind, "info");
  assert.equal(analysis.rainText, "今天无明显降水（0%）");
});

test("分析：极端温度与空气质量提醒", () => {
  const payload = forecastPayload();
  payload.daily.temperature_2m_max = [36, 30, 30];
  payload.current.wind_gusts_10m = 10;
  payload.hourly.precipitation_probability = [0, 0, 0, 0, 0, 0, 0, 0];
  payload.daily.precipitation_probability_max = [0, 0, 0];
  payload.daily.precipitation_sum = [0, 0, 0];
  const analysis = analyzeWeather(
    snapshotOf(payload, { aqi: 132, category: "轻度污染", pm25: 100, pm10: 120 }),
  );
  assert.deepEqual(
    analysis.alerts.map((a) => a.kind),
    ["temp", "air"],
  );
  assert.ok(analysis.alerts[0].text.includes("36°"));
  assert.ok(analysis.alerts[1].text.includes("AQI 132"));
});

test("分析：数据不完整时明确说明（不伪装完整数据）", () => {
  const payload = forecastPayload();
  delete payload.current.temperature_2m;
  delete payload.current.apparent_temperature;
  delete payload.current.weather_code;
  const snapshot = snapshotOf(payload, null);
  snapshot.missing = ["当前气温", "空气质量"];
  const analysis = analyzeWeather(snapshot);
  assert.equal(analysis.complete, false);
  assert.equal(analysis.comfort, "气温数据暂缺");
  assert.equal(analysis.outlook, "数据不完整，仅供参考。");
  assert.equal(analysis.airText, "暂无数据");
});

// ---------------------------------------------------------------------------
// 5. 视图（状态 → 界面文本）
// ---------------------------------------------------------------------------

test("视图：初始化中 / 失败无数据 / 成功 / 缓存 / 数据不完整", () => {
  const viewInit = buildWeatherView({
    phase: "initializing",
    snapshot: null,
    source: "none",
    error: "",
    stale: false,
    revision: 1,
  });
  assert.equal(viewInit.widgetDesc, "加载中");
  assert.equal(viewInit.widgetTemp, "--°");
  assert.equal(viewInit.heroPill, "加载中");
  assert.equal(viewInit.hours.length, 6);

  const viewError = buildWeatherView({
    phase: "error",
    snapshot: null,
    source: "none",
    error: "HTTP 500",
    stale: false,
    revision: 2,
  });
  assert.equal(viewError.widgetDesc, "天气暂不可用");
  assert.equal(viewError.heroPill, "暂不可用");
  assert.ok(viewError.alertText.includes("暂不可用"));
  assert.equal(viewError.updatedText, "更新时间：—");

  const snapshot = snapshotOf(forecastPayload());
  const viewReady = buildWeatherView({
    phase: "ready",
    snapshot,
    source: "live",
    error: "",
    stale: false,
    revision: 3,
  });
  assert.equal(viewReady.widgetTemp, "15°");
  assert.equal(viewReady.widgetDesc, "多云");
  assert.equal(viewReady.heroTempText, "15");
  assert.equal(viewReady.heroPill, "多云");
  assert.equal(viewReady.heroMeta, "体感 11° · 最高 15° · 最低 13°");
  assert.equal(viewReady.alertCountText, "2 项");
  assert.equal(viewReady.hours.length, 6);
  assert.equal(viewReady.hours[0].label, "现在");
  assert.equal(viewReady.hours[1].label, "3时");
  assert.equal(viewReady.hours[0].tempText, "15°");
  assert.equal(viewReady.detailRain, "04:00 后有雨，预计 1.3 mm");
  assert.equal(viewReady.detailTemp, "最高 15°，最低 13°");
  assert.equal(viewReady.detailWind, "东北风 4级，阵风 6级");
  assert.equal(viewReady.detailAir, "优（AQI 44）");
  assert.equal(viewReady.sourceText, "数据来源：Open-Meteo");
  assert.match(viewReady.updatedText, /^更新时间：/);

  const viewCache = buildWeatherView({
    phase: "error",
    snapshot,
    source: "cache",
    error: "HTTP 500",
    stale: true,
    revision: 4,
  });
  assert.equal(viewCache.widgetDesc, "多云 · 缓存");
  assert.ok(viewCache.updatedText.includes("（缓存）"));
  assert.ok(viewCache.heroSummaryHtml.includes("显示缓存数据"));

  const incomplete = JSON.parse(JSON.stringify(snapshot));
  incomplete.temperature = null;
  incomplete.missing = ["当前气温"];
  const viewIncomplete = buildWeatherView({
    phase: "ready",
    snapshot: incomplete,
    source: "live",
    error: "",
    stale: false,
    revision: 5,
  });
  assert.equal(viewIncomplete.widgetTemp, "--°");
  assert.equal(viewIncomplete.heroTempText, "—");
  assert.ok(viewIncomplete.heroSummaryHtml.includes("数据不完整"));
});

// ---------------------------------------------------------------------------
// 执行
// ---------------------------------------------------------------------------

(async () => {
  let failed = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      console.log(`  ok  ${name}`);
    } catch (error) {
      failed += 1;
      console.error(`  FAIL ${name}`);
      console.error(`       ${error && error.stack ? error.stack : error}`);
    }
  }
  console.log(`\nweather-core：${tests.length - failed}/${tests.length} 通过`);
  process.exit(failed > 0 ? 1 : 0);
})();
