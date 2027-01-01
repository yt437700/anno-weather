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
  primaryPollutantOf,
  uvLevelOf,
} = artifactModule("weather/codes.js");
const {
  buildForecastUrl,
  buildAirQualityUrl,
  parseForecast,
  parseAirQuality,
  fetchWeather,
  DEFAULT_LOCATION,
  FORECAST_DAYS,
} = artifactModule("weather/client.js");
const { analyzeWeather } = artifactModule("weather/analysis.js");
const {
  buildWeatherView,
  shortWeatherText,
  widgetHintsForSnapshot,
} = artifactModule("ui/view.js");
const pages = artifactModule("ui/pages.js");
const settingsModule = artifactModule("weather/settings.js");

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

const NO_POLLUTION = { pm25: null, pm10: null, o3: null, no2: null, so2: null, co: null };

test("中国 AQI：六项污染物 IAQI 取最大 + 分级", () => {
  assert.equal(computeChinaAqi({ ...NO_POLLUTION, pm25: 30.7, pm10: 34.6 }), 44); // 30.7/35*50 ≈ 43.9
  assert.equal(aqiCategory(44), "优");
  assert.equal(aqiCategory(50), "优");
  assert.equal(aqiCategory(51), "良");
  assert.equal(aqiCategory(101), "轻度污染");
  assert.equal(aqiCategory(301), "严重污染");
  assert.equal(computeChinaAqi(NO_POLLUTION), null);
  assert.equal(computeChinaAqi({ ...NO_POLLUTION, pm25: 75 }), 100);
});

test("中国 AQI：O₃ 参与计算（海口首要污染物多为 O₃，缺它会误报优）", () => {
  // PM 都优良，只有 O₃ 高 → AQI 必须被 O₃ 拉起来
  const polluted = computeChinaAqi({ ...NO_POLLUTION, pm25: 30.7, pm10: 34.6, o3: 260 });
  assert.equal(polluted, 130); // 200→100、300→150 之间插值：100 + 60/100*50 = 130
  assert.equal(aqiCategory(polluted), "轻度污染");
  // O₃ 1h 断点：160→50、200→100、300→150、400→200、800→300、1200→400
  assert.equal(computeChinaAqi({ ...NO_POLLUTION, o3: 160 }), 50);
  assert.equal(computeChinaAqi({ ...NO_POLLUTION, o3: 200 }), 100);
  assert.equal(computeChinaAqi({ ...NO_POLLUTION, o3: 400 }), 200);
  assert.equal(computeChinaAqi({ ...NO_POLLUTION, o3: 800 }), 300);
  assert.equal(computeChinaAqi({ ...NO_POLLUTION, o3: 1200 }), 400);
});

test("中国 AQI：NO₂ / SO₂ / CO 用 1 小时平均表（CO 由 μg/m³ 换成 mg/m³）", () => {
  assert.equal(computeChinaAqi({ ...NO_POLLUTION, no2: 100 }), 50);
  assert.equal(computeChinaAqi({ ...NO_POLLUTION, no2: 700 }), 150);
  assert.equal(computeChinaAqi({ ...NO_POLLUTION, so2: 150 }), 50);
  assert.equal(computeChinaAqi({ ...NO_POLLUTION, so2: 650 }), 150);
  // CO: 5000 μg/m³ = 5 mg/m³ → IAQI 50；12000 μg/m³ = 12 mg/m³ → 100 + 2/25*50 = 104
  assert.equal(computeChinaAqi({ ...NO_POLLUTION, co: 5000 }), 50);
  assert.equal(computeChinaAqi({ ...NO_POLLUTION, co: 12000 }), 104);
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
  assert.ok(forecast.includes("forecast_days=7"));
  assert.ok(forecast.includes("timezone=Asia%2FShanghai"));

  const air = buildAirQualityUrl(DEFAULT_LOCATION);
  assert.match(air, /^https:\/\/air-quality-api\.open-meteo\.com\/v1\/air-quality\?/);
  assert.ok(air.includes("current=pm2_5,pm10"));
  assert.ok(air.includes("ozone"));
  assert.ok(air.includes("nitrogen_dioxide"));
  assert.ok(air.includes("sulphur_dioxide"));
  assert.ok(air.includes("carbon_monoxide"));
});

test("每日预报最多 7 天（FORECAST_DAYS=7，「未来」页按天展示）", () => {
  assert.equal(FORECAST_DAYS, 7);
  const payload = forecastPayload();
  payload.daily.time = [
    "2026-12-27",
    "2026-12-28",
    "2026-12-29",
    "2026-12-30",
    "2026-12-31",
    "2027-01-01",
    "2027-01-02",
  ];
  payload.daily.weather_code = [2, 3, 51, 2, 3, 51, 61];
  payload.daily.temperature_2m_max = [15.3, 21.5, 20.7, 22.1, 23.4, 24.2, 21.8];
  payload.daily.temperature_2m_min = [13.2, 13.4, 16.9, 14.1, 15.2, 16.3, 17.4];
  payload.daily.precipitation_sum = [1.3, 0, 0.3, 0, 0, 0.2, 1.1];
  payload.daily.precipitation_probability_max = [70, 0, 16, 5, 0, 10, 45];
  const snapshot = parseForecast(payload, DEFAULT_LOCATION, "2026-12-27T02:35:00.000Z");
  assert.equal(snapshot.daily.length, 7);
  assert.equal(snapshot.daily[6].date, "2027-01-02");
  assert.equal(snapshot.daily[6].icon, "rain");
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
  const air = parseAirQuality({
    current: {
      pm2_5: 30.7,
      pm10: 34.6,
      ozone: 96,
      nitrogen_dioxide: 7.2,
      sulphur_dioxide: 3.9,
      carbon_monoxide: 338,
    },
  });
  assert.ok(air);
  assert.equal(air.aqi, 44);
  assert.equal(air.category, "优");
  assert.equal(air.o3, 96);
  assert.equal(air.no2, 7.2);
  assert.equal(air.so2, 3.9);
  assert.equal(air.co, 338);
  // 污染物字段缺失 → null（界面显示「—」，不得当成 0）
  const partial = parseAirQuality({ current: { pm2_5: 30.7, pm10: 34.6 } });
  assert.ok(partial);
  assert.equal(partial.o3, null);
  assert.equal(partial.no2, null);
  assert.equal(partial.so2, null);
  assert.equal(partial.co, null);
  assert.equal(parseAirQuality({ current: { pm2_5: null, pm10: null } }), null);
  assert.equal(parseAirQuality(null), null);
  // O3 高时 AQI 必须被 O3 拉起来（回归：旧实现只算 PM → 会报「优」）
  const ozoneDay = parseAirQuality({
    current: { pm2_5: 12, pm10: 20, ozone: 260, nitrogen_dioxide: 20 },
  });
  assert.ok(ozoneDay);
  assert.equal(ozoneDay.aqi, 130);
  assert.equal(ozoneDay.category, "轻度污染");
  assert.equal(primaryPollutantOf(ozoneDay), "O₃");
});

