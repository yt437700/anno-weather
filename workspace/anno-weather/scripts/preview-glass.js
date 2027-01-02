#!/usr/bin/env node
/**
 * 通用版方案 A 液态玻璃首屏 —— 离屏验收预览脚本（不参与插件运行，不入库截图）。
 * - DOM 与 CSS 全部取自真实编译产物 workspace/plugins/anno-weather/**；
 * - 使用编译后的 Modal 与本地模拟宿主，示例不访问网络。
 * - 输出到 <仓库>/docs/preview-glass/（已 gitignore，不入库、不推送）。
 */
"use strict";
const fs = require("fs");
const path = require("path");
const os = require("node:os");
const { pathToFileURL } = require("node:url");
const { execFileSync } = require("child_process");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(PROJECT_ROOT, "..", "..");
const ARTIFACT_DIR = path.resolve(REPO_ROOT, "workspace", "plugins", "anno-weather");

function findEdge() {
  for (const p of [process.env.BROWSER_BIN, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"]) {
    if (p && fs.existsSync(p)) return p;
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
    location: { city: "海口美兰区", latitude: 20.0288, longitude: 110.3666, timezone: "Asia/Shanghai" },
    fetchedAt: new Date(Date.UTC(2026, 11, 31, hour - 8, minute)).toISOString(),
    observedAt: `2026-12-31T${pad(hour)}:${pad(minute)}`,
    temperature: opts.night ? 20 : 21,
    apparentTemperature: opts.night ? 20 : 22,
    humidity: opts.night ? 78 : 68,
    code: opts.night ? 1 : 2,
    text: opts.night ? "晴间多云" : "多云",
    icon: opts.night ? "partly" : "partly",
    windKmh: 18, windDirectionDeg: 135, windGustKmh: 32,
    cloudCover: opts.night ? 42 : 58, uvIndex: opts.night ? 0 : 4.1,
    hourly: hourlyProb.map((p, i) => ({ time: new Date(Date.UTC(2026, 11, 31, startHour + i)).toISOString().slice(0, 16), hour: (startHour + i) % 24, temperature: hourlyTemps[i], code: hourlyCodes[i], icon: hourlyIcons[i], precipProbability: p, precipMm: hourlyMm[i] })),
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

// 只打包已编译的界面模块。示例数据在 Node 中生成，浏览器没有网络层或凭据。
function previewModules() {
  const names = ["generated", "icons", "facts", "scene", "firstscreen", "pages", "modal"];
  return names.map(name => {
    const js = fs.readFileSync(path.join(ARTIFACT_DIR, "ui", name + ".js"), "utf8");
    return `(function(exports,require){\n${js}\n})(mods.${name} = {}, requireUi);`;
  }).join("\n").replace(/<\/script/gi, "<\\/script");
}

// 仅在离线示例内模拟 SDK，页面绑定、切页和预警展开均走正式 Modal。
async function mountPreview(mods, view, opts) {
  const q = selector => document.querySelector(selector);
  const container = q(".win__body");
  const listen = Element.prototype.addEventListener;
  Object.assign(Element.prototype, {
    setTextContent(value) { this.textContent = value; },
    setInnerHTML(value) { this.innerHTML = value; },
    setStyle(name, value) { this.style[name] = value; },
    addClass(name) { this.classList.add(name); },
    removeClass(name) { this.classList.remove(name); },
    hasClass(name) { return this.classList.contains(name); },
    addEventListener(type, fn) {
      listen.call(this, type, fn);
      return () => this.removeEventListener(type, fn);
    },
  });
  container.clear = () => container.replaceChildren();
  container.createElement = tag => document.createElement(tag);
  const anno = {
    logger: console,
    mainwindow: { webview: { readyState: { sessionId: "preview", mountAllowed: true } } },
    createModal: () => ({ container, show() {}, setTitle(title) { q(".win__title").textContent = title; } }),
  };
  const modal = mods.modal.createWeatherModal({ anno });
  if (!await modal.open(view)) throw new Error("预览弹窗打开失败");
  const nextTask = () => new Promise(resolve => setTimeout(resolve, 0));
  if (opts.tab) {
    document.querySelectorAll(".tab")[opts.tab].click();
    await nextTask();
  }
  if (opts.about) {
    q(".awu-about__open").click();
    await nextTask();
  }
  if (opts.expandAlert) {
    q(".awc-alert-toggle").click();
    await nextTask();
  }
  if (opts.scroll) q(".awu-scroll").scrollTop = opts.scroll;
  await document.fonts.ready;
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
  const script = `
  (async function () {
    var view = ${JSON.stringify(view).replace(/</g, "\\u003c")};
    const mods = {view: {escapeHtml: ${m.viewMod.escapeHtml.toString()}}};
    const requireUi = name => mods[name.slice(2)];
    ${m.browserModules}
    await (${mountPreview.toString()})(mods, view, ${JSON.stringify(opts)});
    const q = selector => document.querySelector(selector);
    const mainEl = q(".weather-ui");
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
    console.info("AW_METRICS=" + encodeURIComponent(JSON.stringify(metrics)) + ";");
    var pre = document.createElement("pre"); pre.id = "__metrics"; pre.style.display = "none";
    pre.textContent = JSON.stringify(metrics); document.body.appendChild(pre);
  })();
  `;

  const hostInner = `<div class="win__bar"><span class="win__title">天气 · 今日</span><span class="win__close">×</span></div><div class="win__body" data-anno-modal-content></div>`;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>preview</title><style>
html,body{margin:0;padding:0;width:100%;height:100%;font-family:"Microsoft YaHei",system-ui,sans-serif;}
body{display:flex;align-items:center;justify-content:center;background:#dfe6f0;}
.win{width:781px;height:984px;max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);flex:0 0 auto;background:#eef3fb;border-radius:12px;overflow:hidden;box-shadow:0 24px 64px rgba(20,36,66,0.24);display:flex;flex-direction:column;}
.win__bar{height:53px;flex:0 0 53px;display:flex;align-items:center;justify-content:space-between;padding:0 20px;background:#f3f6fc;border-bottom:1px solid rgba(30,50,90,0.07);box-sizing:border-box;}
.win__title{font-size:14px;font-weight:600;color:#27364f;}
.win__close{font-size:20px;color:#5b6b86;line-height:1;}
.win__body{flex:1 1 auto;min-height:0;padding:16px;box-sizing:border-box;background:transparent;overflow:hidden;}
</style></head><body><div class="win">${hostInner}</div><script>${script}</script></body></html>`;
}

// Windows 上 Edge 可能把无头任务交给子进程后提前退出。用同一次渲染的日志和 PNG 完成标记验收。
async function capture(browser, job, htmlFile, pngFile) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "anno-preview-"));
  const log = path.join(profile, "render.log");
  const shot = path.join(profile, "capture.png");
  try {
    const args = [
      "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
      `--window-size=${job.vw || 900},${job.vh || 1060}`, "--user-data-dir=" + profile,
      "--no-first-run", "--disable-background-mode", "--virtual-time-budget=1200", "--enable-logging", "--log-file=" + log,
      "--screenshot=" + shot, pathToFileURL(htmlFile).href,
    ];
    execFileSync(browser, args, { stdio: "ignore", timeout: 60000, windowsHide: true });
    for (let i = 0; i < 150; i++) {
      const entry = fs.existsSync(log) && /AW_METRICS=([^;]+);/.exec(fs.readFileSync(log, "utf8"));
      if (entry && fs.existsSync(shot)) {
        const image = fs.readFileSync(shot);
        if (image.toString("ascii", image.length - 8, image.length - 4) === "IEND") {
          const metrics = JSON.parse(decodeURIComponent(entry[1]));
          if (metrics.horizontalOverflow || !metrics.weatherW || !metrics.weatherH) throw new Error(job.name + " 布局异常");
          fs.writeFileSync(pngFile, image);
          return metrics;
        }
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error(job.name + " 未收到完整截图或布局数据");
  } finally {
    // Edge 关闭时还会写入偏好文件，等待文件句柄释放后再清理本次临时目录。
    await new Promise(resolve => setTimeout(resolve, 700));
    await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
  }
}

async function main() {
  const outDir = path.join(REPO_ROOT, "docs", "preview-glass");
  fs.mkdirSync(outDir, { recursive: true });
  const modules = {
    browserModules: previewModules(), viewMod: loadArtifact("ui/view.js"),
    settingsMod: loadArtifact("weather/settings.js"), alarmMod: loadArtifact("weather/alarm.js"),
  };
  const edge = findEdge();
  const jobs = [
    { name: "a-first", opts: {}, title: "方案 A 首屏（白天多云 · 橙色预警 · 体感与紫外线）" },
    { name: "a-noalert", opts: { withAlert: false }, title: "方案 A 无官方预警净版（预警条隐藏 · 显示无官方预警）" },
    { name: "a-night", opts: { night: true, hour: 21, minute: 30 }, title: "方案 A 夜间暗色玻璃首屏" },
    { name: "a-scrolled", opts: { scroll: 330, expandAlert: true }, title: "方案 A 下滑后：大字报随滚离开（不再透出）· 预警正文正常展开" },
    { name: "a-scrolled-multi", opts: { multiAlert: true, scroll: 260, expandAlert: true }, title: "方案 A 下滑后：多条预警全部展开全文" },
    { name: "a-future", opts: { tab: 1 }, title: "方案 A 「未来」标签（白天亮玻璃）" },
    { name: "a-trend", opts: { tab: 2 }, title: "趋势" },
    { name: "a-air", opts: { tab: 3 }, title: "空气" },
    { name: "a-setting", opts: { tab: 4 }, title: "方案 A 「设置」标签（底部角落展示预警来源与归因）" },
    { name: "a-about", opts: { tab: 4, about: true }, title: "关于" },
    { name: "a-night-about", opts: { tab: 4, about: true, night: true, hour: 21 }, title: "夜间关于" },
    { name: "a-night-future", opts: { night: true, hour: 21, minute: 30, tab: 1 }, title: "方案 A 夜间「未来」页（暗色文字适配）" },
    { name: "a-night-trend", opts: { night: true, hour: 21, minute: 30, tab: 2 }, title: "方案 A 夜间「趋势」页（暗色文字适配）" },
    { name: "a-night-air", opts: { night: true, hour: 21, minute: 30, tab: 3 }, title: "方案 A 夜间「空气」页（暗色文字适配）" },
    { name: "a-night-setting", opts: { night: true, hour: 21, minute: 30, tab: 4 }, title: "方案 A 夜间「设置」页（暗色文字与来源区可读）" },
    { name: "a-narrow-768x800", opts: {}, vw: 768, vh: 800, title: "方案 A 窄窗口 768×800 缩放适配" },
  ];
  const metricsOut = [];
  for (const job of jobs) {
    const htmlFile = path.join(outDir, `glass-${job.name}.html`);
    const pngFile = path.join(outDir, `glass-${job.name}.png`);
    fs.writeFileSync(htmlFile, buildPageHtml(job.opts, modules), "utf8");
    const metrics = await capture(edge, job, htmlFile, pngFile);
    metricsOut.push({ name: job.name, title: job.title, metrics });
    console.log(`[preview-glass] ${job.name}: ${metrics.weatherW}x${metrics.weatherH} overflowX=${metrics.horizontalOverflow}`);
  }
  fs.writeFileSync(path.join(outDir, "metrics.json"), JSON.stringify(metricsOut, null, 2), "utf8");
}
if (require.main === module) main();
module.exports = { buildPageHtml, previewModules };
