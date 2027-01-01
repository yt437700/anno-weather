#!/usr/bin/env node
/**
 * 多尺寸显示效果探针（离屏，无头浏览器；开发/验收用，不参与插件运行）。
 * ---------------------------------------------------------------------------
 * 目的：宿主 Modal 的尺寸只在我们选的 781×984 下测过；这里补上「不同窗口尺寸」的
 * 实测量测——宿主的约束是 `max-width/height: calc(100vw/vh - 32px)`，内容区
 * 16px padding + 53px 标题栏 + overflow:auto，小窗口靠 build-ui-assets.js 里的
 * `@media` 宽度断点对 #anno-weather-ui-host 做 CSS zoom。
 *
 * 做法：
 *   1) 先跑 scripts/preview-today.js 生成 today-first.html（引用真实注入结果 + 示例数据）；
 *   2) 把它的 .modal 外壳换成「宿主 Modal 外壳的等价实现」：
 *        overlay → panel（781×984，max-width/height: calc(100vw/vh - 32px)）
 *              → header（53px）→ content[data-anno-modal-content]（16px padding，overflow:auto）
 *      内容包进 #anno-weather-ui-host，让 @media 宽度断点的 zoom 生效；
 *   3) 对每个视口跑无头浏览器：
 *        --dump-dom 取页面里 <pre id="__sizes"> 的量测 JSON，--screenshot 存截图；
 *   4) 输出 report.md / report.json 并在终端打印表格。
 *
 * 用法：
 *   node scripts/preview-sizes.js [--sizes 1920x1080,768x942,...] [--out <目录>]
 *   （浏览器可用环境变量 BROWSER_BIN 指定；默认自动找 Edge / Chrome）
 */

"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(PROJECT_ROOT, "..", "..");
const PREVIEW_DIR = path.join(REPO_ROOT, "docs", "preview-v3");
const TODAY_FIRST = path.join(PREVIEW_DIR, "today-first.html");
const DEFAULT_OUT = path.join(PREVIEW_DIR, "sizes");
const ARTIFACT_DIR = path.join(REPO_ROOT, "workspace", "plugins", "anno-weather");

/** 视口宽高（CSS px，无头窗口的逻辑视口） */
const DEFAULT_SIZES = [
  "1920x1080",
  "1440x900",
  "1366x768",
  "1280x800",
  "1024x768",
  "1024x600",
  "768x942",
  "768x1024",
  "640x900",
  "560x900",
  "520x800",
  "480x800",
  "400x800",
  "360x800",
  "320x800",
];

/** 无头窗口的最窄视口（本机实测约 492px，Edge 窗口有最小宽度）；更窄的视口用 iframe 模拟 */
const MIN_WINDOW_VIEWPORT_W = 500;

/** 面板设计尺寸（与 src/ui/modal.ts 的 MODAL_WIDTH / MODAL_HEIGHT 一致） */
const MODAL_WIDTH = 781;
const MODAL_HEIGHT = 984;

function parseArgs() {
  const args = process.argv.slice(2);
  let sizes = DEFAULT_SIZES;
  let out = DEFAULT_OUT;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--sizes" && args[i + 1]) {
      sizes = args[i + 1]
        .split(",")
        .map((s) => s.trim())
        .filter((s) => /^\d+x\d+$/.test(s));
    } else if (args[i] === "--out" && args[i + 1]) {
      out = path.resolve(args[i + 1]);
    }
  }
  return { sizes, out };
}

/** 查找可用的 Chromium 浏览器（默认 Edge；可用 BROWSER_BIN 覆盖） */
function findBrowser() {
  const candidates = [];
  if (process.env.BROWSER_BIN) candidates.push(process.env.BROWSER_BIN);
  if (process.platform === "win32") {
    candidates.push(
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    );
  } else if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    );
  } else {
    candidates.push(
      "/usr/bin/microsoft-edge",
      "/usr/bin/google-chrome",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
    );
  }
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