test("首要污染物：与 AQI 同一口径（六项取最大），AQI ≤ 50 为「无」", () => {
  assert.equal(primaryPollutantOf({ ...NO_POLLUTION, pm25: 30.7, pm10: 34.6 }), "无");
  assert.equal(primaryPollutantOf({ ...NO_POLLUTION, pm25: 100, pm10: 120 }), "PM2.5");
  assert.equal(primaryPollutantOf({ ...NO_POLLUTION, pm25: 10, pm10: 200 }), "PM10");
  assert.equal(primaryPollutantOf({ ...NO_POLLUTION, pm25: 80 }), "PM2.5");
  assert.equal(primaryPollutantOf(NO_POLLUTION), null);
  // O₃ 主导时首要污染物必须是 O₃（PM 都很低）
  assert.equal(primaryPollutantOf({ ...NO_POLLUTION, pm25: 10, pm10: 15, o3: 260 }), "O₃");
  assert.equal(primaryPollutantOf({ ...NO_POLLUTION, no2: 1200, pm25: 10 }), "NO₂");
  assert.equal(primaryPollutantOf({ ...NO_POLLUTION, so2: 800, pm25: 10 }), "SO₂");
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
  // 摘要只写客观事实：降水概率 / 湿度（夹具没有 cloud_cover）
  assert.equal(analysis.summaryTop, "降水概率最高 70%");
  assert.equal(analysis.summaryBottom, "湿度 60%");
  assert.equal(analysis.alerts[0].kind, "rain");
  assert.equal(analysis.alerts[0].text, "04:00 起降水概率 55%");
  assert.equal(analysis.alertCount, 2); // 降水 + 阵风 6 级
  assert.equal(analysis.alerts[1].kind, "wind");
  assert.equal(analysis.alerts[1].text, "阵风可达 6 级");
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
  assert.equal(analysis.alertText, "今天暂无天气提醒。");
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
  assert.equal(analysis.summaryTop, "降水概率最高 70%");
  assert.equal(analysis.summaryBottom, "湿度 60%");
  assert.equal(analysis.airText, "暂无数据");
});

test("分析：文案只陈述事实，不出现任何行动建议", () => {
  const snapshot = snapshotOf(forecastPayload());
  const analysis = analyzeWeather(snapshot);
  const all = [analysis.summaryTop, analysis.summaryBottom, analysis.alertText]
    .concat(analysis.alerts.map((a) => a.text))
    .join(" ");
  for (const banned of ["建议", "注意", "带伞", "雨具", "防暑", "防寒", "防风", "户外", "适合", "适宜", "舒适"]) {
    assert.ok(!all.includes(banned), `文案出现主观/建议词：${banned} → ${all}`);
  }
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
  assert.equal(viewInit.widgetTemp, "--°C");
  assert.deepEqual(viewInit.widgetHints, []);
  assert.equal(viewInit.widgetBadge, "");
  assert.equal(viewInit.headline.pill, "加载中");
  assert.equal(viewInit.headline.tempText, "—");
  assert.equal(viewInit.headline.rangeText, "最高 — 最低 —");
  assert.equal(viewInit.mainCard.precipProbText, "—");
  assert.equal(viewInit.mainCard.precipSumText, "预计降水量 —");
  assert.equal(viewInit.mainCard.note, "正在获取天气数据…");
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
  assert.equal(viewError.widgetTemp, "--°C");
  assert.deepEqual(viewError.widgetHints, []);
  assert.equal(viewError.headline.pill, "暂不可用");
  assert.equal(viewError.mainCard.note, "天气数据暂不可用，请稍后重试。");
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
  assert.equal(viewReady.widgetTemp, "15°C");
  assert.equal(viewReady.widgetDesc, "多云");
  // 体感 10.9 < 12 且当天有降雨 → 两条提示（触发浮窗轮播）
  assert.deepEqual(viewReady.widgetHints, ["今天较冷", "今天有雨"]);
  assert.equal(viewReady.widgetBadge, "");
  // 首屏大字报（叠在校园情景左上）：天气现象 / 实时气温 / 最高最低
  assert.deepEqual(viewReady.headline, {
    pill: "多云",
    tempText: "15",
    rangeText: "最高 15° 最低 13°",
  });
  // 首屏主卡：降水（未来 6 小时最高概率 / 累计降水量）+ 体感 / 风力 / 空气质量 / 湿度
  assert.deepEqual(viewReady.mainCard, {
    precipProbText: "70%",
    precipSumText: "预计降水量 1.3 mm",
    feelsText: "11°",
    feelsSub: "实际 15°",
    windText: "4 级",
    windSub: "东北风 · 阵风 6 级",
    airText: "优 44",
    airSub: "国标 HJ 633",
    humidityText: "60%",
    humiditySub: "相对湿度",
    note: "",
  });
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
  assert.equal(viewCache.widgetDesc, "多云");
  assert.equal(viewCache.widgetBadge, "缓存");
  assert.deepEqual(viewCache.widgetHints, ["今天较冷", "今天有雨"]);
  assert.ok(viewCache.updatedText.includes("（缓存）"));
  assert.ok(viewCache.mainCard.note.includes("显示缓存数据"));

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
  assert.equal(viewIncomplete.widgetTemp, "--°C");
  assert.equal(viewIncomplete.headline.tempText, "—");
  assert.ok(viewIncomplete.mainCard.note.includes("数据不完整"));
  assert.ok(viewIncomplete.mainCard.note.includes("当前气温"));
});

test("视图：浮窗提示只依据现有数据计算（本地判断，非官方预警）", () => {
  // 只有一条提示（较热）→ 不轮播
  const hotPayload = forecastPayload();
  hotPayload.current.apparent_temperature = 30.2;
  hotPayload.hourly.precipitation_probability = [0, 0, 0, 0, 0, 0, 0, 0];
  hotPayload.hourly.precipitation = [0, 0, 0, 0, 0, 0, 0, 0];
  hotPayload.daily.precipitation_sum = [0, 0, 0];
  hotPayload.daily.precipitation_probability_max = [0, 0, 0];
  const hot = snapshotOf(hotPayload);
  assert.deepEqual(widgetHintsForSnapshot(hot), ["今天较热"]);

  // 普通天气：既不明显偏冷/偏热，也没有降雨 → 没有提示（只显示天气描述）
  const normalPayload = forecastPayload();
  normalPayload.current.apparent_temperature = 18.5;
  normalPayload.hourly.precipitation_probability = [0, 0, 0, 0, 0, 0, 0, 0];
  normalPayload.hourly.precipitation = [0, 0, 0, 0, 0, 0, 0, 0];
  normalPayload.daily.precipitation_sum = [0, 0, 0];
  normalPayload.daily.precipitation_probability_max = [0, 0, 0];
  const normal = snapshotOf(normalPayload);
  assert.deepEqual(widgetHintsForSnapshot(normal), []);

  // 只有降雨（小时降水量 > 0，即使概率字段都是 0）→ 一条提示
  const rainPayload = forecastPayload();
  rainPayload.current.apparent_temperature = 18.5;
  rainPayload.hourly.precipitation_probability = [0, 0, 0, 0, 0, 0, 0, 0];
  rainPayload.hourly.precipitation = [0, 0, 0.2, 0, 0, 0, 0, 0];
  rainPayload.daily.precipitation_sum = [0, 0, 0];
  rainPayload.daily.precipitation_probability_max = [0, 0, 0];
  const rain = snapshotOf(rainPayload);
  assert.deepEqual(widgetHintsForSnapshot(rain), ["今天有雨"]);

  // 温度相反的两条不会同时出现；降雨与较冷可同时出现
  assert.deepEqual(widgetHintsForSnapshot(snapshotOf(forecastPayload())), [
    "今天较冷",
    "今天有雨",
  ]);

  // 无逐小时 / 无每日数据时不猜测降雨
  const sparse = JSON.parse(JSON.stringify(snapshotOf(forecastPayload())));
  sparse.hourly = [];
  sparse.daily = [];
  sparse.apparentTemperature = 18;
  sparse.temperature = 18;
  assert.deepEqual(widgetHintsForSnapshot(sparse), []);
});

test("视图：浮窗天气描述控制在 1–2 个汉字", () => {
  assert.equal(shortWeatherText("clear"), "晴");
  assert.equal(shortWeatherText("partly"), "多云");
  assert.equal(shortWeatherText("overcast"), "阴");
  assert.equal(shortWeatherText("rain"), "雨");
  assert.equal(shortWeatherText("snow"), "雪");
  assert.equal(shortWeatherText("thunder"), "雷雨");
  assert.equal(shortWeatherText("unknown"), "未知");
  for (const kind of [
    "clear",
    "partly",
    "cloudy",
    "overcast",
    "fog",
    "rain",
    "heavy-rain",
    "snow",
    "thunder",
    "unknown",
  ]) {
    const text = shortWeatherText(kind);
    assert.ok([...text].length >= 1 && [...text].length <= 2, `${kind} → ${text}`);
  }
});

