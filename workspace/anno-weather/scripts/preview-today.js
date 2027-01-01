#!/usr/bin/env node
/**
 * 今日页离屏静态预览（开发/验收用，不参与插件运行）。
 * ---------------------------------------------------------------------------
 * 真机（含 createModal 的 DevKit 运行时）不可用时，用「插件真实注入结果」拼出静态页，
 * 供无头浏览器截图核对视觉与首屏收口：
 *   - 样式与 HTML 完全取自已编译的插件产物（workspace/plugins/anno-weather/ui/*.js），
 *     注入顺序与 src/ui/modal.ts 的 buildContent 一致；
 *   - 先用 ui/view.js 的 buildWeatherView 生成真实视图文本，再把文本写进 DOM；
 *   - 数据是固定示例（唯一用途是预览，不代表实时天气）。
 *
 * 用法：node scripts/preview-today.js [--out <目录>]
 *   → 生成 today-first.html / today-full.html（默认输出到 <仓库>/docs/preview-v3/）
 */

"use strict";

const fs = require("fs");
const path = require("path");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(PROJECT_ROOT, "..", "..");
const ARTIFACT_DIR = path.resolve(REPO_ROOT, "workspace", "plugins", "anno-weather");

/** 可选 --time HH:MM：覆盖示例快照的观测时刻（用来核对不同时刻的太阳位置 / 昼夜） */
function parseObservedTime() {
  const idx = process.argv.indexOf("--time");
  if (idx < 0 || !process.argv[idx + 1]) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(process.argv[idx + 1]);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

function parseOutDir() {
  const idx = process.argv.indexOf("--out");
  if (idx >= 0 && process.argv[idx + 1]) return path.resolve(process.argv[idx + 1]);
  return path.join(REPO_ROOT, "docs", "preview-v3");
}

function loadArtifact(rel) {
  const file = path.join(ARTIFACT_DIR, rel);
  if (!fs.existsSync(file)) {
    process.stderr.write(
      "[preview-today] 找不到编译产物 " + file + "，先执行 npm run build\n",
    );
    process.exit(1);
  }
  return require(file);
}

/** 固定示例快照（预览用；字段与 WeatherSnapshot 完全一致） */
function sampleSnapshot(timeOverride) {
  const startHour = timeOverride ? timeOverride.hour : 15;
  const pad = (n) => String(n).padStart(2, "0");
  const hourlyTimes = [0, 1, 2, 3, 4, 5].map((i) => `${pad((startHour + i) % 24)}:00`);
  const hourlyTemps = [21, 21, 20, 19, 19, 18];
  const hourlyCodes = [2, 2, 3, 3, 61, 61];
  const hourlyIcons = ["partly", "partly", "overcast", "overcast", "rain", "rain"];
  const hourlyProb = [20, 30, 45, 60, 70, 55];
  const hourlyMm = [0, 0, 0, 0.3, 1.2, 0.6];
  const dailyDates = [
    "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03",
    "2027-01-04", "2027-01-05", "2027-01-06",
  ];
  const dailyMax = [22, 23, 21, 24, 25, 24, 23];
  const dailyMin = [17, 18, 17, 18, 19, 19, 18];
  const dailyCode = [61, 3, 80, 2, 0, 1, 2];
  const dailyIcon = ["rain", "overcast", "rain", "partly", "clear", "partly", "partly"];
  const dailyProb = [70, 30, 85, 40, 10, 20, 30];
  const dailySum = [1.9, 0.2, 6.8, 0.6, 0, 0, 0.1];
  return {
    location: { city: "海口", latitude: 20.044, longitude: 110.1999, timezone: "Asia/Shanghai" },
    fetchedAt: "2026-12-31T04:20:00.000Z",
    observedAt:
      "2026-12-31T" +
      pad(timeOverride ? timeOverride.hour : 15) +
      ":" +
      pad(timeOverride ? timeOverride.minute : 30),
    temperature: 21,
    apparentTemperature: 22,
    humidity: 68,
    code: 2,
    text: "多云",
    icon: "partly",
    windKmh: 18,
    windDirectionDeg: 135,
    windGustKmh: 32,
    cloudCover: 58,
    uvIndex: 4.1,
    hourly: hourlyTimes.map((t, i) => ({
      time: "2026-12-31T" + t,
      hour: (startHour + i) % 24,
      temperature: hourlyTemps[i],
      code: hourlyCodes[i],
      icon: hourlyIcons[i],
      precipProbability: hourlyProb[i],
      precipMm: hourlyMm[i],
    })),
    daily: dailyDates.map((date, i) => ({
      date,
      code: dailyCode[i],
      icon: dailyIcon[i],
      max: dailyMax[i],
      min: dailyMin[i],
      precipSum: dailySum[i],
      precipProbabilityMax: dailyProb[i],
      sunrise: "2026-12-31T07:08",
      sunset: "2026-12-31T18:11",
      uvIndexMax: 6.4,
    })),
    air: { aqi: 44, category: "优", pm25: 21, pm10: 36, o3: 96, no2: 18, so2: 6, co: 0.5 },
    missing: [],
  };
}

function main() {
  const outDir = parseOutDir();
  const ui = loadArtifact("ui/generated.js");
  const pages = loadArtifact("ui/pages.js");
  const scene = loadArtifact("ui/scene.js");
  const facts = loadArtifact("ui/facts.js");
  const first = loadArtifact("ui/firstscreen.js");
  const viewMod = loadArtifact("ui/view.js");
  const settingsMod = loadArtifact("weather/settings.js");
  const icons = loadArtifact("ui/icons.js");

  const timeOverride = parseObservedTime();
  const state = {
    phase: "ready",
    snapshot: sampleSnapshot(timeOverride),
    source: "live",
    error: "",
    stale: false,
    revision: 1,
  };
  const view = viewMod.buildWeatherView(state, settingsMod.DEFAULT_SETTINGS);

  const css =
    ui.WEATHER_UI_CSS +
    pages.PAGES_CSS +
    scene.SCENE_CSS +
    facts.FACTS_CSS +
    first.FIRST_SCREEN_CSS;

  const extraSymbolsSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" ' +
    'style="position:absolute;width:0;height:0;overflow:hidden">' +
    icons.EXTRA_SYMBOLS_HTML +
    "</svg>";
  const html =
    first.withFirstScreen(
      facts.withTodayFacts(pages.expandOwnerHtml(ui.WEATHER_UI_HTML)),
    ) + extraSymbolsSvg;
  const alertHref = icons.alertSymbol(view.alertKind).href;

  // 与 modal.ts applyData 相同的选择器 / 写入方式（预览用内联脚本）
  const bindScript = (`
(function () {
  var view = ${JSON.stringify(view)};
  function q(sel) { return document.querySelector(sel); }
  function qa(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function setText(sel, text) { var el = q(sel); if (el) el.textContent = text; }
  var sceneEl = q(".awc-scene");
  if (sceneEl) {
    sceneEl.setAttribute("data-wx", view.scene.weather);
    sceneEl.setAttribute("data-night", view.scene.night ? "1" : "0");
    var sun = view.scene.sun;
    var sunEl = q(".awc-sun");
    if (sun) {
      sceneEl.setAttribute("data-sun", "1");
      if (sunEl) {
        sunEl.style.left = sun.xPct + "%";
        sunEl.style.top = sun.yPct + "%";
      }
    } else {
      sceneEl.setAttribute("data-sun", "0");
    }
  }
  var tempEl = q(".awc-hero__temp");
  if (tempEl) {
    if (view.headline.tempText === "—") tempEl.textContent = "—";
    else tempEl.innerHTML = view.headline.tempText + '<span class="deg" aria-hidden="true">°</span>';
  }
  setText(".awc-hero__pill", view.headline.pill);
  setText(".awc-hero__range", view.headline.rangeText);
  setText(".awc-main__big--prob", view.mainCard.precipProbText);
  setText(".awc-main__sum--precip", view.mainCard.precipSumText);
  setText(".awc-main__v--feels", view.mainCard.feelsText);
  setText(".awc-main__s--feels", view.mainCard.feelsSub);
  setText(".awc-main__v--wind", view.mainCard.windText);
  setText(".awc-main__s--wind", view.mainCard.windSub);
  setText(".awc-main__v--air", view.mainCard.airText);
  setText(".awc-main__s--air", view.mainCard.airSub);
  setText(".awc-main__v--humidity", view.mainCard.humidityText);
  setText(".awc-main__note--state", view.mainCard.note);
  setText(".alert__count", view.alertCountText);
  setText(".alert__text", view.alertText);
  var alertUse = q(".alert__rain use");
  if (alertUse) alertUse.setAttribute("href", ${JSON.stringify("__ALERT_HREF__")});
  qa(".hour__label").forEach(function (el, i) { if (view.hours[i]) el.textContent = view.hours[i].label; });
  qa(".hour__temp").forEach(function (el, i) { if (view.hours[i]) el.textContent = view.hours[i].tempText; });
  var details = [view.detailRain, view.detailTemp, view.detailWind, view.detailAir];
  qa(".detail-tile__sub").forEach(function (el, i) { if (details[i]) el.textContent = details[i]; });
  setText(".awu-fact__value--humidity", view.facts.humidityText);
  setText(".awu-fact__value--uv", view.facts.uvText);
  setText(".awu-fact__sub--uv", view.facts.uvSub);
  setText(".awu-fact__value--sun", view.facts.sunText);
  setText(".awu-fact__value--cloud", view.facts.cloudText);
  var source = qa(".footer__item--source span")[0];
  if (source) source.textContent = view.sourceText;
  var updated = qa(".footer__item--updated span")[1];
  if (updated) updated.textContent = view.updatedText;
  var metrics = {
    topbar: Math.round(q(".topbar").getBoundingClientRect().height),
    scene: Math.round(q(".awc-scene").getBoundingClientRect().height),
    main: Math.round(q(".awc-main").getBoundingClientRect().height),
    dock: Math.round(q(".awc-dock").getBoundingClientRect().height),
    weatherUi: Math.round(q(".weather-ui").getBoundingClientRect().height),
  };
  var pre = document.createElement("pre");
  pre.id = "__metrics";
  pre.style.display = "none";
  pre.textContent = JSON.stringify(metrics);
  document.body.appendChild(pre);
})();
`).replace('"__ALERT_HREF__"', JSON.stringify(alertHref));

  const page = (bodyClass) => `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>anno-weather 今日页预览 v3（真实注入标记 + 示例数据）</title>
<style>
html, body { margin: 0; padding: 0; }
body { background: #dfe7f5; }
.modal { width: 781px; padding: 16px; background: linear-gradient(180deg, #f5f9ff 0%, #eaf1fd 100%); overflow: hidden; }
.modal--first { height: 931px; }
.modal--full { height: auto; padding-bottom: 16px; }
${css}
</style></head>
<body>
<div class="modal ${bodyClass}">
${html}
</div>
<script>${bindScript}</script>
</body></html>`;

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "today-first.html"), page("modal--first"), "utf8");
  fs.writeFileSync(path.join(outDir, "today-full.html"), page("modal--full"), "utf8");
  process.stdout.write(
    "[preview-today] 已生成 " + path.relative(REPO_ROOT, path.join(outDir, "today-first.html")) +
      " 与 today-full.html（示例天气：" + view.scene.weather + " / 夜间=" + view.scene.night + "）\n",
  );
}

main();
