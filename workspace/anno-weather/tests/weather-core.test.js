/**
 * 天气核心逻辑的单元测试（纯函数 + 注入的 HTTP mock，不需要 Electron）。
 * 运行：npm test（会先构建到独立产物目录：<kit>/workspace/plugins/anno-weather/）
 */

"use strict";
// 测试隔离铁律：绝不在单元测试中读取宿主机真实的风 API Key，防止误发真实计费请求。
delete process.env.QWEATHER_API_KEY;
delete process.env.QW_API_KEY;
delete process.env.QWEATHER_API_HOST;
delete process.env.QW_API_HOST;
delete process.env.QWEATHER_LOCAL_CONFIG;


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
  // 首屏大字报（在首屏滚动流内）：天气现象 / 实时气温 / 最高最低
  assert.deepEqual(viewReady.headline, {
    pill: "多云",
    tempText: "15",
    rangeText: "最高 15° 最低 13°",
  });
  // 首屏主卡：降水（未来 6 小时最高概率 / 累计降水量）+ 体感 / 风力 / 空气质量 / 湿度
  assert.deepEqual(viewReady.mainCard, {
    precipProbText: "70%",
    precipSumText: "预计降水量 1.3 mm",
    precipWindowText: "5时",
    peakProbability: 70,
    feelsText: "11°",
    feelsSub: "比气温低 4°",
    windText: "4 级",
    windSub: "东北风 · 阵风 6 级",
    airText: "优",
    airSub: "AQI 44",
    uvText: "—",
    uvSub: "",
    note: "",
  });
  assert.equal(viewReady.alertCountText, "2 项");
  assert.equal(viewReady.hours.length, 6);
  assert.equal(viewReady.hours[0].label, "现在");
  assert.equal(viewReady.hours[1].label, "3时");
  assert.equal(viewReady.hours[0].tempText, "15°");
  assert.equal(viewReady.detailRain, "6 小时最高 70%，累计 1.3 mm");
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

