#!/usr/bin/env node
/**
 * 通用版方案 A 液态玻璃首屏 —— 离屏验收预览脚本（不参与插件运行，不入库截图）。
 * - DOM 与 CSS 全部取自真实编译产物 workspace/plugins/anno-weather/**；
 * - 页面切换与数据填充逻辑镜像 src/ui/modal.ts（.awc-today 内大字报随滚动移动、只切 todaySections、分页 render*Page）；
 * - 输出到 <仓库>/docs/preview-glass/（已 gitignore，不入库、不推送）。
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(PROJECT_ROOT, "..", "..");
const ARTIFACT_DIR = path.resolve(REPO_ROOT, "workspace", "plugins", "anno-weather");

function findEdge() {
  for (const p of ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"]) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("找不到 Edge 浏览器");
}
const loadArtifact = (rel) => require(path.join(ARTIFACT_DIR, rel));

function sampleSnapshot(opts) {
  const pad = (n) => String(n).padStart(2, "0");
  const hour = opts.hour !== undefined ? opts.hour : 15;
  const minute = opts.minute !== undefined ? opts.minute : 30;
  const startHour = hour;
  const hourlyTemps = opts.night ? [20, 20, 19, 19, 18, 18] : [21, 21, 20, 19, 19, 18];
  const hourlyCodes = opts.night ? [1, 1, 2, 2, 2, 1] : [2, 2, 3, 61, 61, 80];
  const hourlyIcons = opts.night ? ["partly", "partly", "partly", "overcast", "overcast", "partly"] : ["partly", "partly", "overcast", "rain", "rain", "rain"];
  const hourlyProb = opts.night ? [10, 10, 15, 20, 15, 10] : [20, 30, 45, 60, 70, 55];
  const hourlyMm = opts.night ? [0, 0, 0, 0.1, 0.2, 0] : [0, 0, 0, 0.3, 1.2, 0.6];
  return {
    location: { city: "海口", latitude: 20.0288, longitude: 110.3666, timezone: "Asia/Shanghai" },
    fetchedAt: "2026-12-31T12:20:00.000Z",
    observedAt: `2026-12-31T${pad(hour)}:${pad(minute)}`,
    temperature: opts.night ? 20 : 21,
    apparentTemperature: opts.night ? 20 : 22,
    humidity: opts.night ? 78 : 68,
    code: opts.night ? 1 : 2,
    text: opts.night ? "晴间多云" : "多云",
    icon: opts.night ? "partly" : "partly",
    windKmh: 18, windDirectionDeg: 135, windGustKmh: 32,
    cloudCover: opts.night ? 42 : 58, uvIndex: opts.night ? 0 : 4.1,
    hourly: hourlyProb.map((p, i) => ({ time: `2026-12-31T${pad((startHour + i) % 24)}:00`, hour: (startHour + i) % 24, temperature: hourlyTemps[i], code: hourlyCodes[i], icon: hourlyIcons[i], precipProbability: p, precipMm: hourlyMm[i] })),
    daily: ["2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06"].map((date, i) => ({
      date, code: [61, 3, 80, 2, 0, 1, 2][i], icon: ["rain", "overcast", "rain", "partly", "clear", "partly", "partly"][i],
      max: [22, 23, 21, 24, 25, 24, 23][i], min: [17, 18, 17, 18, 19, 19, 18][i], precipSum: [2.1, 0.2, 6.8, 0.6, 0, 0, 0.1][i],
      precipProbabilityMax: [70, 30, 85, 40, 10, 20, 30][i], sunrise: `${date}T07:08`, sunset: `${date}T18:11`, uvIndexMax: 6.4,
    })),
    air: { aqi: 44, category: "优", pm25: 21, pm10: 36, o3: 96, no2: 18, so2: 6, co: 800 },
    missing: [],
  };
}

function sampleQWeatherPayload(opts) {
  const alerts = [
    {
      id: "qw-prev-1", senderName: "海口市气象台", issuedTime: "2026-12-31T14:50+08:00", expireTime: "2027-01-01T02:50+08:00",
      headline: "海口市气象台发布暴雨橙色预警信号",
      description: "海口市气象台12月31日14时50分发布暴雨橙色预警信号：受强对流云团影响，未来6小时海口市美兰区、龙华区部分乡镇（街道）降雨量将达50毫米以上，请注意防范。",
      eventType: { name: "暴雨", code: "1003" }, color: { code: "orange", red: 240, green: 120, blue: 20, alpha: 1 },
      messageType: { code: "alert", supersedes: [] }, instruction: "1. 减少外出，避开积水路段。\n2. 关好门窗。",
    },
  ];
  if (opts.multiAlert) {
    alerts.push({
      id: "qw-prev-2", senderName: "海口市气象台", issuedTime: "2026-12-31T14:30+08:00", expireTime: "2027-01-01T02:30+08:00",
      headline: "海口市气象台发布大风蓝色预警信号",
      description: "海口市气象台发布大风蓝色预警信号：未来24小时海口沿海陆地平均风力可达6级以上，阵风7级。",
      eventType: { name: "大风", code: "1006" }, color: { code: "blue", red: 30, green: 50, blue: 205, alpha: 1 },
      messageType: { code: "alert", supersedes: [] }, instruction: "加固临时搭建物。",
    });
  }
  return {
    metadata: { tag: "preview", zeroResult: alerts.length === 0, attributions: ["https://developer.qweather.com/attribution.html", "当前预警数据可能存在延迟或信息过时，以官方数据发布为准。"] },
    alerts,
  };
}

function buildPageHtml(opts, m) {
  const nowMs = Date.parse("2026-12-31T15:00+08:00");
  const parsed = m.alarmMod.parseQWeatherAlerts(sampleQWeatherPayload(opts), nowMs);
  const hasAlertData = opts.withAlert !== false;
  const state = {
    phase: "ready", snapshot: sampleSnapshot(opts), source: "live", error: "", stale: false, revision: 1,
    alarms: hasAlertData
      ? { status: "ok", items: parsed.items, error: "", fetchedAt: nowMs, attributions: parsed.attributions }
      : { status: "ok", items: [], error: "", fetchedAt: nowMs, attributions: [] },
  };
  const view = m.viewMod.buildWeatherView(state, m.settingsMod.DEFAULT_SETTINGS);
  const PAGE_NAMES = m.pages.PAGE_NAMES;
  const css = m.ui.WEATHER_UI_CSS + m.pages.PAGES_CSS + m.scene.SCENE_CSS + m.facts.FACTS_CSS + m.first.FIRST_SCREEN_CSS + m.modal.MODAL_SCROLL_CSS;
  const html =
    m.first.withFirstScreen(m.facts.withTodayFacts(m.pages.expandOwnerHtml(m.ui.WEATHER_UI_HTML))) +
    `<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" style="position:absolute;width:0;height:0;overflow:hidden">${m.icons.EXTRA_SYMBOLS_HTML}</svg>`;

  const futureHtml = m.pages.renderFuturePage(view);
  const trendHtml = m.pages.renderTrendPage(view);
  const airHtml = m.pages.renderAirPage(view);
  const iconMap = {};
  for (const k of ["clear","partly","overcast","rain","heavy-rain","snow","thunder","fog","unknown"]) iconMap[k] = m.icons.hourSymbol(k);
  iconMap.alert = m.icons.alertSymbol(view.alertKind);

  const script = `
  (function () {
    var view = ${JSON.stringify(view)};
    var opts = ${JSON.stringify(opts)};
    var iconMap = ${JSON.stringify(iconMap)};
    var PAGE_NAMES = ${JSON.stringify(PAGE_NAMES)};
    function q(s){ return document.querySelector(s); }
    function qa(s){ return Array.prototype.slice.call(document.querySelectorAll(s)); }
    function setText(s, t){ var el = q(s); if (el) el.textContent = t; }
    var mainEl = q(".weather-ui");
    setText(".tab--air span", "空气");
    q(".awc-hero__temp").innerHTML = view.headline.tempText === "—" ? "—" : view.headline.tempText + '<span class="deg" aria-hidden="true">°</span>';
    setText(".awc-hero__pill", view.headline.pill);
    setText(".awc-hero__range", view.headline.rangeText);
    setText(".awc-hero__city", view.settings.locationText);
    setText(".awc-main__big--prob", view.mainCard.precipProbText);

    setText(".awc-main__window--precip", view.mainCard.precipWindowText);
    setText(".awc-main__v--feels", view.mainCard.feelsText);
    setText(".awc-main__s--feels", view.mainCard.feelsSub);
    setText(".awc-main__v--wind", view.mainCard.windText);
    setText(".awc-main__s--wind", view.mainCard.windSub);
    setText(".awc-main__v--air", view.mainCard.airText);
    setText(".awc-main__s--air", view.mainCard.airSub);
    setText(".awc-main__v--uv", view.mainCard.uvText);
    setText(".awc-main__s--uv", view.mainCard.uvSub);
    setText(".awc-main__note--state", view.mainCard.note);
    var peakRain = view.mainCard.peakProbability;
    var pcts = qa(".awc-pbar__pct"), fills = qa(".awc-pbar__fill"), ph = qa(".awc-pbar__h");
    for (var i = 0; i < 6; i++) {
      var h = view.hours[i];
      var prob = h && h.precipProbability !== null ? Math.round(h.precipProbability) : null;
      pcts[i].dataset.peak = peakRain !== null && h && h.precipProbability === peakRain ? "1" : "0";
      pcts[i].textContent = prob === null ? "—" : prob + "%";
      fills[i].style.height = prob === null ? "0%" : prob + "%";
      ph[i].textContent = h ? h.label : "—";
    }
    var badgeByLevel = { red: "红色预警", orange: "橙色预警", yellow: "黄色预警", blue: "蓝色预警" };
    var wb = q(".awc-warnbar");
    wb.setAttribute("data-show", view.heroAlert.show ? "1" : "0");
    wb.setAttribute("data-level", view.heroAlert.levelColor);
    q(".awc-warnbar__badge").textContent = badgeByLevel[view.heroAlert.levelColor] || "官方预警";
    setText(".awc-warnbar__title", view.heroAlert.title);
    setText(".awc-warnbar__meta", view.heroAlert.timeText);

    setText(".alert__count", view.alertCountText);
    setText(".alert__text", view.alertText);
    q(".alert__rain use").setAttribute("href", iconMap.alert.href);
    setText(".awc-alert-detail", view.alertDetailText);
    var alertSec = q(".alert");
    alertSec.setAttribute("data-expandable", view.alertDetailText ? "1" : "0");
    setText(".awc-alert-src", view.alertDetailText ? "" : "本地提示");
    alertSec.addEventListener("click", function () {
      if (alertSec.getAttribute("data-expandable") !== "1") return;
      alertSec.classList.toggle("alert--expanded");
    });

    qa(".hour__label").forEach(function(el, i){ if (view.hours[i]) el.textContent = view.hours[i].label; });
    qa(".hour__temp").forEach(function(el, i){ if (view.hours[i]) el.textContent = view.hours[i].tempText; });
    var details = [view.detailRain, view.detailTemp, view.detailWind, view.detailAir];
    qa(".detail-tile__sub").forEach(function(el, i){ el.textContent = details[i]; });
    setText(".awu-fact__value--humidity", view.facts.humidityText);
    setText(".awu-fact__value--uv", view.facts.uvText);
    setText(".awu-fact__sub--uv", view.facts.uvSub);
    setText(".awu-fact__value--sun", view.facts.sunText);
    setText(".awu-fact__value--cloud", view.facts.cloudText);
    var src = qa(".footer__item--source span")[0]; if (src) src.textContent = view.sourceText;
    var upd = qa(".footer__item--updated span")[1]; if (upd) upd.textContent = view.updatedText;

    q('[data-page="future"]').innerHTML = ${JSON.stringify(futureHtml)};
    q('[data-page="trend"]').innerHTML = ${JSON.stringify(trendHtml)};
    q('[data-page="air"]').innerHTML = ${JSON.stringify(airHtml)};
    setText(".awu-setting__location", view.settings.locationText);
    setText(".awu-setting__updated", view.settings.updatedText);
    setText(".awu-setting__state", view.settings.dataStateText);
    setText(".awu-setting__alarm", view.settings.alarmStateText);
    setText(".awu-setting__attribution", view.settings.attributionText);
    view.settings.refreshOptions.forEach(function(o){
      var b = q('[data-setting="refresh"][data-value="' + o.minutes + '"]');
      if (b) b.classList.toggle("awu-seg__btn--active", o.selected);
    });
    q('[data-setting="reminders"][data-value="on"]').classList.toggle("awu-seg__btn--active", view.settings.widgetReminders);
    q('[data-setting="reminders"][data-value="off"]').classList.toggle("awu-seg__btn--active", !view.settings.widgetReminders);

    // 镜像 modal.ts selectPage
    var todaySections = [q(".awc-today"), q(".alert"), q(".hourly"), q(".details"), q(".awu-facts")].filter(Boolean);
    var pageEls = [q('[data-page="future"]'), q('[data-page="trend"]'), q('[data-page="air"]'), q('[data-page="setting"]')];
    function selectPage(idx) {
      mainEl.setAttribute("data-tab", String(idx));
      mainEl.setAttribute("aria-label", "天气界面（" + PAGE_NAMES[idx] + "）");
      qa(".tab").forEach(function(t, i){ if (i === idx) { t.classList.add("tab--active"); t.setAttribute("aria-current", "page"); } else { t.classList.remove("tab--active"); t.removeAttribute("aria-current"); } });
      todaySections.forEach(function(s){ s.classList.toggle("awu-hidden", idx !== 0); });
      pageEls.forEach(function(p, i){ if (p) p.classList.toggle("awu-page--visible", i + 1 === idx); });
      document.querySelector(".win__title").textContent = "天气 · " + PAGE_NAMES[idx];
    }
    qa(".tab").forEach(function(t, i){ t.addEventListener("click", function(){ selectPage(i); }); });
    q(".hourly__link").addEventListener("click", function(){ selectPage(1); });

    var sceneEl = q(".awc-scene");
    sceneEl.setAttribute("data-wx", view.scene.weather);
    sceneEl.setAttribute("data-night", view.scene.night ? "1" : "0");
    var sun = view.scene.sun, sunEl = q(".awc-sun");
    if (sun) { sceneEl.setAttribute("data-sun", "1"); sunEl.style.left = sun.xPct + "%"; sunEl.style.top = sun.yPct + "%"; } else { sceneEl.setAttribute("data-sun", "0"); }
    var tone = (view.scene.night || view.scene.weather === "rain" || view.scene.weather === "heavy-rain" || view.scene.weather === "thunder") ? "dark" : "light";
    mainEl.setAttribute("data-tone", tone);
    mainEl.setAttribute("data-night", view.scene.night ? "1" : "0");

    selectPage(opts.tab || 0);
    if (opts.expandAlert) alertSec.classList.add("alert--expanded");
    if (opts.scroll) q(".awu-scroll").scrollTop = opts.scroll;

    var rootRect = mainEl.getBoundingClientRect();
    var scEl = q(".awu-scroll");
    function relBottom(sel){ var el = q(sel); return el && getComputedStyle(el).display !== "none" ? Math.round(el.getBoundingClientRect().bottom - rootRect.top) : -1; }
    function relTop(sel){ var el = q(sel); return el && getComputedStyle(el).display !== "none" ? Math.round(el.getBoundingClientRect().top - rootRect.top) : -1; }
    var metrics = {
      weatherW: Math.round(rootRect.width), weatherH: Math.round(rootRect.height),
      heroTempBottom: relBottom(".awc-hero__temp"), heroRangeBottom: relBottom(".awc-hero__range"),
      warnbarTop: relTop(".awc-warnbar"), mainTop: relTop(".hero.awc-main"), mainBottom: relBottom(".hero.awc-main"),
      quadsBottom: relBottom(".awc-quads"), dockBottom: relBottom(".awc-dock"), alertH: Math.round(q(".alert").getBoundingClientRect().height),
      scrollClientW: scEl.clientWidth, scrollScrollW: scEl.scrollWidth, scrollClientH: scEl.clientHeight, scrollScrollH: scEl.scrollHeight,
      horizontalOverflow: scEl.scrollWidth > scEl.clientWidth + 1,
    };
    var pre = document.createElement("pre"); pre.id = "__metrics"; pre.style.display = "none";
    pre.textContent = JSON.stringify(metrics); document.body.appendChild(pre);
  })();
  `;

  const hostInner = `<div class="win__bar"><span class="win__title">天气 · 今日</span><span class="win__close">×</span></div><div class="win__body" data-anno-modal-content><div id="anno-weather-ui-host">${html}</div></div>`;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>preview</title><style>
html,body{margin:0;padding:0;width:100%;height:100%;font-family:"Microsoft YaHei",system-ui,sans-serif;}
body{display:flex;align-items:center;justify-content:center;background:#dfe6f0;}
.win{width:781px;height:984px;max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);flex:0 0 auto;background:#eef3fb;border-radius:12px;overflow:hidden;box-shadow:0 24px 64px rgba(20,36,66,0.24);display:flex;flex-direction:column;}
.win__bar{height:53px;flex:0 0 53px;display:flex;align-items:center;justify-content:space-between;padding:0 20px;background:#f3f6fc;border-bottom:1px solid rgba(30,50,90,0.07);box-sizing:border-box;}
.win__title{font-size:14px;font-weight:600;color:#27364f;}
.win__close{font-size:20px;color:#5b6b86;line-height:1;}
.win{height:984px;max-height:none;} .win__body{flex:0 0 931px;height:931px;padding:16px;box-sizing:border-box;background:transparent;overflow:hidden;}
${css}
</style></head><body><div class="win">${hostInner}</div><script>${script}</script></body></html>`;
}

function main() {
  const outDir = path.join(REPO_ROOT, "docs", "preview-glass");
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const modules = {
    ui: loadArtifact("ui/generated.js"), pages: loadArtifact("ui/pages.js"), scene: loadArtifact("ui/scene.js"),
    facts: loadArtifact("ui/facts.js"), first: loadArtifact("ui/firstscreen.js"), viewMod: loadArtifact("ui/view.js"),
    settingsMod: loadArtifact("weather/settings.js"), icons: loadArtifact("ui/icons.js"), alarmMod: loadArtifact("weather/alarm.js"),
    modal: loadArtifact("ui/modal.js"),
  };
  const edge = findEdge();
  const jobs = [
    { name: "a-first", opts: {}, title: "方案 A 首屏（白天多云 · 橙色预警 · 补齐体感湿度图标）" },
    { name: "a-noalert", opts: { withAlert: false }, title: "方案 A 无官方预警净版（预警条隐藏 · 显示无官方预警）" },
    { name: "a-night", opts: { night: true, hour: 21, minute: 30 }, title: "方案 A 夜间暗色玻璃首屏" },
    { name: "a-scrolled", opts: { scroll: 330, expandAlert: true }, title: "方案 A 下滑后：大字报随滚离开（不再透出）· 预警正文正常展开" },
    { name: "a-scrolled-multi", opts: { multiAlert: true, scroll: 260, expandAlert: true }, title: "方案 A 下滑后：多条预警全部展开全文" },
    { name: "a-future", opts: { tab: 1 }, title: "方案 A 「未来」标签（白天亮玻璃）" },
    { name: "a-setting", opts: { tab: 4 }, title: "方案 A 「设置」标签（底部角落展示预警来源与归因）" },
    { name: "a-night-future", opts: { night: true, hour: 21, minute: 30, tab: 1 }, title: "方案 A 夜间「未来」页（暗色文字适配）" },
    { name: "a-night-trend", opts: { night: true, hour: 21, minute: 30, tab: 2 }, title: "方案 A 夜间「趋势」页（暗色文字适配）" },
    { name: "a-night-air", opts: { night: true, hour: 21, minute: 30, tab: 3 }, title: "方案 A 夜间「空气」页（暗色文字适配）" },
    { name: "a-night-setting", opts: { night: true, hour: 21, minute: 30, tab: 4 }, title: "方案 A 夜间「设置」页（暗色文字与来源区可读）" },
    { name: "a-narrow-768x800", opts: {}, vw: 768, vh: 800, title: "方案 A 窄窗口 768×800 缩放适配" },
  ];
  const metricsOut = [];
  for (const job of jobs) {
    const html = buildPageHtml(job.opts, modules);
    const htmlFile = path.join(outDir, `glass-${job.name}.html`);
    const pngFile = path.join(outDir, `glass-${job.name}.png`);
    fs.writeFileSync(htmlFile, html, "utf8");
    const baseArgs = ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1", `--window-size=${job.vw || 900},${job.vh || 1060}`, "--user-data-dir=" + path.join("C:/Users/Administrator/AppData/Local/Temp", "aw-preview-" + job.name), "--no-first-run"];
    execFileSync(edge, [...baseArgs, `--screenshot=${pngFile}`, "file:///" + htmlFile.replace(/\\/g, "/")], { stdio: "ignore", timeout: 60000 });
    const dom = execFileSync(edge, [...baseArgs, "--dump-dom", "file:///" + htmlFile.replace(/\\/g, "/")], { encoding: "utf8", timeout: 60000, maxBuffer: 32 * 1024 * 1024 });
    const m = /<pre id="__metrics"[^>]*>([\s\S]*?)<\/pre>/.exec(dom);
    const parsed = m ? JSON.parse(m[1]) : null;
    metricsOut.push({ name: job.name, title: job.title, metrics: parsed });
    process.stdout.write(`[preview-glass] ${job.name}: weather=${parsed.weatherW}x${parsed.weatherH} mainBottom=${parsed.mainBottom} quadsBottom=${parsed.quadsBottom} alertH=${parsed.alertH} overflowX=${parsed.horizontalOverflow}\n`);
  }
  fs.writeFileSync(path.join(outDir, "metrics.json"), JSON.stringify(metricsOut, null, 2), "utf8");
}
main();