// ---------------------------------------------------------------------------
// 6. 分页数据（未来 / 趋势 / 空气 / 设置）与分页标记
// ---------------------------------------------------------------------------

function readyStateOf(snapshot, overrides = {}) {
  return {
    phase: "ready",
    snapshot,
    source: "live",
    error: "",
    stale: false,
    revision: 9,
    ...overrides,
  };
}

function sevenDaySnapshot() {
  const payload = forecastPayload();
  payload.daily.time = [
    "2026-12-27",
    "2026-12-28",
    "2026-12-29",
    "2026-12-30",
    "2026-12-31",
    "2027-01-01",
    "2027-01-02",
  ];
  payload.daily.weather_code = [2, 3, 51, 2, 3, 51, 61];
  payload.daily.temperature_2m_max = [15.3, 21.5, 20.7, 22.1, 23.4, 24.2, 21.8];
  payload.daily.temperature_2m_min = [13.2, 13.4, 16.9, 14.1, 15.2, 16.3, 17.4];
  payload.daily.precipitation_sum = [1.3, 0, 0.3, 0, 0, 0.2, 1.1];
  payload.daily.precipitation_probability_max = [70, 0, 16, 5, 0, 10, 45];
  return snapshotOf(payload);
}

test("视图：未来分页数据（日期+星期、图标、描述、最低/最高、降水概率）", () => {
  const view = buildWeatherView(readyStateOf(sevenDaySnapshot()));
  assert.equal(view.days.length, 7);
  assert.equal(view.days[0].tagText, "今天");
  assert.equal(view.days[1].tagText, "明天");
  assert.equal(view.days[2].dateText, "12月29日");
  assert.equal(view.days[2].tagText, "周二");
  assert.equal(view.days[0].isToday, true);
  assert.equal(view.days[1].isToday, false);
  assert.equal(view.days[0].icon, "partly");
  assert.equal(view.days[0].text, "多云");
  assert.equal(view.days[0].minText, "13°");
  assert.equal(view.days[0].maxText, "15°");
  assert.equal(view.days[0].precipText, "降水 70%");
  assert.equal(view.days[0].precipProbability, 70);
  assert.equal(view.days[1].precipText, "降水 0%");

  // 温度缺失 → 「—」，不虚构
  const payload = forecastPayload();
  payload.daily.temperature_2m_max = [null, 21.5, 20.7];
  const partial = buildWeatherView(readyStateOf(snapshotOf(payload)));
  assert.equal(partial.days[0].maxText, "—");
  assert.equal(partial.days[0].max, null);

  // 无快照 → 空 days
  const empty = buildWeatherView({
    phase: "initializing",
    snapshot: null,
    source: "none",
    error: "",
    stale: false,
    revision: 1,
  });
  assert.deepEqual(empty.days, []);
  assert.equal(empty.emptyText, "正在获取天气数据…");
});

test("视图：空气分页数据（AQI / 等级 / 首要污染物 / 六项污染物；缺失显示 —）", () => {
  const snapshot = snapshotOf(forecastPayload(), {
    aqi: 44,
    category: "优",
    pm25: 30.7,
    pm10: 34.6,
    o3: 96,
    no2: 7.2,
    so2: 3.9,
    co: 338,
  });
  const view = buildWeatherView(readyStateOf(snapshot));
  assert.equal(view.air.available, true);
  assert.equal(view.air.aqiText, "44");
  assert.equal(view.air.category, "优");
  assert.equal(view.air.level, "great");
  assert.equal(view.air.primaryText, "无"); // AQI 44 ≤ 50 → 不设首要污染物
  assert.deepEqual(
    view.air.pollutants.map((p) => `${p.name}=${p.valueText}`),
    ["PM2.5=31", "PM10=35", "O₃=96", "NO₂=7", "SO₂=4", "CO=338"],
  );

  // 只有 PM2.5 / PM10（旧缓存 / 字段缺失）：其余污染物显示「—」，不显示 0
  const legacy = snapshotOf(forecastPayload(), { aqi: 44, category: "优", pm25: 30.7, pm10: 34.6 });
  const legacyView = buildWeatherView(readyStateOf(legacy));
  assert.deepEqual(
    legacyView.air.pollutants.map((p) => p.valueText),
    ["31", "35", "—", "—", "—", "—"],
  );

  // 空气质量整体缺失
  const noAir = buildWeatherView(readyStateOf(snapshotOf(forecastPayload(), null)));
  assert.equal(noAir.air.available, false);
  assert.equal(noAir.air.aqiText, "—");
  assert.equal(noAir.air.category, "暂无数据");
  assert.equal(noAir.air.primaryText, "—");
  assert.equal(noAir.air.level, "unknown");
  assert.ok(noAir.air.pollutants.every((p) => p.valueText === "—"));

  // 等级分档
  assert.equal(buildWeatherView(readyStateOf(snapshotOf(forecastPayload(), { aqi: 132, category: "轻度污染", pm25: 100, pm10: 120 }))).air.level, "light");
  assert.equal(buildWeatherView(readyStateOf(snapshotOf(forecastPayload(), { aqi: 180, category: "中度污染", pm25: 140, pm10: 160 }))).air.level, "medium");
  assert.equal(buildWeatherView(readyStateOf(snapshotOf(forecastPayload(), { aqi: 260, category: "重度污染", pm25: 220, pm10: 260 }))).air.level, "heavy");
  assert.equal(buildWeatherView(readyStateOf(snapshotOf(forecastPayload(), { aqi: 350, category: "严重污染", pm25: 320, pm10: 380 }))).air.level, "severe");
});

test("视图：设置数据回显，且设置变化改变 settingsKey / 浮窗提醒", () => {
  const snapshot = sevenDaySnapshot();
  const viewDefault = buildWeatherView(readyStateOf(snapshot));
  assert.deepEqual(
    viewDefault.settings.refreshOptions.map((o) => `${o.label}:${o.selected}`),
    ["10 分钟:true", "30 分钟:false", "60 分钟:false"],
  );
  assert.equal(viewDefault.settings.widgetReminders, true);
  assert.equal(viewDefault.settings.locationText, "海口美兰区");
  assert.equal(viewDefault.settings.sourceText, "数据来源：Open-Meteo");
  assert.equal(viewDefault.settings.dataStateText, "实时数据");
  assert.match(viewDefault.settings.updatedText, /^\d+月\d+日 \d{2}:\d{2}$/);
  assert.equal(viewDefault.settingsKey, "10|1");
  assert.deepEqual(viewDefault.widgetHints, ["今天较冷", "今天有雨"]);

  const viewCustom = buildWeatherView(readyStateOf(snapshot), {
    refreshMinutes: 30,
    widgetReminders: false,
  });
  assert.equal(viewCustom.settingsKey, "30|0");
  assert.deepEqual(
    viewCustom.settings.refreshOptions.map((o) => o.selected),
    [false, true, false],
  );
  assert.equal(viewCustom.settings.widgetReminders, false);
  assert.deepEqual(viewCustom.widgetHints, []); // 关闭浮窗提醒后不再有提示

  const viewCache = buildWeatherView(
    readyStateOf(snapshot, { source: "cache" }),
    { refreshMinutes: 10, widgetReminders: true },
  );
  assert.equal(viewCache.settings.dataStateText, "缓存数据");
  assert.ok(viewCache.settings.updatedText.includes("（缓存）"));

  const viewError = buildWeatherView({
    phase: "error",
    snapshot: null,
    source: "none",
    error: "HTTP 500",
    stale: false,
    revision: 3,
  });
  assert.equal(viewError.emptyText, "天气数据暂不可用，请稍后重试。");
  assert.equal(viewError.settings.dataStateText, "暂不可用");
  assert.equal(viewError.settings.updatedText, "—");
});