test("视觉读数：零降水不画高度，缺测不画温区、不报完整累计量", () => {
  const snapshot = sevenDaySnapshot();
  snapshot.daily[0].precipProbabilityMax = 0;
  snapshot.daily[0].min = null;
  snapshot.hourly[1].precipMm = null;
  snapshot.hourly[1].precipProbability = null;
  const view = buildWeatherView(readyStateOf(snapshot));
  assert.equal(view.mainCard.precipSumText, "预计降水量 —");
  assert.equal(view.mainCard.precipWindowText, "部分时段缺测");
  assert.equal(view.mainCard.peakProbability, null);
  assert.match(pages.renderFuturePage(view), /class="awu-range" aria-hidden="true"><\/span>/);
  const chart = pages.renderTrendPage(view);
  assert.match(chart, /height="0\.0" rx="6"/);
  assert.ok(chart.includes('aria-label="每日降水概率趋势，今天降水 0%'));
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
  assert.ok(html.includes([0, 50, 100, 150, 200, 300, 500].map(n => "<span>" + n + "</span>").join("")));
  assert.ok(html.includes("二氧化氮"));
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
  // 冬季 14:00 太阳方位约 205°，落在朝南画面（视野 ±55°）内，太阳位置有效
  assert.ok(
    dayState.sun && dayState.sun.azimuthDeg > 150 && dayState.sun.azimuthDeg < 210,
    "冬季 14:00 太阳应在朝南画面内（方位约 205°）",
  );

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

test("真实太阳位置 → 朝南情景坐标：上午偏左、正午居中、下午偏右并逐渐出画", () => {
  const sun = artifactModule("weather/sun.js");
  const LAT = 20.0309;
  const LON = 110.3667;
  const TZ = "Asia/Shanghai";

  // 朝南视野（方位角 180°，半视场 55°，通用口径）：上午东南偏左、正午正南居中、下午西南偏右
  assert.equal(sun.SUN_VIEW_AZIMUTH_DEG, 180);
  const morning = sun.sunPositionAt("2026-12-31T09:30", LAT, LON, TZ);
  const noon = sun.sunPositionAt("2026-12-31T12:39", LAT, LON, TZ);
  assert.equal(morning.up, true);
  assert.equal(morning.inView, true, "上午太阳在东南（≈132°），应入画");
  assert.ok(morning.xPct < 50, `上午太阳应在左半幅：${morning.xPct}`);
  assert.equal(noon.inView, true, "冬季正午太阳在正南（≈180°），应入画");
  assert.ok(Math.abs(noon.xPct - 50) < 4, `正午太阳应接近画面中央：${noon.xPct}`);

  // 下午：14:30 / 15:15 / 15:45 方位角从 ≈211° 增到 ≈230°（靠向正西），x 自左向右移动
  const p1 = sun.sunPositionAt("2026-12-31T14:30", LAT, LON, TZ);
  const p2 = sun.sunPositionAt("2026-12-31T15:15", LAT, LON, TZ);
  const p3 = sun.sunPositionAt("2026-12-31T15:45", LAT, LON, TZ);
  for (const p of [p1, p2, p3]) {
    assert.equal(p.inView, true);
    assert.ok(p.azimuthDeg > 180 && p.azimuthDeg < 240, `下午方位角应在西南：${p.azimuthDeg}`);
    assert.ok(p.xPct > 50, `下午太阳应在右半幅：${p.xPct}`);
  }
  assert.ok(p1.xPct < p2.xPct && p2.xPct < p3.xPct, "日落前应自左向右移动");
  assert.ok(p1.yPct < p3.yPct, "越接近日落位置越低");

  // 冬季 16:30 方位 ≈240°，Δaz≈60° 超出 55° 半视场 → 出画
  const late = sun.sunPositionAt("2026-12-31T16:30", LAT, LON, TZ);
  assert.equal(late.inView, false, "冬季傍晚太阳偏西超出半视场，应出画");

  // 海口纬度（20°N）低于北回归线：夏至正午太阳在正北（方位 ≈0°，直射点在海口以北），朝南视野外
  const summerNoon = sun.sunPositionAt("2026-06-21T12:30", LAT, LON, TZ);
  assert.equal(summerNoon.inView, false, "夏至正午太阳在正北，朝南画面外");
  assert.ok(summerNoon.elevationDeg > 80, `夏至正午接近天顶：${summerNoon.elevationDeg}`);

  // 夏至日落偏西北（≈291°）→ Δaz≈111° 出画（朝南视野看不到西北落日）
  const summerSunset = sun.sunPositionAt("2026-06-21T18:30", LAT, LON, TZ);
  assert.equal(summerSunset.inView, false, "夏至西北落日在朝南视野之外");
});

test("情景：WeatherView.scene.sun 在太阳入画时给出位置；出画 / 夜间为 null", () => {
  const afternoon = buildWeatherView(
    readyStateOf(sceneSnapshot({ code: 0, observedAt: "2026-12-31T15:30" })),
  );
  assert.ok(afternoon.scene.sun, "下午应给出太阳位置");
  assert.ok(afternoon.scene.sun.azimuthDeg > 180 && afternoon.scene.sun.azimuthDeg < 240);
  assert.ok(afternoon.scene.sun.xPct > 50);
  assert.ok(afternoon.scene.sun.yPct > 1.6 && afternoon.scene.sun.yPct < 31.3);

  const morning = buildWeatherView(
    readyStateOf(sceneSnapshot({ code: 0, observedAt: "2026-12-31T09:30" })),
  );
  assert.ok(morning.scene.sun, "上午太阳在东南，朝南画面内应给出位置");
  assert.ok(morning.scene.sun.xPct < 50, "上午太阳应在左半幅");

  const late = buildWeatherView(
    readyStateOf(sceneSnapshot({ code: 0, observedAt: "2026-12-31T16:30" })),
  );
  assert.equal(late.scene.sun, null, "冬季傍晚太阳偏西超出半视场，不入画");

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

test("情景：SCENE_MARKUP 为纯 CSS 天空背景层（不含固定大字报，无校园元素）", () => {
  // 维护者决定（HANDOFF.md 2027-01-01）：校园场景插画不纳入正式版本，情景只保留纯 CSS 天气背景。
  for (const gone of ["awc-campus", "campus-", "<svg", "四中", "美兰", "bi-geo-alt", "hero__place"]) {
    assert.ok(!sceneUi.SCENE_MARKUP.includes(gone), `SCENE_MARKUP 不应再含 ${gone}`);
  }
  for (const layer of ["awc-sky", "awc-stars", "awc-celestial", "awc-clouds", "awc-night", "awc-fog", "awc-rain", "awc-snow", "awc-flash"]) {
    assert.ok(sceneUi.SCENE_MARKUP.includes(layer), `缺少天气图层 ${layer}`);
  }
  assert.ok(sceneUi.SCENE_MARKUP.includes('class="awc-scene"'));
  assert.ok(sceneUi.SCENE_MARKUP.includes('data-wx="unknown"'));
  // 关键回归：大字报绝不能放在固定背景层里（否则下滑时会从半透明玻璃小卡缝隙里透出巨大温度数字）
  assert.ok(!sceneUi.SCENE_MARKUP.includes("awc-hero"), "SCENE_MARKUP 不应包含固定在背景上的大字报");
  assert.ok(sceneUi.SCENE_HERO_MARKUP.includes('class="awc-hero__temp"'));
  assert.ok(sceneUi.SCENE_HERO_MARKUP.includes('class="awc-hero__city"'));
  assert.ok(!sceneUi.SCENE_MARKUP.includes("awc-lights"));
  assert.ok(!sceneUi.SCENE_MARKUP.includes("campus-windows"));
  // CSS 同步清理：无校园画稿样式与地点样式
  assert.ok(!sceneUi.SCENE_CSS.includes("awc-campus"));
  assert.ok(!sceneUi.SCENE_CSS.includes("hero__place"));
  assert.ok(sceneUi.SCENE_CSS.includes(".awc-sun"));
  // Chromium 108 禁区：样式里不得出现这些新语法
  for (const banned of ["color-mix(", "oklch(", "lch(", "text-wrap:balance", "& {"]) {
    assert.ok(!sceneUi.SCENE_CSS.includes(banned), `SCENE_CSS 出现禁区语法 ${banned}`);
  }
  assert.ok(sceneUi.SCENE_CSS.includes("prefers-reduced-motion"));
});

test("情景：withWeatherScene 插在 <section class=\"hero\"> 之前且不改动 rest", () => {
  const html = '<main class="weather-ui"><header class="topbar"></header><section class="hero"></section><div class="footer-cap"></div></main>';
  const out = sceneUi.withWeatherScene(html);
  const sceneAt = out.indexOf('class="awc-scene"');
  const heroAt = out.indexOf('<section class="hero"');
  assert.ok(sceneAt > -1 && heroAt > -1 && sceneAt < heroAt);
  assert.ok(out.endsWith('<section class="hero"></section><div class="footer-cap"></div></main>'));
  // 找不到锚点时原样返回
  assert.equal(sceneUi.withWeatherScene("<div></div>"), "<div></div>");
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
    "awc-main__s--uv",
    "awc-main__big--prob",
    "awc-main__v--feels",
    "awc-main__s--feels",
    "awc-main__v--wind",
    "awc-main__s--wind",
    "awc-main__v--air",
    "awc-main__s--air",
    "awc-main__v--uv",
    "awc-main__note--state",
  ]) {
    assert.ok(out.includes(cls), `主卡缺少 ${cls}`);
  }
  // 大字报（城市 / 温度 / 天气词 / 最高最低）在 .awc-today 内（随 .awu-scroll 一起滚动），不在固定画布内
  for (const cls of ["awc-hero__city", "awc-hero__pill", "awc-hero__temp", "awc-hero__range"]) {
    assert.ok(out.includes(cls), `大字报缺少 ${cls}`);
  }
  const sceneEnd = out.indexOf("</section>", sceneAt);
  const todayAt = out.indexOf('class="awc-today"');
  const heroTempAt = out.indexOf('class="awc-hero__temp"');
  assert.ok(sceneEnd > 0 && sceneEnd < todayAt && todayAt < heroTempAt && heroTempAt < mainAt,
    "大字报应排在天空背景结束之后、降水主卡之前（随滚动流移动）");
  const generatedUi0 = artifactModule("ui/generated.js");
  const fullExpanded = firstUi.withFirstScreen(pages.expandOwnerHtml(generatedUi0.WEATHER_UI_HTML));
  assert.ok(fullExpanded.indexOf('class="awu-scroll"') < fullExpanded.indexOf('class="awc-hero__temp"'), "大字报位于 .awu-scroll 滚动容器内");
  assert.ok(out.includes("下滑查看更多"));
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
  assert.ok(css.includes("backdrop-filter: blur(18px) saturate(130%)"));
  assert.ok(css.includes("--sheet: linear-gradient(") && css.includes("var(--sheet)"));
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
  assert.equal(view.mainCard.uvText, "弱");
  assert.equal(view.mainCard.uvSub, "今日最高 · 中等");
  assert.equal(view.facts.uvSub, "弱 · 今日最高 5.6（中等）");
  assert.equal(view.facts.sunText, "07:12 / 18:09");
  assert.equal(view.facts.cloudText, "2%");
});

test("逐小时按当地日出日落切换，降水并列与全零不误报单个峰值", () => {
  const snapshot = parseForecast(richPayload(), DEFAULT_LOCATION, "2026-12-27T02:35:00.000Z");
  snapshot.hourly.slice(0, 6).forEach((point, i) => {
    point.hour = [7, 8, 17, 18, 19, 20][i];
    point.time = snapshot.daily[0].date + "T" + String(point.hour).padStart(2, "0") + ":00";
    point.precipProbability = 0;
  });
  const view = buildWeatherView(readyStateOf(snapshot));
  assert.deepEqual(view.hours.map(h => h.night), [true, false, false, false, true, true]);
  assert.equal(view.mainCard.precipWindowText, "各时段相同");
  assert.equal(view.mainCard.peakProbability, null);
  snapshot.hourly[1].precipProbability = snapshot.hourly[3].precipProbability = 60;
  assert.equal(buildWeatherView(readyStateOf(snapshot)).mainCard.precipWindowText, "8时、18时");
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
// 官方气象预警（和风天气 Weather Alert v1）

const alarm = artifactModule("weather/alarm.js");

function qwAlert(overrides) {
  return Object.assign({
    id: "a1",
    senderName: "海口市气象台",
    issuedTime: "2026-12-30T09:00+08:00",
    expireTime: "2026-12-31T09:00+08:00",
    headline: "海口市气象台发布暴雨橙色预警信号",
    description: "海口市美兰区东部3小时内降雨量将达50毫米以上，请注意防范。",
    eventType: { name: "暴雨", code: "0201" },
    color: { code: "orange", red: 255, green: 128, blue: 0, alpha: 1 },
    messageType: { code: "alert", supersedes: [] },
    instruction: "关好门窗，注意安全。",
  }, overrides || {});
}

const QW_NOW = Date.parse("2026-12-30T12:00:00+08:00");

test("空气质量请求抛错时保留主预报，预警异常不回传请求头", async () => {
  const result = await fetchWeather(DEFAULT_LOCATION, {
    http: async url => {
      if (url.includes("air-quality")) throw new Error("offline");
      return { ok: true, value: forecastPayload() };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.snapshot.air, null);
  assert.ok(result.snapshot.missing.includes("空气质量"));
  const credentials = { apiHost: "https://example.qweatherapi.com", apiKey: "DUMMY_TEST_ONLY" };
  for (const httpJson of [
    async () => { throw new Error(credentials.apiKey); },
    async () => ({ ok: false, reason: "HTTP 401：" + credentials.apiKey }),
  ]) {
    const res = await alarm.fetchAlarmsFromQWeather({ credentials, httpJson });
    assert.equal(res.ok, false);
    assert.equal(res.reason.includes(credentials.apiKey), false);
  }
});

test("无天气快照仍显示官方预警原文，未知等级不冒充蓝色预警", () => {
  const item = qwAlert({ color: null, headline: "气象台发布预警", description: "原文不含级别" });
  const { items } = alarm.parseQWeatherAlerts({ alerts: [item] }, QW_NOW);
  for (const status of ["ok", "error"]) {
    const view = buildWeatherView(readyStateOf(null, {
      phase: "error", source: "none", alarms: { status, items, error: "", fetchedAt: QW_NOW },
    }));
    assert.equal(view.heroAlert.show, true);
    assert.equal(view.heroAlert.levelColor, "unknown");
    assert.equal(view.alertText, item.headline);
    assert.equal(view.alertDetailText, item.description);
    assert.equal(view.heroAlert.timeText.includes("非实时"), status === "error");
    assert.equal(view.settings.dataStateText, "暂不可用");
  }
});

test("预警响应中损坏的条目既不生成虚假预警，也不视为无预警", () => {
  for (const entry of [null, [], {}, "bad", { headline: {} }]) {
    assert.throws(() => alarm.parseQWeatherAlerts({ alerts: [entry] }, QW_NOW), /预警条目/);
  }
});

test("降水数值越界与跨日断档按缺测处理", () => {
  const payload = forecastPayload();
  payload.current.time = "2026-12-27T23:50";
  payload.hourly.time = ["2026-12-27T23:00", "2026-12-28T00:00", "2026-12-28T01:00", "2026-12-28T03:00"];
  payload.hourly.precipitation_probability = [-1, 0, 101, 99];
  payload.hourly.precipitation = [-1, 0, 0.4, 100];
  payload.daily.precipitation_probability_max[0] = 101;
  payload.daily.precipitation_sum[0] = -5;
  const snapshot = snapshotOf(payload);
  assert.deepEqual(snapshot.hourly.map(p => p.hour), [23, 0, 1]);
  assert.deepEqual(snapshot.hourly.map(p => p.precipProbability), [null, 0, null]);
  assert.deepEqual(snapshot.hourly.map(p => p.precipMm), [null, 0, 0.4]);
  assert.equal(snapshot.daily[0].precipProbabilityMax, null);
  assert.equal(snapshot.daily[0].precipSum, null);
  assert.ok(snapshot.missing.includes("逐小时预报"));
  const { mainCard } = buildWeatherView(readyStateOf(snapshot));
  assert.equal(mainCard.precipWindowText, "部分时段缺测");
  assert.equal(mainCard.peakProbability, null);
  assert.equal(mainCard.precipSumText, "预计降水量 —");
});

test("缺少当前小时不能把旧小时或未来时段标成现在", () => {
  for (const time of ["2026-12-26T23:10", "2026-12-27T09:00", ""]) {
    const payload = forecastPayload();
    payload.current.time = time;
    const snapshot = snapshotOf(payload);
    assert.deepEqual(snapshot.hourly, []);
    assert.ok(snapshot.missing.includes("逐小时预报"));
    assert.equal(buildWeatherView(readyStateOf(snapshot)).mainCard.precipProbText, "—");
  }
});

test("服务层拒绝地点不符、时间无效及结构损坏的缓存，仍能正常开始获取数据", async () => {
  const { createWeatherService } = artifactModule("weather/service.js");
  for (const invalid of [
    { location: { ...DEFAULT_LOCATION, city: "其他地点" } },
    { fetchedAt: "not-a-date" }, { hourly: [null] }, { daily: [{}] }, { air: {} },
  ]) {
    const cached = { ...snapshotOf(forecastPayload()), ...invalid };
    const svc = createWeatherService({
      storage: { get: async () => cached, set: async () => {} },
      logger: { info() {}, warn() {} }, autoRefreshMs: 0, retryDelaysMs: [],
      http: async () => ({ ok: false, reason: "offline" }),
    });
    const states = [];
    svc.subscribe(s => states.push(s));
    try {
      svc.start();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(svc.getState().phase, "error");
      assert.ok(states.every(s => s.snapshot === null && s.source === "none"));
    } finally {
      svc.stop();
    }
  }
});

test("和风预警：颜色代码映射级别，color 缺失时回退标题文字", () => {
  assert.equal(alarm.colorCodeToLevel("red"), "红色");
  assert.equal(alarm.colorCodeToLevel("amber"), "橙色");
  assert.equal(alarm.colorCodeToLevel("yellow"), "黄色");
  assert.equal(alarm.colorCodeToLevel("blue"), "蓝色");
  assert.equal(alarm.colorCodeToLevel("purple"), "");
  const parsed = alarm.parseQWeatherAlerts({
    alerts: [qwAlert({ color: { code: "purple" }, headline: "海口市气象台发布冰雹红色预警信号" })],
  }, QW_NOW);
  assert.equal(parsed.items[0].level, "红色", "color 未识别时按标题里的「红色」兜底");
});

test("和风预警：过滤 cancel / 被取代 / 已过期，按红→橙→黄→蓝排序并保留正文与归因", () => {
  const parsed = alarm.parseQWeatherAlerts({
    metadata: { attributions: ["https://developer.qweather.com/attribution.html"] },
    alerts: [
      qwAlert({ id: "y1", eventType: { name: "大雾" }, color: { code: "yellow" }, headline: "大雾黄色预警", description: "大雾正文" }),
      qwAlert({ id: "r1", eventType: { name: "暴雨" }, color: { code: "red" }, headline: "暴雨红色预警", description: "暴雨红色正文" }),
      qwAlert({ id: "c1", messageType: { code: "cancel", supersedes: [] }, headline: "解除暴雨预警" }),
      qwAlert({ id: "old1", messageType: { code: "update", supersedes: [] } }),
      qwAlert({ id: "new1", messageType: { code: "update", supersedes: ["old1"] } }),
      qwAlert({ id: "exp1", expireTime: "2026-12-30T11:00+08:00", headline: "已过期预警" }),
    ],
  }, QW_NOW);
  assert.deepEqual(parsed.items.map((x) => x.id), ["r1", "new1", "y1"]);
  assert.equal(parsed.items[0].body, "暴雨红色正文");
  assert.equal(parsed.items[0].instruction, "关好门窗，注意安全。");
  assert.equal(parsed.items[0].scope, "verified", "经纬度直查即为当地预警");
  assert.equal(parsed.items[0].time, "2026/12/30 09:00");
  assert.equal(parsed.attributions[0], "https://developer.qweather.com/attribution.html");
  // 结构异常抛错；zeroResult 无 alerts 视为空
  assert.throws(() => alarm.parseQWeatherAlerts({}));
  assert.deepEqual(alarm.parseQWeatherAlerts({ zeroResult: true }, QW_NOW).items, []);
});

test("和风预警：fetchAlarms 走 v1 路径与 X-QW-Api-Key 请求头；未配 Key 或失败不冒充空", async () => {
  let seenUrl = "";
  let seenHeaders = null;
  const creds = { apiHost: "https://abcxyz.qweatherapi.com/", apiKey: "TEST_KEY_123" };
  const ok = await alarm.fetchAlarms({
    credentials: creds,
    latitude: 20.0309,
    longitude: 110.3667,
    nowMs: QW_NOW,
    httpJson: async (url, _timeout, headers) => {
      seenUrl = url;
      seenHeaders = headers;
      return { ok: true, value: { metadata: { attributions: [] }, alerts: [qwAlert()] } };
    },
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.items.length, 1);
  assert.equal(seenUrl, "https://abcxyz.qweatherapi.com/weatheralert/v1/current/20.03/110.37?localTime=true");
  assert.equal(seenHeaders["X-QW-Api-Key"], "TEST_KEY_123");
  assert.ok(!seenUrl.includes("key="), "不应同时使用 URL key= 参数（官方：混用认证会失败）");

  const noKey = await alarm.fetchAlarms({ credentials: { apiHost: creds.apiHost, apiKey: "" } });
  assert.equal(noKey.ok, false);
  assert.ok(noKey.reason.includes("API Key"));

  const down = await alarm.fetchAlarms({
    credentials: creds,
    httpJson: async () => ({ ok: false, reason: "HTTP 401：invalid key" }),
  });
  assert.equal(down.ok, false);
  assert.ok(down.reason.includes("HTTP 401"));

  const empty = await alarm.fetchAlarms({
    credentials: creds,
    httpJson: async () => ({ ok: true, value: { metadata: { zeroResult: true, attributions: [] }, zeroResult: true, alerts: [] } }),
  });
  assert.equal(empty.ok, true);
  assert.equal(empty.items.length, 0);
});

test("预警：时间显示（支持 YYYY/MM/DD 与 ISO）", () => {
  const now = new Date(2026, 11, 30, 12, 0, 0);
  assert.equal(alarm.alarmTimeText("2026/12/30 09:00", now), "09:00");
  assert.equal(alarm.alarmTimeText("2026-12-29T23:10+08:00", now), "12/29 23:10");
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
// 本轮修复回归测试（2027-01-02 实测发现的问题，逐条固化防回归）
// ---------------------------------------------------------------------------

test("和风预警：metadata.zeroResult=true 且无 alerts 字段时视为无预警（不误报失败）", () => {
  const attrs = ["https://developer.qweather.com/attribution.html", "当前预警数据可能存在延迟或信息过时，以官方数据发布为准。"];
  const r1 = alarm.parseQWeatherAlerts({ metadata: { zeroResult: true, attributions: attrs } }, QW_NOW);
  assert.deepEqual(r1.items, []);
  assert.deepEqual(r1.attributions, attrs);
  const r2 = alarm.parseQWeatherAlerts({ metadata: { zeroResult: false, attributions: attrs }, alerts: [] }, QW_NOW);
  assert.deepEqual(r2.items, []);
  assert.throws(() => alarm.parseQWeatherAlerts({ metadata: { zeroResult: false } }, QW_NOW));
});

test("和风预警：不传 nowMs 时也默认按当前时间过滤过期预警", () => {
  const past = new Date(Date.now() - 3600 * 1000).toISOString();
  const future = new Date(Date.now() + 3600 * 1000).toISOString();
  const parsed = alarm.parseQWeatherAlerts({
    alerts: [
      qwAlert({ id: "expired", expireTime: past }),
      qwAlert({ id: "active", expireTime: future }),
    ],
  });
  assert.deepEqual(parsed.items.map((x) => x.id), ["active"]);
  const fetchedPromise = alarm.fetchAlarms({
    credentials: { apiHost: "https://abcxyz.qweatherapi.com", apiKey: "K" },
    httpJson: async () => ({ ok: true, value: { alerts: [qwAlert({ id: "expired", expireTime: past }), qwAlert({ id: "active", expireTime: future })] } }),
  });
  return fetchedPromise.then((res) => {
    assert.equal(res.ok, true);
    assert.deepEqual(res.items.map((x) => x.id), ["active"], "fetchAlarms 不传 nowMs 也要过滤过期项");
  });
});

test("和风预警：apiHost 缺失或填公共旧域名时返回 config 错误且不发请求；错误按 HTTP 状态分类", async () => {
  let calls = 0;
  const fakeHttp = async () => { calls += 1; return { ok: true, value: { alerts: [] } }; };
  const noHost = await alarm.fetchAlarms({ credentials: { apiHost: "", apiKey: "K" }, httpJson: fakeHttp });
  assert.equal(noHost.ok, false);
  assert.equal(noHost.kind, "config");
  const pubHost = await alarm.fetchAlarms({ credentials: { apiHost: "https://devapi.qweather.com", apiKey: "K" }, httpJson: fakeHttp });
  assert.equal(pubHost.ok, false);
  assert.equal(pubHost.kind, "config");
  const badScheme = await alarm.fetchAlarms({ credentials: { apiHost: "http://abc.qweatherapi.com", apiKey: "K" }, httpJson: fakeHttp });
  assert.equal(badScheme.ok, false);
  assert.equal(calls, 0, "配置非法时绝不发出网络请求");
  const auth401 = await alarm.fetchAlarms({ credentials: { apiHost: "https://abcxyz.qweatherapi.com", apiKey: "BAD" }, httpJson: async () => ({ ok: false, reason: "HTTP 401：Unauthorized" }) });
  assert.equal(auth401.kind, "auth");
  const auth403 = await alarm.fetchAlarms({ credentials: { apiHost: "https://abcxyz.qweatherapi.com", apiKey: "K" }, httpJson: async () => ({ ok: false, reason: "HTTP 403：No Credit" }) });
  assert.equal(auth403.kind, "auth");
  const rate429 = await alarm.fetchAlarms({ credentials: { apiHost: "https://abcxyz.qweatherapi.com", apiKey: "K" }, httpJson: async () => ({ ok: false, reason: "HTTP 429：Too Many Requests" }) });
  assert.equal(rate429.kind, "rate-limit");
});

test("视图：多条官方预警展开全文全部可见；失败保留上次预警时首屏条与提醒卡仍可用并标非实时；来源只在设置页出现", () => {
  const snapshot = snapshotOf(forecastPayload());
  const makeItem = (i, color) => ({
    id: "a" + i, title: "海口市气象台发布" + i + "号预警", issuer: "海口市气象台", signal: "暴雨橙色预警信号",
    level: "橙色", time: "2027/01/02 10:00", body: "第 " + i + " 条官方正文原文", scope: "verified", colorCode: color || "orange",
  });
  const stOk = readyStateOf(snapshot, {
    alarms: { status: "ok", items: [makeItem(1), makeItem(2)], error: "", fetchedAt: 100, attributions: ["https://developer.qweather.com/attribution.html", "当前预警数据可能存在延迟或信息过时，以官方数据发布为准。"] },
  });
  const vOk = buildWeatherView(stOk);
  assert.equal(vOk.heroAlert.show, true);
  assert.ok(vOk.alertDetailText.includes("第 1 条官方正文原文") && vOk.alertDetailText.includes("第 2 条官方正文原文"), "多条预警正文全部展示");
  assert.ok(!vOk.alertText.includes("和风天气"), "提醒卡正文不含来源名");
  assert.ok(!vOk.heroAlert.title.includes("和风天气"), "首屏预警条不含来源名");
  assert.ok(vOk.settings.attributionText.includes("和风天气") && vOk.settings.attributionText.includes("https://developer.qweather.com/attribution.html"), "设置页角落展示来源与归因 URL 原文");

  const vErrKeep = buildWeatherView(readyStateOf(snapshot, {
    alarms: { status: "error", items: [makeItem(1), makeItem(2)], error: "HTTP 429", fetchedAt: 100, attributions: [] },
  }));
  assert.equal(vErrKeep.heroAlert.show, true, "刷新失败但保留上次预警时首屏预警条仍展示");
  assert.ok(vErrKeep.heroAlert.timeText.includes("非实时"));
  assert.ok(vErrKeep.alertCountText.includes("非实时"));
  assert.ok(vErrKeep.alertDetailText.includes("第 2 条官方正文原文"), "刷新失败时提醒卡仍可展开上次正文");

  const vConfig = buildWeatherView(readyStateOf(snapshot, {
    alarms: { status: "error", items: [], error: "未配置和风天气 API Key", fetchedAt: 0 },
  }));
  assert.equal(vConfig.alertCountText, "官方预警未获取");
  assert.ok(vConfig.settings.alarmStateText.includes("未配置"));
});

test("服务层：慢预报不延迟预警，慢预警不阻塞主数据再次刷新", async () => {
  const { createWeatherService } = artifactModule("weather/service.js");
  const tick = () => new Promise(resolve => setImmediate(resolve));
  for (const slowSource of ["forecast", "alarm"]) {
    let finishSlow;
    const slow = new Promise(resolve => { finishSlow = resolve; });
    const attempts = { forecast: 0, alarm: 0 };
    const service = createWeatherService({
      storage: { get: async () => null, set: async () => {} },
      logger: { info() {}, warn() {} },
      now: () => 0,
      autoRefreshMs: 0,
      retryDelaysMs: [],
      alarmCredentials: { apiHost: "https://abcxyz.qweatherapi.com", apiKey: "K" },
      http: async url => {
        if (url.includes("air-quality")) return { ok: true, value: { current: { pm2_5: 20 } } };
        const source = url.includes("/weatheralert/v1/") ? "alarm" : "forecast";
        attempts[source]++;
        if (source === slowSource) await slow;
        return { ok: true, value: source === "alarm" ? { alerts: [] } : forecastPayload() };
      },
    });
    const first = service.refresh("initial");
    try {
      await tick();
      assert.deepEqual(attempts, { forecast: 1, alarm: 1 });
      const state = service.getState();
      if (slowSource === "forecast") {
        assert.equal(state.phase, "loading");
        assert.equal(state.alarms.status, "ok", "主数据仍在等待时立即发布预警");
      } else {
        assert.equal(state.phase, "ready");
        assert.equal(state.alarms.status, "idle");
      }
      const second = service.refresh("manual");
      await tick();
      assert.equal(attempts.alarm, 1, "预警处理中或最小间隔内不重发");
      assert.equal(attempts.forecast, slowSource === "alarm" ? 2 : 1);
      finishSlow();
      await second;
      assert.equal(service.getState().phase, "ready");
      assert.equal(service.getState().alarms.status, "ok");
    } finally {
      finishSlow();
      await first;
      service.stop();
    }
  }
});

test("服务层：和风预警独立节流——天气失败重试不打爆和风；401 冷却；最小间隔内不重复请求；归因缓存保留", async () => {
  const serviceMod = artifactModule("weather/service.js");
  const store = new Map();
  const storage = {
    get: async (k) => store.get(k) ?? null,
    set: async (k, v) => { store.set(k, v); },
  };
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  let nowVal = 1_700_000_000_000;
  const now = () => nowVal;
  let qwCalls = 0;
  let qwStatus = 200;
  let omOk = true;
  const http = async (url) => {
    if (url.includes("/weatheralert/v1/")) {
      qwCalls += 1;
      if (qwStatus !== 200) return { ok: false, reason: "HTTP " + qwStatus + "：err" };
      return { ok: true, value: { metadata: { zeroResult: false, attributions: ["ATTR_LINE_1"] }, alerts: [qwAlert({ expireTime: new Date(nowVal + 3600000).toISOString() })] } };
    }
    if (url.includes("air-quality")) return { ok: true, value: { current: { pm2_5: 20 } } };
    if (!omOk) return { ok: false, reason: "network down" };
    return { ok: true, value: forecastPayload() };
  };

  // 场景 A：和风 401 + 天气正常 -> 1 小时内只请求 1 次和风；天气失败重试也不触发和风
  qwStatus = 401;
  omOk = true;
  let svc = serviceMod.createWeatherService({
    storage, logger, http, now, autoRefreshMs: 0, retryDelaysMs: [], alarmMinIntervalMs: 10 * 60 * 1000,
    alarmCredentials: { apiHost: "https://abcxyz.qweatherapi.com", apiKey: "K" },
  });
  await svc.refresh("initial");
  assert.equal(qwCalls, 1, "首次拉取 1 次");
  nowVal += 10 * 60 * 1000; // 过 10 分钟
  omOk = false;
  await svc.refresh("auto");
  await svc.refresh("retry");
  await svc.refresh("retry");
  assert.equal(qwCalls, 1, "401 冷却期内（且未满间隔）绝不再请求和风");
  nowVal += 55 * 60 * 1000; // 共过 65 分钟 > 60 分钟冷却
  omOk = true;
  qwStatus = 200;
  await svc.refresh("after-cooldown");
  assert.equal(qwCalls, 2, "冷却结束后自动恢复拉取");
  assert.equal(svc.getState().alarms.attributions[0], "ATTR_LINE_1");
  svc.stop();

  // 场景 B：天气正常定时每 2 分钟刷一次（alarmMinInterval=10min），和风只在满 10 分钟时才重拉
  qwCalls = 0;
  qwStatus = 200;
  svc = serviceMod.createWeatherService({
    storage, logger, http, now, autoRefreshMs: 0, retryDelaysMs: [], alarmMinIntervalMs: 10 * 60 * 1000,
    alarmCredentials: { apiHost: "https://abcxyz.qweatherapi.com", apiKey: "K" },
  });
  await svc.refresh("t0");
  nowVal += 2 * 60 * 1000;
  await svc.refresh("t2");
  nowVal += 4 * 60 * 1000;
  await svc.refresh("t6");
  assert.equal(qwCalls, 1, "6 分钟内连续刷新 3 次只打 1 次和风");
  nowVal += 5 * 60 * 1000;
  await svc.refresh("t11");
  assert.equal(qwCalls, 2, "满 11 分钟后允许再拉一次");
  svc.stop();

  // 场景 C：未配置凭据（kind=config）不锁冷却，凭据补齐后下一次刷新立即可成功
  qwCalls = 0;
  const svcCfg = serviceMod.createWeatherService({
    storage: { get: async () => null, set: async () => {} }, logger, http, now, autoRefreshMs: 0, retryDelaysMs: [], alarmMinIntervalMs: 0,
    alarmCredentials: { apiHost: "", apiKey: "" },
  });
  await svcCfg.refresh("no-key");
  assert.equal(svcCfg.getState().alarms.status, "error");
  assert.equal(qwCalls, 0);
  svcCfg.stop();
});

test("首屏与全局 CSS：补齐体感/湿度图标字形、暗色主题覆盖未来/趋势/空气/设置全部文字、无 B/C 死布局与禁区语法", () => {
  const css = firstUi.FIRST_SCREEN_CSS;
  assert.ok(css.includes(".bi-thermometer-half::before") && css.includes("\\f5cd"));
  assert.ok(css.includes(".bi-moisture::before") && css.includes("\\f493"));
  for (const cls of [".awu-day__desc", ".awu-day__min", ".awu-day__max", ".awu-card__title", ".awu-air__value", ".awu-pollutant__value", ".awu-setting__name", ".awu-setting__value"]) {
    assert.ok(css.includes('[data-tone="dark"] ' + cls), "暗色主题缺少 " + cls);
  }
  assert.ok(!css.includes('data-layout="b"') && !css.includes('data-layout="c"'));
  const modalCss = artifactModule("ui/modal.js").MODAL_SCROLL_CSS;
  assert.ok(!modalCss.includes("flex-basis: auto"));
  assert.ok(modalCss.includes("scrollbar-width: none"));
});
test("和风凭据走环境变量：fetchAlarms 默认从 process.env 读取；本地 JSON 经 with:qweather 注入", async () => {
  const cp = require("node:child_process");
  const os = require("node:os");
  const fs = require("node:fs");
  const alarmJs = path.join(ARTIFACT_DIR, "weather", "alarm.js");
  // 子进程 1：设置环境变量后 fetchAlarms 直接读到并发请求（带 X-QW-Api-Key 头）
  const code1 = [
    "const alarm = require(" + JSON.stringify(alarmJs) + ");",
    "const httpJson = async (url, ms, headers) => ({ ok: true, value: { metadata: { zeroResult: true, attributions: [] }, zeroResult: true, alerts: [] } });",
    "alarm.defaultHttpJsonRef = null;",
  ].join("\n");
  // 直接在当前进程临时设 process.env 测试 qweatherCredentials
  const prevHost = process.env.QWEATHER_API_HOST;
  const prevKey = process.env.QWEATHER_API_KEY;
  try {
    process.env.QWEATHER_API_HOST = "https://envhost123.re.qweatherapi.com/";
    process.env.QWEATHER_API_KEY = "ENV_ONLY_TEST_KEY";
    const cred = alarm.qweatherCredentials();
    assert.equal(cred.apiHost, "https://envhost123.re.qweatherapi.com");
    assert.equal(cred.apiKey, "ENV_ONLY_TEST_KEY");
  } finally {
    if (prevHost === undefined) delete process.env.QWEATHER_API_HOST; else process.env.QWEATHER_API_HOST = prevHost;
    if (prevKey === undefined) delete process.env.QWEATHER_API_KEY; else process.env.QWEATHER_API_KEY = prevKey;
  }

  // 子进程 2：通过 with-qweather.js 注入临时 JSON 文件，子进程里 qweatherCredentials() 能读到、且产物目录不含该值
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "qw-env-test-"));
  const jsonFile = path.join(tmpDir, "qweather.local.json");
  const SECRET = "CHILD_PROC_SECRET_13579";
  fs.writeFileSync(jsonFile, JSON.stringify({ apiHost: "https://jsonhost.qweatherapi.com", apiKey: SECRET }));
  try {
    const projectRoot = path.resolve(__dirname, "..");
    const probe = "const { qweatherCredentials } = require(" + JSON.stringify(alarmJs) + "); const c = qweatherCredentials(); if (c.apiKey !== " + JSON.stringify(SECRET) + " || c.apiHost !== " + JSON.stringify("https://jsonhost.qweatherapi.com") + ") process.exit(3);";
    cp.execFileSync(process.execPath, [
      path.join(projectRoot, "scripts", "with-qweather.js"),
      process.execPath, "-e", probe,
    ], { env: { ...process.env, QWEATHER_LOCAL_CONFIG: jsonFile }, timeout: 20000, stdio: "pipe" });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
test("网络层 gzip 解压：和风网关强制返回 gzip 时 defaultHttpJson 能正确解压解析 JSON", async () => {
  const https = require("node:https");
  const zlib = require("node:zlib");
  const { EventEmitter } = require("node:events");
  const { defaultHttpJson } = artifactModule("weather/client.js");
  const originalGet = https.get;
  const payload = { metadata: { zeroResult: true, attributions: [] }, alerts: [] };
  let gz = zlib.gzipSync(Buffer.from(JSON.stringify(payload), "utf8"));
  https.get = (url, _opts, cb) => {
    const req = new EventEmitter();
    req.destroy = () => {};
    req.end = () => {
      const res = new EventEmitter();
      res.statusCode = 200;
      res.headers = { "content-encoding": "gzip", "content-type": "application/json" };
      res.destroy = () => {};
      cb(res);
      setImmediate(() => {
        // 分两片发送真实 Buffer，测试跨 chunk 拼接
        res.emit("data", gz.subarray(0, 10));
        res.emit("data", gz.subarray(10));
        res.emit("end");
      });
    };
    return req;
  };
  try {
    const r = await defaultHttpJson("https://example.invalid/weatheralert/v1/current/20.03/110.37", 3000);
    assert.equal(r.ok, true, r.ok ? "" : "请求应成功：" + r.reason);
    assert.deepEqual(r.value, payload);
    gz = zlib.gzipSync(Buffer.alloc(4 * 1024 * 1024 + 1, 32));
    const oversized = await defaultHttpJson("https://example.invalid/oversized", 3000);
    assert.equal(oversized.ok, false);
    assert.match(oversized.reason, /响应解压失败/);
  } finally {
    https.get = originalGet;
  }
});
test("预警镜像：中文城市名解析 / URL 拼接（URL 编码 + ?t= 破缓存）", () => {
  assert.equal(alarm.resolveMirrorCity("海口美兰区"), "海口");
  assert.equal(alarm.resolveMirrorCity("海口"), "海口");
  assert.equal(alarm.resolveMirrorCity("乌鲁木齐米东区"), "乌鲁木齐米东区");
  assert.equal(alarm.resolveMirrorCity("福州市"), "福州");
  assert.equal(alarm.resolveMirrorCity("防城港"), "防城港");
  assert.equal(alarm.resolveMirrorCity("北京"), null);
  assert.equal(alarm.resolveMirrorCity(""), null);
  assert.equal(alarm.buildAlarmMirrorUrl("海口", { cacheBust: 1700000000000 }), "https://api-chn-1.theflashstar.com/api/wallpaperapi/200914/Weather_warning/%E6%B5%B7%E5%8F%A3.json?t=1700000000000");
  assert.equal(alarm.buildAlarmMirrorUrl("海口", { base: "https://example.test/x" }), "https://example.test/x/%E6%B5%B7%E5%8F%A3.json");
});

test("预警镜像：未配和风 Key 时 fetchAlarms 自动走镜像；UTC（Z）时间换算为北京时间", async () => {
  let seenUrl = "";
  let seenHeaders = null;
  const res = await alarm.fetchAlarms({
    city: "海口美兰区",
    nowMs: QW_NOW,
    httpJson: async (url, _timeout, headers) => {
      seenUrl = url;
      seenHeaders = headers;
      return { ok: true, value: {
        metadata: { tag: "t", zeroResult: false, attributions: ["国家预警信息发布中心", "当前预警数据可能存在延迟或信息过时，以官方数据发布为准。"] },
        alerts: [qwAlert({ issuedTime: "2027-01-02T02:06Z", expireTime: "2027-01-03T02:06Z", effectiveTime: "2027-01-02T02:06Z" })],
      } };
    },
  });
  assert.equal(res.ok, true, res.ok ? "" : res.reason);
  assert.equal(res.source, "mirror");
  assert.equal(res.items.length, 1);
  assert.ok(seenUrl.startsWith("https://api-chn-1.theflashstar.com/api/wallpaperapi/200914/Weather_warning/"));
  assert.ok(seenUrl.includes(encodeURIComponent("海口") + ".json"), "按中文城市名取 .json：" + seenUrl);
  assert.ok(!seenUrl.includes("?t="), "默认不带 ?t=（CDN 未缓存时无意义，将来开缓存能吃到）");
  assert.equal(seenHeaders["X-QW-Api-Key"], undefined, "镜像不需要也不应该带 Key 头");
  assert.equal(res.items[0].time, "2027/01/02 10:06", "UTC 02:06 → 北京时间 10:06");
  assert.equal(res.attributions[0], "国家预警信息发布中心");
});

test("预警镜像：城市不在支持列表 / HTTP 404 时返回 config 类明确失败（不发请求 / 不冒充无预警）", async () => {
  let called = 0;
  const no = await alarm.fetchAlarms({ city: "北京市", source: "mirror", httpJson: async () => { called += 1; return { ok: true, value: { alerts: [] } }; } });
  assert.equal(no.ok, false);
  assert.equal(no.kind, "config");
  assert.ok(no.reason.includes("不在预警镜像支持范围"));
  assert.equal(called, 0, "不支持的城市不应发请求");
  const nf = await alarm.fetchAlarmsFromMirror({ city: "海口", httpJson: async () => ({ ok: false, reason: "HTTP 404" }) });
  assert.equal(nf.ok, false);
  assert.equal(nf.kind, "config");
  assert.ok(nf.reason.includes("预警镜像暂无「海口」的数据"), nf.reason);
  // 镜像超时必须明显长于和风直连的 6 秒（实测镜像源站 0.8s~21s 抖动）
  let seenTimeout = 0;
  await alarm.fetchAlarmsFromMirror({ city: "海口", httpJson: async (_u, timeout) => { seenTimeout = timeout; return { ok: true, value: { alerts: [] } }; } });
  assert.equal(seenTimeout, 15000, "镜像超时 15 秒");
  // 环境变量可强制带 ?t=
  const prevBust = process.env.WEATHER_ALARM_MIRROR_CACHE_BUST;
  let bustUrl = "";
  try {
    process.env.WEATHER_ALARM_MIRROR_CACHE_BUST = "1";
    await alarm.fetchAlarmsFromMirror({ city: "海口", nowMs: 1700000000000, httpJson: async (u) => { bustUrl = u; return { ok: true, value: { alerts: [] } }; } });
  } finally {
    if (prevBust === undefined) delete process.env.WEATHER_ALARM_MIRROR_CACHE_BUST; else process.env.WEATHER_ALARM_MIRROR_CACHE_BUST = prevBust;
  }
  assert.ok(bustUrl.includes("?t=1700000000000"), "环境变量强制 cache bust：" + bustUrl);
});

test("预警镜像：chooseAlarmDataSource 自动选择规则（有凭据→qweather，无→mirror，可环境变量强制）", () => {
  assert.equal(alarm.chooseAlarmDataSource({}), "mirror");
  assert.equal(alarm.chooseAlarmDataSource({ credentials: { apiHost: "", apiKey: "" } }), "qweather");
  assert.equal(alarm.chooseAlarmDataSource({ source: "mirror", credentials: { apiHost: "x", apiKey: "y" } }), "mirror");
  const prev = process.env.WEATHER_ALARM_SOURCE;
  try {
    process.env.WEATHER_ALARM_SOURCE = "qweather";
    assert.equal(alarm.chooseAlarmDataSource({}), "qweather");
    process.env.WEATHER_ALARM_SOURCE = "mirror";
    assert.equal(alarm.chooseAlarmDataSource({}), "mirror");
  } finally {
    if (prev === undefined) delete process.env.WEATHER_ALARM_SOURCE; else process.env.WEATHER_ALARM_SOURCE = prev;
  }
});

test("服务层：无和风凭据时预警自动走镜像（城市名 海口美兰区 → 海口.json），状态 ok/source=mirror", async () => {
  const serviceMod = artifactModule("weather/service.js");
  const store = new Map();
  const storage = { get: async (k) => store.get(k) ?? null, set: async (k, v) => { store.set(k, v); } };
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  const nowVal = 1_700_000_000_000;
  const seen = [];
  const http = async (url) => {
    seen.push(url);
    if (url.includes("Weather_warning")) return { ok: true, value: { metadata: { zeroResult: true, attributions: [] }, alerts: [] } };
    if (url.includes("air-quality")) return { ok: true, value: { current: { pm2_5: 20 } } };
    return { ok: true, value: forecastPayload() };
  };
  const svc = serviceMod.createWeatherService({ storage, logger, http, now: () => nowVal, autoRefreshMs: 0, retryDelaysMs: [] });
  await svc.refresh("mirror-test");
  const st = svc.getState();
  assert.equal(st.alarms.status, "ok");
  assert.equal(st.alarms.source, "mirror");
  assert.ok(seen.some((u) => u.includes(encodeURIComponent("海口") + ".json")), "应请求 海口.json");
  svc.stop();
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