/** 宿主 Modal 外壳的等价 CSS（overlay → panel → header → content） */
function hostShellCss(designW, designH) {
  return `
html, body { margin: 0; padding: 0; height: 100%; }
body { overflow: hidden; background: rgba(18, 28, 48, 0.45); }
.anno-overlay {
  position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
  box-sizing: border-box;
}
.anno-panel {
  width: ${designW}px; height: ${designH}px;
  max-width: calc(100vw - 32px); max-height: calc(100vh - 32px);
  display: flex; flex-direction: column; overflow: hidden;
  border-radius: 16px; background: #ffffff;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.28);
}
.anno-header {
  flex: 0 0 53px; display: flex; align-items: center; justify-content: space-between;
  padding: 0 18px; box-sizing: border-box;
  border-bottom: 1px solid #e3e9f5; background: #ffffff;
  font: 600 16px/1 "Microsoft YaHei", "PingFang SC", sans-serif; color: #1c2b4d;
}
.anno-header .anno-close {
  width: 28px; height: 28px; border-radius: 50%; background: #eef2fa;
  display: flex; align-items: center; justify-content: center;
  color: #5b6b8c; font: 400 15px/1 sans-serif;
}
.anno-content {
  flex: 1 1 auto; min-height: 0; box-sizing: border-box; padding: 16px; overflow: auto;
  background: linear-gradient(180deg, #f5f9ff 0%, #eaf1fd 100%);
}
`;
}

/** 从 today-first.html 里抽出 <style> 与 .modal 外壳内部的 HTML（含绑定脚本） */
function extractPreviewParts() {
  const html = fs.readFileSync(TODAY_FIRST, "utf8");
  const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/);
  if (!styleMatch) throw new Error("today-first.html 里找不到 <style>");
  const openTag = '<div class="modal modal--first">';
  const start = html.indexOf(openTag);
  const end = html.indexOf("</body>");
  if (start < 0 || end < 0) throw new Error("today-first.html 外壳结构与预期不符");
  return {
    css: styleMatch[1],
    inner: html.slice(start + openTag.length, end),
  };
}

/** 在内容之后追加量测脚本：结果写进 <pre id="__sizes"> */
function probeScript() {
  return `
(function () {
  function measure() {
    var panel = document.getElementById("anno-panel");
    var content = document.getElementById("anno-content");
    var host = document.getElementById("anno-weather-ui-host");
    var dock = document.querySelector(".awc-dock");
    if (!panel || !content || !host) return;
    var pr = panel.getBoundingClientRect();
    var cr = content.getBoundingClientRect();
    var hr = host.getBoundingClientRect();
    var dr = dock ? dock.getBoundingClientRect() : null;
    var wEl = document.getElementById("anno-weather-widget");
    var wr = wEl ? wEl.getBoundingClientRect() : null;
    var m = {
      vw: window.innerWidth,
      vh: window.innerHeight,
      panelW: Math.round(pr.width),
      panelH: Math.round(pr.height),
      contentW: content.clientWidth,
      contentH: content.clientHeight,
      canvasW: Math.round(hr.width),
      canvasH: Math.round(hr.height),
      zoom: String(getComputedStyle(host).zoom),
      overflowX: content.scrollWidth > content.clientWidth + 1,
      overflowY: content.scrollHeight > content.clientHeight + 1,
      scrollH: content.scrollHeight,
      clientH: content.clientHeight,
      dockVisible: !!(dr && dr.bottom <= cr.bottom + 0.5),
      dockBottom: dr ? Math.round(dr.bottom) : null,
      contentBottom: Math.round(cr.bottom),
      panelBottomInside: pr.bottom <= window.innerHeight + 0.5,
      widgetW: wr ? Math.round(wr.width) : null,
      widgetH: wr ? Math.round(wr.height) : null,
      widgetTop: wr ? Math.round(wr.top) : null,
      widgetRightGap: wr ? Math.round(window.innerWidth - wr.right) : null,
      widgetClipped: wr
        ? wr.left < -0.5 || wr.right > window.innerWidth + 0.5 || wr.bottom > window.innerHeight + 0.5
        : null
    };
    var pre = document.createElement("pre");
    pre.id = "__sizes";
    pre.style.display = "none";
    pre.textContent = JSON.stringify(m);
    document.body.appendChild(pre);
    // 在 iframe 探针里（窗口窄不到目标视口时）：把量测结果发给父页面汇总
    if (window.parent && window.parent !== window) {
      try {
        window.parent.postMessage({ __sizeMetrics: true, metrics: m }, "*");
      } catch (e) {}
    }
  }
  measure();
})();
`;
}