test("分页渲染：未来（列表 / 空状态）", () => {
  assert.deepEqual(pages.PAGE_NAMES, ["今日", "未来", "趋势", "空气", "设置"]);
  const view = buildWeatherView(readyStateOf(sevenDaySnapshot()));
  const html = pages.renderFuturePage(view);
  assert.equal((html.match(/<li class="awu-day/g) || []).length, 7);
  assert.equal((html.match(/awu-day--today/g) || []).length, 1);
  assert.ok(html.includes("未来 7 天"));
  assert.ok(html.includes("12月28日"));
  assert.ok(html.includes("降水 70%"));
  assert.ok(html.includes("#wx-hour-"));

  const emptyHtml = pages.renderFuturePage(
    buildWeatherView({
      phase: "error",
      snapshot: null,
      source: "none",
      error: "HTTP 500",
      stale: false,
      revision: 1,
    }),
  );
  assert.ok(emptyHtml.includes("暂无预报数据"));
  assert.ok(emptyHtml.includes("天气数据暂不可用，请稍后重试。"));
  assert.equal(emptyHtml.includes("<li class=\"awu-day"), false);
});

test("分页渲染：趋势（三张图 / 无数据空状态 / 部分数据不伪造曲线）", () => {
  const view = buildWeatherView(readyStateOf(sevenDaySnapshot()));
  const html = pages.renderTrendPage(view);
  assert.equal((html.match(/class="awu-chart__svg"/g) || []).length, 3);
  assert.ok(html.includes("逐小时温度趋势"));
  assert.ok(html.includes("未来每日气温趋势"));
  assert.ok(html.includes("每日降水概率趋势"));
  assert.equal(/NaN|undefined/.test(html), false);

  const emptyHtml = pages.renderTrendPage(
    buildWeatherView({
      phase: "initializing",
      snapshot: null,
      source: "none",
      error: "",
      stale: false,
      revision: 1,
    }),
  );
  assert.ok(emptyHtml.includes("暂无趋势数据"));
  assert.equal(emptyHtml.includes("awu-chart__svg"), false);

  // 只有逐小时温度、没有每日预报 → 不画每日图，给简洁空状态
  const payload = forecastPayload();
  delete payload.daily;
  const partial = buildWeatherView(readyStateOf(snapshotOf(payload)));
  const partialHtml = pages.renderTrendPage(partial);
  assert.equal((partialHtml.match(/class="awu-chart__svg"/g) || []).length, 1);
  assert.ok(partialHtml.includes("暂无每日温度数据"));
  assert.ok(partialHtml.includes("暂无降水概率数据"));
  assert.equal(/NaN|undefined/.test(partialHtml), false);
});

test("分页渲染：空气（完整 / 缺失）", () => {
  const snapshot = snapshotOf(forecastPayload(), {
    aqi: 44,
    category: "优",
    pm25: 30.7,
    pm10: 34.6,
    o3: 96,
    no2: 7.2,
    so2: 3.9,
    co: 338,
  });
  const html = pages.renderAirPage(buildWeatherView(readyStateOf(snapshot)));
  assert.equal((html.match(/class="awu-pollutant"/g) || []).length, 6);
  assert.ok(html.includes("PM2.5"));
  assert.ok(html.includes("CO"));
  assert.ok(html.includes(">44<"));
  assert.ok(html.includes("awu-air__pill--great"));
  assert.ok(html.includes("awu-air__marker"));
  assert.ok(html.includes(">338<"));

  const missing = pages.renderAirPage(
    buildWeatherView(readyStateOf(snapshotOf(forecastPayload(), null))),
  );
  assert.ok(missing.includes("暂无数据"));
  assert.ok(missing.includes("awu-air__value\">—<"));
  assert.equal(missing.includes("awu-air__marker"), false);
  assert.equal((missing.match(/awu-pollutant__value--none/g) || []).length, 6);
});

test("分页标记插入负责人 HTML 的 .footer-cap 之前，不改动原有结构", () => {
  const owner =
    '<main class="weather-ui"><header class="topbar"></header>' +
    '<section class="hero"></section><div class="footer-cap"></div><footer class="footer"></footer></main>';
  const expanded = pages.expandOwnerHtml(owner);
  assert.ok(expanded.startsWith('<main class="weather-ui"><header class="topbar"></header>'));
  assert.ok(expanded.includes('<section class="hero"></section>'));
  assert.ok(expanded.includes('<footer class="footer"></footer></main>'));
  for (const key of ["future", "trend", "air", "setting"]) {
    assert.ok(expanded.includes(`data-page="${key}"`));
  }
  assert.ok(expanded.indexOf('data-page="future"') < expanded.indexOf('<div class="footer-cap"'));
  assert.ok(expanded.indexOf('data-page="setting"') < expanded.indexOf('<div class="footer-cap"'));
  assert.ok(expanded.includes('data-setting="refresh"'));
  assert.ok(expanded.includes("awu-seg__btn"));
});

// ---------------------------------------------------------------------------
// 7. 设置模块（规范化 / 持久化）
// ---------------------------------------------------------------------------

test("设置模块：默认值 / 非法值回落 / key / 刷新间隔 / storage 读写", async () => {
  assert.deepEqual(settingsModule.DEFAULT_SETTINGS, { refreshMinutes: 10, widgetReminders: true });
  assert.deepEqual(settingsModule.normalizeSettings(undefined), settingsModule.DEFAULT_SETTINGS);
  assert.deepEqual(settingsModule.normalizeSettings(null), settingsModule.DEFAULT_SETTINGS);
  assert.deepEqual(
    settingsModule.normalizeSettings({ refreshMinutes: 30, widgetReminders: false }),
    { refreshMinutes: 30, widgetReminders: false },
  );
  // 不在可选项里的间隔 / 非布尔开关 → 回落默认（不接受任意值）
  assert.equal(settingsModule.normalizeSettings({ refreshMinutes: 7 }).refreshMinutes, 10);
  assert.equal(settingsModule.normalizeSettings({ refreshMinutes: "30" }).refreshMinutes, 10);
  assert.equal(settingsModule.normalizeSettings({ widgetReminders: "no" }).widgetReminders, true);
  assert.equal(
    settingsModule.settingsKeyOf({ refreshMinutes: 30, widgetReminders: false }),
    "30|0",
  );
  assert.equal(
    settingsModule.refreshIntervalMs({ refreshMinutes: 30, widgetReminders: true }),
    1800000,
  );

  const store = new Map();
  const storage = {
    async get(key) {
      return store.get(key);
    },
    async set(key, value) {
      store.set(key, value);
    },
  };
  await settingsModule.saveSettings(storage, { refreshMinutes: 60, widgetReminders: false });
  assert.ok(store.has(settingsModule.SETTINGS_STORAGE_KEY));
  assert.deepEqual(await settingsModule.loadSettings(storage), {
    refreshMinutes: 60,
    widgetReminders: false,
  });
  assert.deepEqual(
    await settingsModule.loadSettings({ async get() { return undefined; } }),
    settingsModule.DEFAULT_SETTINGS,
  );
  assert.deepEqual(
    await settingsModule.loadSettings({
      async get() {
        throw new Error("storage down");
      },
    }),
    settingsModule.DEFAULT_SETTINGS,
  );
});

// ---------------------------------------------------------------------------
// 校园情景：纯函数解析 + 情景 HTML 注入
// ---------------------------------------------------------------------------

const {
  isNightHour,
  hourOfObservedAt,
  sceneWeatherFromCode,
  resolveSceneState,
  SCENE_RAIN_MM,
  SCENE_HEAVY_RAIN_MM,
} = artifactModule("weather/scene.js");
const sceneUi = artifactModule("ui/scene.js");

function sceneSnapshot(overrides = {}) {
  const snapshot = snapshotOf(forecastPayload());
  // 让 hourly[0] 的降水量可控
  snapshot.hourly[0].precipMm = 0;
  return Object.assign(snapshot, overrides);
}

test("情景：夜间判定的两个边界（<6 或 ≥19）", () => {
  assert.equal(isNightHour(0), true);
  assert.equal(isNightHour(5), true);
  assert.equal(isNightHour(6), false);
  assert.equal(isNightHour(18), false);
  assert.equal(isNightHour(19), true);
  assert.equal(isNightHour(23), true);
  assert.equal(hourOfObservedAt("2026-12-27T02:30"), 2);
  assert.equal(hourOfObservedAt("2026-12-27T19:05"), 19);
  assert.equal(hourOfObservedAt("garbage"), null);
  assert.equal(hourOfObservedAt("2026-12-27T25:00"), null);
});

test("情景：WMO code 分桶", () => {
  assert.equal(sceneWeatherFromCode(0), "clear");
  assert.equal(sceneWeatherFromCode(1), "partly");
  assert.equal(sceneWeatherFromCode(2), "partly");
  assert.equal(sceneWeatherFromCode(3), "overcast");
  assert.equal(sceneWeatherFromCode(45), "fog");
  assert.equal(sceneWeatherFromCode(48), "fog");
  assert.equal(sceneWeatherFromCode(51), "drizzle");
  assert.equal(sceneWeatherFromCode(57), "drizzle");
  assert.equal(sceneWeatherFromCode(61), "rain");
  assert.equal(sceneWeatherFromCode(63), "rain");
  assert.equal(sceneWeatherFromCode(65), "heavy-rain");
  assert.equal(sceneWeatherFromCode(80), "rain");
  assert.equal(sceneWeatherFromCode(82), "heavy-rain");
  assert.equal(sceneWeatherFromCode(71), "snow");
  assert.equal(sceneWeatherFromCode(86), "snow");
  assert.equal(sceneWeatherFromCode(95), "thunder");
  assert.equal(sceneWeatherFromCode(99), "thunder");
  assert.equal(sceneWeatherFromCode(null), "unknown");
  assert.equal(sceneWeatherFromCode(1234), "unknown");
});

test("情景：code 缺失退回 icon；昼 / 夜由观测时刻决定", () => {
  const day = sceneSnapshot({ code: 2, observedAt: "2026-12-27T14:00" });
  const dayState = resolveSceneState(day);
  assert.equal(dayState.weather, "partly");
  assert.equal(dayState.night, false);
  // 冬季 14:00 太阳方位约 205°，偏出朝西画面（视野 ±55°），太阳位置为 null
  assert.equal(dayState.sun, null);

  const night = sceneSnapshot({ code: 0, observedAt: "2026-12-27T22:00" });
  const nightState = resolveSceneState(night);
  assert.equal(nightState.weather, "clear");
  assert.equal(nightState.night, true);
  assert.equal(nightState.sun, null);

  const noCode = sceneSnapshot({ code: null, icon: "heavy-rain", observedAt: "2026-12-27T14:00" });
  const noCodeState = resolveSceneState(noCode);
  assert.equal(noCodeState.weather, "heavy-rain");
  assert.equal(noCodeState.night, false);

  assert.deepEqual(resolveSceneState(null), { weather: "unknown", night: false, sun: null });
});

test("真实太阳位置：海口冬至 / 夏至 / 分日的正午高度角与方位角", () => {
  const sun = artifactModule("weather/sun.js");
  const LAT = 20.044;
  const LON = 110.1999;
  const TZ = "Asia/Shanghai";

  // 冬至前后正午（12:39 当地真太阳时附近）：高度角 ≈ 90 − 纬度 − 赤纬 ≈ 46.8°，正南
  const winter = sun.sunPositionAt("2026-12-31T12:39", LAT, LON, TZ);
  assert.ok(Math.abs(winter.elevationDeg - 46.8) < 0.6, `冬至正午高度角 ${winter.elevationDeg}`);
  assert.ok(Math.abs(winter.azimuthDeg - 180) < 2, `冬至正午方位角 ${winter.azimuthDeg}`);
  assert.equal(winter.up, true);

  // 夏至正午：太阳几乎在天顶（高度角 ≈ 86.6°）
  const summer = sun.sunPositionAt("2026-06-21T12:39", LAT, LON, TZ);
  assert.ok(summer.elevationDeg > 84 && summer.elevationDeg < 90, `夏至正午高度角 ${summer.elevationDeg}`);
  assert.equal(summer.up, true);

  // 分日上午太阳在东侧（方位 ≈ 90°），下午在西侧（方位 ≈ 270°）
  const morning = sun.sunPositionAt("2026-03-20T08:00", LAT, LON, TZ);
  const afternoon = sun.sunPositionAt("2026-03-20T16:00", LAT, LON, TZ);
  assert.ok(morning.azimuthDeg > 90 && morning.azimuthDeg < 130, `上午方位 ${morning.azimuthDeg}`);
  assert.ok(afternoon.azimuthDeg > 230 && afternoon.azimuthDeg < 270, `下午方位 ${afternoon.azimuthDeg}`);
  assert.ok(morning.elevationDeg > 10 && morning.elevationDeg < 45);

  // 日出前 / 夜间：高度角 < 0，太阳不显示
  const beforeDawn = sun.sunPositionAt("2026-12-31T05:00", LAT, LON, TZ);
  assert.equal(beforeDawn.up, false);
  assert.ok(beforeDawn.elevationDeg < 0);
  const midnight = sun.sunPositionAt("2026-12-31T00:00", LAT, LON, TZ);
  assert.equal(midnight.up, false);

  // 解析失败 / 非法输入 → null
  assert.equal(sun.sunPositionAt("garbage", LAT, LON, TZ), null);
  assert.equal(sun.sunPositionAt("2026-12-31T12:00", NaN, LON, TZ), null);
});

test("真实太阳位置 → 朝西情景坐标：下午太阳在画面内（左→右）、上午与正午在画面外", () => {
  const sun = artifactModule("weather/sun.js");
  const LAT = 20.0309;
  const LON = 110.3667;
  const TZ = "Asia/Shanghai";

  // 画稿视角朝西（球场在东、教学楼在西，见 docs/19 核验）：上午太阳在身后、正午在正南偏出画面
  assert.equal(sun.SUN_VIEW_AZIMUTH_DEG, 270);
  const morning = sun.sunPositionAt("2026-12-31T09:00", LAT, LON, TZ);
  const noon = sun.sunPositionAt("2026-12-31T12:39", LAT, LON, TZ);
  assert.equal(morning.up, true);
  assert.equal(morning.inView, false, "上午太阳在身后（方位 ≈126°），不应入画");
  assert.equal(noon.inView, false, "冬季正午太阳在正南（≈180°），偏出朝西画面");

  // 下午：15:30 / 16:30 / 17:50 依次入画，方位角从 ≈226° 增到 ≈244°（靠向正西），x 从左向右移动
  const p1 = sun.sunPositionAt("2026-12-31T15:30", LAT, LON, TZ);
  const p2 = sun.sunPositionAt("2026-12-31T16:30", LAT, LON, TZ);
  const p3 = sun.sunPositionAt("2026-12-31T17:50", LAT, LON, TZ);
  for (const p of [p1, p2, p3]) {
    assert.equal(p.inView, true);
    assert.ok(p.azimuthDeg > 180 && p.azimuthDeg < 270, `下午方位角应在西南：${p.azimuthDeg}`);
    assert.ok(p.xPct > 5 && p.xPct < 50, `下午太阳应在左半幅：${p.xPct}`);
  }
  assert.ok(p1.xPct < p2.xPct && p2.xPct < p3.xPct, "日落前应自左向右移动");
  assert.ok(p1.yPct < p3.yPct, "越接近日落位置越低");
  // 高度角越高越靠上：夏至下午 15:00（约 57°）高于冬至 15:30（约 30°）
  const summerAfternoon = sun.sunPositionAt("2026-06-21T15:00", LAT, LON, TZ);
  assert.equal(summerAfternoon.inView, true);
  assert.ok(summerAfternoon.yPct < p1.yPct);

  // 夏至日落偏西北（≈291°）→ 在画面右半幅
  const summerSunset = sun.sunPositionAt("2026-06-21T18:30", LAT, LON, TZ);
  assert.equal(summerSunset.inView, true);
  assert.ok(summerSunset.xPct > 50, `夏至傍晚太阳应在右半幅：${summerSunset.xPct}`);
});

test("情景：WeatherView.scene.sun 只在下午且入画时给出位置；上午 / 夜间为 null", () => {
  const afternoon = buildWeatherView(
    readyStateOf(sceneSnapshot({ code: 0, observedAt: "2026-12-31T15:30" })),
  );
  assert.ok(afternoon.scene.sun, "下午应给出太阳位置");
  assert.ok(afternoon.scene.sun.azimuthDeg > 180 && afternoon.scene.sun.azimuthDeg < 270);
  assert.ok(afternoon.scene.sun.xPct > 5 && afternoon.scene.sun.xPct < 50);
  assert.ok(afternoon.scene.sun.yPct > 1.6 && afternoon.scene.sun.yPct < 31.3);

  const morning = buildWeatherView(
    readyStateOf(sceneSnapshot({ code: 0, observedAt: "2026-12-31T09:00" })),
  );
  assert.equal(morning.scene.sun, null, "上午太阳在身后，不入画");

  const night = buildWeatherView(
    readyStateOf(sceneSnapshot({ code: 0, observedAt: "2026-12-31T21:00" })),
  );
  assert.equal(night.scene.sun, null);

  const empty = buildWeatherView({
    phase: "loading",
    snapshot: null,
    source: "none",
    error: "",
    stale: false,
    revision: 1,
  });
  assert.equal(empty.scene.sun, null);
});

test("情景：SCENE_MARKUP 接入正式四中校园 SVG（图层契约 / 无烘焙天空 / 大字报）", () => {
  // 正式素材的 10 个校园图层组（campus-sunny，已加 campus- 前缀）
  for (const id of [
    "campus-ground",
    "campus-clock-tower",
    "campus-left-building",
    "campus-right-building",
    "campus-relief-walls",
    "campus-school-entrance",
    "campus-vegetation",
    "campus-running-track",
    "campus-football-field",
    "campus-weather-effects",
  ]) {
    assert.ok(sceneUi.CAMPUS_SCENE_SVG.includes(`id="${id}"`), `缺少图层组 ${id}`);
  }
  // 母版 1086×1448（3:4），按 slice 裁中部；根节点带插件侧类名与无障碍属性
  assert.ok(sceneUi.CAMPUS_SCENE_SVG.includes('viewBox="0 0 1086 1448"'));
  assert.ok(sceneUi.CAMPUS_SCENE_SVG.includes('preserveAspectRatio="xMidYMid slice"'));
  assert.ok(sceneUi.CAMPUS_SCENE_SVG.includes('class="awc-campus-svg"'));
  assert.ok(sceneUi.CAMPUS_SCENE_SVG.includes('aria-hidden="true"'));
  assert.ok(sceneUi.CAMPUS_SCENE_SVG.includes('focusable="false"'));
  // 不透明天空 / 描摹云 / 它们的 defs 已剔除（天空与云由 CSS 图层负责）
  for (const gone of ['id="background"', 'id="clouds"', "clip-clouds", "sky-gradient"]) {
    assert.ok(!sceneUi.CAMPUS_SCENE_SVG.includes(gone), `残留了 ${gone}`);
  }
  // 母版在 relief-walls 里烘焙的原天空色块已剔除（换 CSS 天空后不再露边）
  assert.ok(!sceneUi.CAMPUS_SCENE_SVG.includes('fill="#3FB6FD"'), "残留烘焙天空色块");
  assert.ok(!sceneUi.CAMPUS_SCENE_SVG.includes('fill="#7ED5FC"'), "残留烘焙天空色块");
  // 素材约束：纯矢量、无脚本 / 位图 / 滤镜 / 事件属性
  for (const banned of [/<image\b/i, /<script\b/i, /<style\b/i, /<filter\b/i, /<foreignObject\b/i, /<text\b/i, /\son[a-z]+\s*=/i]) {
    assert.ok(!banned.test(sceneUi.CAMPUS_SCENE_SVG), `CAMPUS_SCENE_SVG 含禁止内容 ${banned}`);
  }
  // 情景区块：根节点 + 气象图层 + 大字报（左上）；无旧窗灯 use
  assert.ok(sceneUi.SCENE_MARKUP.includes('class="awc-scene"'));
  assert.ok(sceneUi.SCENE_MARKUP.includes('data-wx="unknown"'));
  assert.ok(sceneUi.SCENE_MARKUP.includes('class="awc-hero__temp"'));
  assert.ok(sceneUi.SCENE_MARKUP.includes('class="awc-hero__pill"'));
  assert.ok(sceneUi.SCENE_MARKUP.includes('class="awc-hero__range"'));
  assert.ok(!sceneUi.SCENE_MARKUP.includes("awc-lights"));
  assert.ok(!sceneUi.SCENE_MARKUP.includes("campus-windows"));
  // Chromium 108 禁区：样式里不得出现这些新语法
  for (const banned of ["color-mix(", "oklch(", "lch(", "text-wrap:balance", "& {"]) {
    assert.ok(!sceneUi.SCENE_CSS.includes(banned), `SCENE_CSS 出现禁区语法 ${banned}`);
  }
  assert.ok(sceneUi.SCENE_CSS.includes("prefers-reduced-motion"));
});

test("情景：withCampusScene 插在 <section class=\"hero\"> 之前且不改动 rest", () => {
  const html = '<main class="weather-ui"><header class="topbar"></header><section class="hero"></section><div class="footer-cap"></div></main>';
  const out = sceneUi.withCampusScene(html);
  const sceneAt = out.indexOf('class="awc-scene"');
  const heroAt = out.indexOf('<section class="hero"');
  assert.ok(sceneAt > -1 && heroAt > -1 && sceneAt < heroAt);
  assert.ok(out.endsWith('<section class="hero"></section><div class="footer-cap"></div></main>'));
  // 找不到锚点时原样返回
  assert.equal(sceneUi.withCampusScene("<div></div>"), "<div></div>");
});

// ---------------------------------------------------------------------------
// 今日页首屏 v2：大字报（情景内）+ Liquid Glass 主卡 + 底边玻璃条
// ---------------------------------------------------------------------------

const firstUi = artifactModule("ui/firstscreen.js");

test("首屏：withFirstScreen 插入情景、把 hero 换成主卡并在其后接底边玻璃条", () => {
  const html =
    '<main class="weather-ui"><header class="topbar"></header>' +
    '<section class="hero" aria-label="当前天气"><div class="hero__surface"><div class="hero__temp">17</div></div></section>' +
    '<section class="alert"></section><section class="hourly"></section>' +
    '<div class="footer-cap"></div></main>';
  const out = firstUi.withFirstScreen(html);
  const sceneAt = out.indexOf('class="awc-scene"');
  const mainAt = out.indexOf('class="hero awc-main"');
  const dockAt = out.indexOf('class="awc-dock"');
  const alertAt = out.indexOf('<section class="alert"');
  const hourlyAt = out.indexOf('<section class="hourly"');
  // 顺序：情景（含大字报）→ 主卡 → 底边玻璃条 → 其余卡片
  assert.ok(sceneAt > -1 && mainAt > sceneAt && dockAt > mainAt && alertAt > dockAt && hourlyAt > alertAt);
  // 负责人旧 hero 卡内容被替换，不残留
  assert.ok(!out.includes("hero__surface"));
  assert.ok(!out.includes('class="hero__temp"'));
  // 主卡字段壳子齐全（数据由 modal 绑定）
  for (const cls of [
    "awc-main__sum--precip",
    "awc-main__big--prob",
    "awc-main__v--feels",
    "awc-main__s--feels",
    "awc-main__v--wind",
    "awc-main__s--wind",
    "awc-main__v--air",
    "awc-main__s--air",
    "awc-main__v--humidity",
    "awc-main__note--state",
  ]) {
    assert.ok(out.includes(cls), `主卡缺少 ${cls}`);
  }
  // 大字报三项（天气现象胶囊 / 实时气温 / 最高最低）也在情景内
  for (const cls of ["awc-hero__pill", "awc-hero__temp", "awc-hero__range"]) {
    assert.ok(out.includes(cls), `大字报缺少 ${cls}`);
  }
  assert.ok(out.includes("↓ 下滑查看更多"));
  // 找不到 hero 锚点时原样返回
  assert.equal(firstUi.withFirstScreen("<div></div>"), "<div></div>");
});

test("首屏：其余卡片保持原样（不合并、不删除），仍排在首屏之后", () => {
  const generatedUi = artifactModule("ui/generated.js");
  const factsUi = artifactModule("ui/facts.js");
  const out = firstUi.withFirstScreen(
    factsUi.withTodayFacts(pages.expandOwnerHtml(generatedUi.WEATHER_UI_HTML)),
  );
  const order = [
    'class="awc-scene"',
    'class="hero awc-main"',
    'class="awc-dock"',
    '<section class="alert"',
    '<section class="hourly"',
    '<section class="details"',
    'class="awu-facts"',
    '<footer class="footer"',
  ].map((marker) => out.indexOf(marker));
  for (let i = 0; i < order.length; i += 1) {
    assert.ok(order[i] > -1, `缺少 ${i}`);
    if (i > 0) assert.ok(order[i] > order[i - 1], `顺序错误：第 ${i} 项`);
  }
});

test("首屏：Liquid Glass 亮系（Chromium 108 可用），不含禁区语法", () => {
  const css = firstUi.FIRST_SCREEN_CSS;
  assert.ok(css.includes(".hero.awc-main"));
  assert.ok(css.includes(".awc-dock"));
  assert.ok(css.includes("-webkit-backdrop-filter: blur(18px) saturate(155%)"));
  assert.ok(css.includes("linear-gradient(145deg, rgba(255, 255, 255, 0.80), rgba(255, 255, 255, 0.54))"));
  for (const banned of ["color-mix(", "oklch(", "lch(", "text-wrap:balance", "& {"]) {
    assert.ok(!css.includes(banned), `FIRST_SCREEN_CSS 出现禁区语法 ${banned}`);
  }
});


// ---------------------------------------------------------------------------
// 第 4 轮数据扩展：云量 / 紫外线 / 日出日落
// ---------------------------------------------------------------------------

function richPayload() {
  const payload = forecastPayload();
  payload.current.cloud_cover = 2;
  payload.current.uv_index = 1.2;
  payload.daily.uv_index_max = [5.6, 6.2, 3.1];
  payload.daily.sunrise = ["2026-12-27T07:12", "2026-12-28T07:12", "2026-12-29T07:13"];
  payload.daily.sunset = ["2026-12-27T18:09", "2026-12-28T18:09", "2026-12-29T18:10"];
  return payload;
}

test("请求 URL 带齐云量 / 紫外线 / 日出日落字段", () => {
  const url = buildForecastUrl(DEFAULT_LOCATION);
  assert.ok(url.includes("cloud_cover"));
  assert.ok(url.includes("uv_index"));
  assert.ok(url.includes("uv_index_max"));
  assert.ok(url.includes("sunrise"));
  assert.ok(url.includes("sunset"));
});

test("解析预报：云量 / 紫外线 / 每日紫外线峰值 / 日出日落", () => {
  const snapshot = parseForecast(richPayload(), DEFAULT_LOCATION, "2026-12-27T02:35:00.000Z");
  assert.equal(snapshot.cloudCover, 2);
  assert.equal(snapshot.uvIndex, 1.2);
  assert.equal(snapshot.daily[0].uvIndexMax, 5.6);
  assert.equal(snapshot.daily[0].sunrise, "2026-12-27T07:12");
  assert.equal(snapshot.daily[0].sunset, "2026-12-27T18:09");
  // 字段缺失 → null（不得当 0）
  const bare = parseForecast(forecastPayload(), DEFAULT_LOCATION, "2026-12-27T02:35:00.000Z");
  assert.equal(bare.cloudCover, null);
  assert.equal(bare.uvIndex, null);
  assert.equal(bare.daily[0].uvIndexMax, null);
  assert.equal(bare.daily[0].sunrise, null);
  assert.equal(bare.daily[0].sunset, null);
});

test("紫外线档位（GB/T 36744-2018 五级，连续区间）", () => {
  assert.equal(uvLevelOf(0), "弱");
  assert.equal(uvLevelOf(2), "弱");
  assert.equal(uvLevelOf(2.9), "弱");
  assert.equal(uvLevelOf(3), "中等");
  assert.equal(uvLevelOf(5), "中等");
  assert.equal(uvLevelOf(5.6), "中等");
  assert.equal(uvLevelOf(6), "强");
  assert.equal(uvLevelOf(7.9), "强");
  assert.equal(uvLevelOf(8), "很强");
  assert.equal(uvLevelOf(10.9), "很强");
  assert.equal(uvLevelOf(11), "极强");
  assert.equal(uvLevelOf(null), "—");
  assert.equal(uvLevelOf(-1), "—");
});

test("视图：今日客观指标（湿度 / 紫外线 / 日出日落 / 云量）", () => {
  const snapshot = parseForecast(richPayload(), DEFAULT_LOCATION, "2026-12-27T02:35:00.000Z");
  const view = buildWeatherView(readyStateOf(snapshot));
  assert.equal(view.facts.humidityText, "60%");
  assert.equal(view.facts.uvText, "1.2");
  assert.equal(view.facts.uvSub, "弱 · 今日最高 5.6（中等）");
  assert.equal(view.facts.sunText, "07:12 / 18:09");
  assert.equal(view.facts.cloudText, "2%");
});

test("视图：缺云量/紫外线/日出日落时显示 —，旧缓存快照不抛错", () => {
  const snapshot = parseForecast(forecastPayload(), DEFAULT_LOCATION, "2026-12-27T02:35:00.000Z");
  const view = buildWeatherView(readyStateOf(snapshot));
  assert.equal(view.facts.uvText, "—");
  assert.equal(view.facts.uvSub, "—");
  assert.equal(view.facts.sunText, "—");
  assert.equal(view.facts.cloudText, "—");
  assert.equal(view.facts.humidityText, "60%");
  // 旧缓存里根本没有这些键（undefined）
  const cached = readyStateOf(snapshot);
  delete cached.snapshot.cloudCover;
  delete cached.snapshot.uvIndex;
  const cachedView = buildWeatherView(cached);
  assert.equal(cachedView.facts.cloudText, "—");
  assert.equal(cachedView.facts.uvText, "—");
});

test("今日指标条：插入位置、结构与「只给事实不给建议」", () => {
  const factsUi = artifactModule("ui/facts.js");
  const html = '<main class="weather-ui"><section class="details"></section><div class="footer-cap"></div><footer class="footer"></footer></main>';
  const out = factsUi.withTodayFacts(html);
  const factsAt = out.indexOf('class="awu-facts"');
  const capAt = out.indexOf('<div class="footer-cap"');
  assert.ok(factsAt > -1 && capAt > -1 && factsAt < capAt);
  assert.ok(out.indexOf('<section class="details">') < factsAt);
  // 四个指标块 + 五个动态句柄
  for (const cls of [
    "awu-fact__value--humidity",
    "awu-fact__value--uv",
    "awu-fact__sub--uv",
    "awu-fact__value--sun",
    "awu-fact__value--cloud",
  ]) {
    assert.ok(factsUi.TODAY_FACTS_MARKUP.includes(cls), `缺少句柄 ${cls}`);
  }
  // 客观口径：不得出现任何建议 / 结论词
  for (const banned of ["建议", "适合", "带伞", "注意", "防晒", "户外", "适宜"]) {
    assert.ok(!factsUi.TODAY_FACTS_MARKUP.includes(banned), `指标条出现主观词 ${banned}`);
  }
  assert.ok(factsUi.FACTS_CSS.includes(".anno-weather-ui .awu-facts"));
});

// ---------------------------------------------------------------------------
// 官方气象预警（NMC，三道关）
// ---------------------------------------------------------------------------

const alarm = artifactModule("weather/alarm.js");

function alarmListPayload(list) {
  return { data: { page: { list } } };
}

const ALARM_DETAIL_HTML =
  "<html><body><div class='alarm'>" +
  "<p>海口市气象台2026年12月30日09时00分发布暴雨橙色预警信号：海口市美兰区东部3小时内降雨量将达50毫米以上，请注意防范。</p>" +
  "</div></body></html>";

test("预警：标题拆分与级别识别", () => {
  assert.deepEqual(alarm.alarmSplit("海口市气象台发布暴雨橙色预警信号"), [
    "海口市气象台",
    "暴雨橙色预警信号",
  ]);
  assert.deepEqual(alarm.alarmSplit("只有一句没有发布"), ["", "只有一句没有发布"]);
});

test("预警：三道关（本地台 / 与在校学生有关 / 影响范围覆盖本校）", () => {
  // 本地台 + 常见现象 → 留
  assert.equal(alarm.alarmKeep("海口市气象台", "暴雨橙色预警信号", ""), true);
  assert.equal(alarm.alarmKeep("海南省气象台", "台风橙色预警信号", ""), true);
  // 非本地台 → 丢
  assert.equal(alarm.alarmKeep("三亚市气象台", "暴雨橙色预警信号", ""), false);
  assert.equal(alarm.alarmKeep("海南省气象台", "海上大风蓝色预警信号", ""), false);
  // 正文点名海口 / 美兰 → 留；点名其他市县 → 丢
  assert.equal(alarm.scopeOk("海口市气象台", "海口市美兰区东部将出现强降水", "暴雨橙色预警信号"), true);
  assert.equal(alarm.scopeOk("海口市气象台", "三亚市东部将出现强降水", "暴雨橙色预警信号"), false);
  assert.equal(alarm.scopeOk("海南省气象台", "琼州海峡海面风力增大", "大风蓝色预警信号"), false);
});

test("预警：解析列表（解除过滤 / 排序 / 结构异常抛错）", () => {
  const list = alarm.parseAlarmList(
    alarmListPayload([
      { alertid: "1", title: "海口市气象台发布大雾黄色预警信号", issuetime: "2026/12/30 06:00" },
      { alertid: "2", title: "海口市气象台发布暴雨橙色预警信号", issuetime: "2026/12/30 09:00" },
      { alertid: "3", title: "海口市气象台解除暴雨橙色预警信号", issuetime: "2026/12/30 10:00" },
      { alertid: "4", title: "三亚市气象台发布暴雨橙色预警信号", issuetime: "2026/12/30 09:30" },
    ]),
  );
  assert.equal(list.length, 2);
  // 级别高的排前面（橙色在黄色前）
  assert.equal(list[0].id, "2");
  assert.equal(list[0].level, "橙色");
  assert.equal(list[1].level, "黄色");
  assert.equal(list[0].body, "");
  assert.equal(list[0].scope, "unverified");
  // 结构异常必须抛错（不能装作「今天没预警」）
  assert.throws(() => alarm.parseAlarmList({}));
  assert.throws(() => alarm.parseAlarmList({ data: { page: {} } }));
  assert.deepEqual(alarm.parseAlarmList(alarmListPayload([])), []);
});

test("预警：fetchAlarms 成功（列表 + 正文）与失败不冒充空", async () => {
  const ok = await alarm.fetchAlarms({
    httpJson: async () => ({
      ok: true,
      value: alarmListPayload([
        { alertid: "9", title: "海口市气象台发布暴雨橙色预警信号", issuetime: "2026/12/30 09:00" },
      ]),
    }),
    httpText: async () => ({ ok: true, value: ALARM_DETAIL_HTML }),
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.items.length, 1);
  assert.equal(ok.items[0].title, "海口市气象台发布暴雨橙色预警信号");
  assert.equal(ok.items[0].scope, "verified");
  assert.ok(ok.items[0].body.includes("降雨量将达50毫米以上"));

  // 列表接口失败 → ok:false（调用方保留上次结果，不能当成空数组）
  const down = await alarm.fetchAlarms({
    httpJson: async () => ({ ok: false, reason: "HTTP 500" }),
  });
  assert.equal(down.ok, false);
  assert.ok(down.reason.includes("HTTP 500"));

  // 拿不到正文 → 保留预警，但范围标未核实
  const noBody = await alarm.fetchAlarms({
    httpJson: async () => ({
      ok: true,
      value: alarmListPayload([
        { alertid: "9", title: "海口市气象台发布暴雨橙色预警信号", issuetime: "2026/12/30 09:00" },
      ]),
    }),
    httpText: async () => ({ ok: false, reason: "timeout" }),
  });
  assert.equal(noBody.ok, true);
  assert.equal(noBody.items.length, 1);
  assert.equal(noBody.items[0].scope, "unverified");
  assert.equal(noBody.items[0].body, "");

  // 空列表（结构正确）才是真正的「没有预警」
  const empty = await alarm.fetchAlarms({
    httpJson: async () => ({ ok: true, value: alarmListPayload([]) }),
  });
  assert.equal(empty.ok, true);
  assert.equal(empty.items.length, 0);
});

test("预警：正文提取与时间显示", () => {
  const body = alarm.alarmBodyFromHtml(ALARM_DETAIL_HTML);
  assert.ok(body.startsWith("海口市美兰区东部"));
  assert.equal(alarm.alarmBodyFromHtml("<div>无内容</div>"), "");
  const now = new Date(2026, 11, 30, 12, 0, 0);
  assert.equal(alarm.alarmTimeText("2026/12/30 09:00", now), "09:00");
  assert.equal(alarm.alarmTimeText("2026/12/29 23:10", now), "12/29 23:10");
  assert.equal(alarm.alarmTimeText("", now), "");
});

test("视图：提醒卡优先原样转述官方预警，并区分「无预警」与「未获取」", () => {
  const snapshot = snapshotOf(forecastPayload());

  const withAlarm = buildWeatherView(
    readyStateOf(snapshot, {
      alarms: {
        status: "ok",
        fetchedAt: 1,
        error: "",
        items: [
          {
            id: "9",
            title: "海口市气象台发布暴雨橙色预警信号",
            issuer: "海口市气象台",
            signal: "暴雨橙色预警信号",
            level: "橙色",
            time: "2026/12/30 09:00",
            body: "海口市美兰区东部将出现强降水",
            scope: "verified",
          },
        ],
      },
    }),
  );
  assert.equal(withAlarm.alertText, "海口市气象台发布暴雨橙色预警信号");
  assert.equal(withAlarm.alertCountText, "1 条预警");
  assert.equal(withAlarm.alertKind, "rain");

  const noAlarm = buildWeatherView(
    readyStateOf(snapshot, {
      alarms: { status: "ok", items: [], error: "", fetchedAt: 1 },
    }),
  );
  assert.equal(noAlarm.alertCountText, "无官方预警");
  assert.equal(noAlarm.alertText, "04:00 起降水概率 55%");

  const failed = buildWeatherView(
    readyStateOf(snapshot, {
      alarms: { status: "error", items: [], error: "HTTP 500", fetchedAt: 0 },
    }),
  );
  assert.equal(failed.alertCountText, "官方预警未获取");

  // 老状态（没有 alarms 字段）沿用本地要点计数
  const legacy = buildWeatherView(readyStateOf(snapshot));
  assert.equal(legacy.alertCountText, "2 项");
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