/**
 * 浮窗（公告栏常驻）样张：CSS 与 HTML 都取自已编译产物，保证测的是真实规范值。
 * 字段用最小占位（只看尺寸与位置，不看文案）。
 */
function loadWidgetSample() {
  const widget = require(path.join(ARTIFACT_DIR, "ui", "widget.js"));
  const html = widget.widgetHtml(
    {
      revision: 0,
      widgetIcon: "partly",
      widgetTemp: "21°C",
      widgetDesc: "多云",
      widgetHints: [],
      widgetBadge: "",
    },
    { slideIndex: 0 },
  );
  return { css: widget.WIDGET_CSS, html };
}

function buildProbePage(size, outDir, widgetSample) {
  const { css, inner } = extractPreviewParts();
  const page = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>anno-weather 尺寸探针 ${size}</title>
<style>
${css}
${hostShellCss(MODAL_WIDTH, MODAL_HEIGHT)}
${widgetSample.css}
</style></head><body>
<div class="anno-overlay"><div class="anno-panel" id="anno-panel">
<div class="anno-header"><span>天气 · 今日</span><span class="anno-close">✕</span></div>
<div class="anno-content" id="anno-content" data-anno-modal-content>
<div id="anno-weather-ui-host">
${inner}
</div>
</div>
</div></div>
<div id="anno-weather-widget" role="button">${widgetSample.html}</div>
<script>${probeScript()}</script>
</body></html>`;
  const file = path.join(outDir, "size-probe.html");
  fs.writeFileSync(file, page, "utf8");
  return file;
}

/** 从 --dump-dom 输出里取 <pre id="__sizes"> 的量测 JSON */
function extractMetrics(outText) {
  const m = /<pre id="__sizes"[^>]*>([\s\S]*?)<\/pre>/.exec(outText);
  if (!m) return null;
  try {
    return JSON.parse(m[1].replace(/&quot;/g, '"'));
  } catch (e) {
    return null;
  }
}


/**
 * 小视口（< MIN_WINDOW_VIEWPORT_W）用 iframe 模拟：iframe 自身就是独立 viewport，
 * 宽度断点的 @media 按 iframe 宽度生效。一个父页面并排若干 iframe，汇总各自
 * postMessage 回来的量测结果（无截图，无头窗口本身压不到这么窄）。
 */
function probeTinyIframes(browser, tinySizes, probeFile, outDir, baseFlags) {
  const probeName = path.basename(probeFile);
  const frames = tinySizes
    .map(
      (s) =>
        `<iframe src="${probeName}" style="width:${s.w}px;height:${s.h}px" data-size="${s.size}"></iframe>`,
    )
    .join("");
  const page = `<!doctype html>
<html><head><meta charset="utf-8"><title>tiny sizes</title>
<style>html,body{margin:0;padding:0;background:#111}iframe{border:0;display:inline-block;vertical-align:top;margin:0 2px 2px 0}</style>
</head><body>${frames}
<pre id="__sizes" style="display:none"></pre>
<script>
(function () {
  var need = ${tinySizes.length};
  var got = {};
  window.addEventListener("message", function (ev) {
    var d = ev.data;
    if (!d || d.__sizeMetrics !== true || !d.metrics) return;
    got[d.metrics.vw + "x" + d.metrics.vh] = d.metrics;
    if (Object.keys(got).length >= need) {
      document.getElementById("__sizes").textContent = JSON.stringify(
        Object.keys(got).map(function (k) { return got[k]; })
      );
    }
  });
})();
</script></body></html>`;
  const file = path.join(outDir, "size-tiny.html");
  fs.writeFileSync(file, page, "utf8");
  const dom = spawnSync(
    browser,
    [...baseFlags, "--window-size=1500,1200", "--dump-dom", toFileUrl(file)],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 60000 },
  );
  const m = /<pre id="__sizes"[^>]*>([\s\S]*?)<\/pre>/.exec(String(dom.stdout || ""));
  if (!m || !m[1].trim()) return [];
  try {
    return JSON.parse(m[1]);
  } catch (e) {
    return [];
  }
}

function toFileUrl(p) {
  return "file:///" + p.replace(/\\/g, "/").replace(/ /g, "%20");
}

function main() {
  const { sizes, out } = parseArgs();
  const browser = findBrowser();
  if (!browser) {
    process.stderr.write("[preview-sizes] 找不到 Edge / Chrome，可用 BROWSER_BIN 指定路径\n");
    process.exit(1);
  }

  // 1) 刷新 today-first.html（引用当前编译产物）
  execFileSync(process.execPath, [path.join(PROJECT_ROOT, "scripts", "preview-today.js")], {
    stdio: "ignore",
  });

  fs.mkdirSync(out, { recursive: true });
  // 清理上一次运行留下的截图（尺寸表变化时避免残留过期文件）
  for (const f of fs.readdirSync(out)) {
    if (/^shot-.*\.png$/.test(f)) fs.unlinkSync(path.join(out, f));
  }
  const probeFile = buildProbePage("common", out, loadWidgetSample());
  const url = toFileUrl(probeFile);

  const baseFlags = [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    "--virtual-time-budget=4000",
  ];

  const rows = [];
  const directSizes = [];
  const tinySizes = [];
  for (const size of sizes) {
    const [w, h] = size.split("x").map(Number);
    if (w < MIN_WINDOW_VIEWPORT_W) tinySizes.push({ size, w, h });
    else directSizes.push({ size, w, h });
  }

  for (const { size, w, h } of directSizes) {

    // 无头窗口的 --window-size 含窗口装饰（本机实测视口比标称少 24×92）：
    // 迭代修正窗口尺寸，直到页面 innerWidth/innerHeight 真正等于目标视口。
    let dw = 0;
    let dh = 0;
    let metrics = null;
    let flags = null;
    let error = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const winW = w + dw;
      const winH = h + dh;
      const f = [...baseFlags, `--window-size=${winW},${winH}`];
      const dom = spawnSync(browser, [...f, "--dump-dom", url], {
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        timeout: 60000,
      });
      const m = extractMetrics(String(dom.stdout || ""));
      if (!m) {
        error = "未取到量测（--dump-dom 里没有 #__sizes）";
        break;
      }
      metrics = m;
      flags = f;
      if (m.vw === w && m.vh === h) break;
      dw += w - m.vw;
      dh += h - m.vh;
      if (attempt === 4) {
        error = `视口无法对齐（目标 ${w}x${h}，实际 ${m.vw}x${m.vh}）`;
      }
    }
    if (error || !metrics || !flags) {
      rows.push({ size, error: error || "量测失败" });
      continue;
    }

    // 截图（沿用已对齐的窗口尺寸）
    const shot = path.join(out, `shot-${size}.png`);
    spawnSync(browser, [...flags, `--screenshot=${shot}`, url], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      timeout: 60000,
    });

    rows.push({ size, ...metrics, screenshot: path.basename(shot) });
  }

  // 小视口（< MIN_WINDOW_VIEWPORT_W）：iframe 模拟量测
  if (tinySizes.length > 0) {
    const tinyRows = probeTinyIframes(browser, tinySizes, probeFile, out, baseFlags);
    for (const t of tinySizes) {
      const found = tinyRows.find((r) => r.vw === t.w && r.vh === t.h);
      if (found) rows.push({ size: t.size, ...found, viaIframe: true });
      else rows.push({ size: t.size, error: "iframe 探针未返回该尺寸量测" });
    }
  }

  // 终端表格
  const header = [
    "视口".padEnd(10),
    "面板".padEnd(10),
    "内容区".padEnd(10),
    "画布".padEnd(11),
    "zoom".padEnd(5),
    "横向溢出".padEnd(8),
    "纵向滚动".padEnd(8),
    "底条可见".padEnd(8),
    "浮窗".padEnd(11),
  ].join(" ");
  process.stdout.write(header + "\n" + "-".repeat(82) + "\n");
  for (const r of rows) {
    if (r.error) {
      process.stdout.write(`${r.size.padEnd(10)} ${r.error}\n`);
      continue;
    }
    process.stdout.write(
      [
        `${r.vw}x${r.vh}`.padEnd(10),
        `${r.panelW}x${r.panelH}`.padEnd(10),
        `${r.contentW}x${r.contentH}`.padEnd(10),
        `${r.canvasW}x${r.canvasH}`.padEnd(11),
        String(r.zoom).padEnd(5),
        (r.overflowX ? "是" : "否").padEnd(8),
        (r.overflowY ? "是" : "否").padEnd(8),
        (r.dockVisible ? "是" : "否").padEnd(8),
        `${r.widgetW}x${r.widgetH} 右${r.widgetRightGap}${r.widgetClipped ? " 裁" : ""}`.padEnd(11),
      ].join(" ") + "\n",
    );
  }

  // 写报告
  fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(rows, null, 2) + "\n", "utf8");

  const lines = [];
  lines.push("# 今日页 · 多尺寸显示效果实测（离屏探针）", "");
  const d = new Date();
  const pad2 = (n) => String(n).padStart(2, "0");
  lines.push(
    `- 采样时间：${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(
      d.getMinutes(),
    )}:${pad2(d.getSeconds())}（本机本地时间）`,
  );
  lines.push(`- 浏览器：\`${path.basename(browser)}\`（无头）`);
  lines.push(`- 宿主外壳等价：panel ${MODAL_WIDTH}×${MODAL_HEIGHT}，max-width/height: calc(100vw/vh - 32px)；header 53px；content 16px padding + overflow:auto`);
  lines.push("- 内容：今日页 v2（示例数据 2026-12-31 15:30，下午，太阳入画）");
  lines.push("- 量测：`report.md` / `report.json` 同目录，截图 `shot-<视口>.png`（480 及更窄无截图）");
  lines.push("- 小视口（< 500px）无头窗口压不到，改用 iframe 自身作为独立 viewport 量测（无截图，`viaIframe`）", "");
  lines.push("| 视口(逻辑) | 面板(夹紧后) | 内容区 | 画布(视觉) | zoom | 横向溢出 | 纵向滚动 | 首屏底条可见 | 浮窗(宽×高 · 距右) |");
  lines.push("|---|---|---|---|---|---|---|---|---|");
  for (const r of rows) {
    if (r.error) {
      lines.push(`| ${r.size} | — | — | — | — | — | — | ${r.error} |`);
      continue;
    }
    lines.push(
      `| ${r.vw}×${r.vh} | ${r.panelW}×${r.panelH} | ${r.contentW}×${r.contentH} | ${r.canvasW}×${r.canvasH} | ${r.zoom} | ${
        r.overflowX ? "**是**" : "否"
      } | ${r.overflowY ? "是" : "否"} | ${r.dockVisible ? "是" : "**否**"} | ${
        r.widgetW === null || r.widgetW === undefined
          ? "—"
          : `${r.widgetW}×${r.widgetH} · 右 ${r.widgetRightGap}${r.widgetClipped ? " **裁**" : ""}`
      } |`,
    );
  }
  lines.push("");
  fs.writeFileSync(path.join(out, "report.md"), lines.join("\n"), "utf8");
  process.stdout.write(`\n[preview-sizes] 报告：${path.relative(REPO_ROOT, path.join(out, "report.md"))}（${rows.length} 个尺寸）\n`);
}

main();
