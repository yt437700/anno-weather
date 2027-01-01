#!/usr/bin/env node
/**
 * 把项目负责人提供的天气 UI（ui/index.html + ui/styles.css + ui/assets/*）
 * 转成插件可打包的 TypeScript 模块 src/ui/generated.ts。
 *
 * 为什么需要这一步：
 *   - 插件产物只有 main.js，运行期拿不到 ui/ 目录下的文件，字体与样式必须内联；
 *   - 负责人提供的 HTML 是一个独立页面，直接写进 Modal 内容容器会带来两个问题：
 *       1) styles.css 里有 `*` / `body` / `:root` 等全局选择器，注入公告页会污染宿主；
 *       2) HTML 里的 <link rel=stylesheet> 与 @font-face 的 url(assets/...) 解析不了。
 *     因此这里只做**机械转写**，不改变视觉设计：
 *       - 每个选择器加 `.anno-weather-ui ` 作用域前缀（:root / body / html 映射到作用域根）；
 *       - @font-face 的字体文件改成 base64 data URL，字体族名加 "AnnoWeather " 前缀避免与宿主冲突；
 *       - HTML 只抽取 `<svg class="svg-defs">`（天气图形符号）与 `<main class="weather-ui">`，
 *         外面包一层 `<div class="anno-weather-ui">`。
 *   - 抽取后的 HTML/CSS 原样保留负责人的类名、结构与样式，运行期数据绑定只改文字与图形引用。
 *
 * 产物 src/ui/generated.ts 是**构建期生成的 TypeScript 中间模块**（不是编译产物、不是 JS）：
 *   - 不要手改；`.gitignore` 已忽略，不进版本库；
 *   - `npm run build`（scripts/build-plugin.js）每次都会先重新生成它，再交给 tsc 编译；
 *   - 改负责人 ui/ 后重新 `npm run build` 即可。
 */

"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const UI_DIR = path.join(ROOT, "ui");
const OUT_FILE = path.join(ROOT, "src", "ui", "generated.ts");

const SCOPED_ROOT = ".anno-weather-ui";

function read(file) {
  return fs.readFileSync(file, "utf8");
}

/** 从 index.html 里抽出 SVG 符号定义与天气主界面块（不含 head/body/script） */
function extractHtmlParts(html) {
  const defsStart = html.indexOf('<svg class="svg-defs"');
  if (defsStart < 0) throw new Error("ui/index.html 缺少 <svg class=\"svg-defs\"> 符号定义块");
  const defsEnd = html.indexOf("</svg>", defsStart);
  if (defsEnd < 0) throw new Error("ui/index.html 的 svg-defs 未闭合");
  const defs = html.slice(defsStart, defsEnd + "</svg>".length);

  const mainStart = html.indexOf('<main class="weather-ui"');
  if (mainStart < 0) throw new Error("ui/index.html 缺少 <main class=\"weather-ui\">");
  const mainEnd = html.indexOf("</main>", mainStart);
  if (mainEnd < 0) throw new Error("ui/index.html 的 main 未闭合");
  const main = html.slice(mainStart, mainEnd + "</main>".length);

  return { defs, main };
}

// ---------------------------------------------------------------------------
// CSS 作用域化（只做选择器前缀，不改声明）
// ---------------------------------------------------------------------------

function scopeSelectorList(list) {
  return list
    .split(",")
    .map((raw) => raw.trim())
    .filter((sel) => sel.length > 0)
    .map((sel) => {
      if (sel === ":root" || sel === "html" || sel === "body") return SCOPED_ROOT;
      if (sel === "*") return SCOPED_ROOT + " *";
      if (sel.startsWith(SCOPED_ROOT)) return sel;
      return SCOPED_ROOT + " " + sel;
    })
    .join(", ");
}

/**
 * 极简 CSS 扫描器：只处理本项目 CSS 用到的形态（注释、普通规则、@font-face、@media/@supports）。
 * 遇到无法识别的嵌套形态会直接抛错，避免悄悄生成错误样式。
 */
function scopeCss(css) {
  let out = "";
  let i = 0;
  const n = css.length;

  function skipString(from, quote) {
    let j = from + 1;
    while (j < n) {
      if (css[j] === "\\") {
        j += 2;
        continue;
      }
      if (css[j] === quote) return j + 1;
      j += 1;
    }
    return n;
  }

  while (i < n) {
    // 复制空白/注释
    if (/\s/.test(css[i])) {
      out += css[i];
      i += 1;
      continue;
    }
    if (css[i] === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      if (end < 0) throw new Error("CSS 注释未闭合");
      out += css.slice(i, end + 2);
      i = end + 2;
      continue;
    }
    // 读一个预导（选择器或 @规则名）直到 '{'
    let start = i;
    let brace = -1;
    while (i < n) {
      const ch = css[i];
      if (ch === "'" || ch === '"') {
        i = skipString(i, ch);
        continue;
      }
      if (ch === "{") {
        brace = i;
        break;
      }
      if (ch === "}") break; // 由外层处理
      i += 1;
    }
    if (brace < 0) {
      // 没有块的残余（通常是文件末尾空白）
      out += css.slice(start, i);
      break;
    }
    const prelude = css.slice(start, brace).trim();
    const blockStart = brace + 1;
    // 找到配对的 '}'
    let depth = 1;
    let j = blockStart;
    while (j < n && depth > 0) {
      const ch = css[j];
      if (ch === "'" || ch === '"') {
        j = skipString(j, ch);
        continue;
      }
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
      j += 1;
    }
    if (depth !== 0) throw new Error("CSS 块未闭合：" + prelude.slice(0, 40));
    const block = css.slice(blockStart, j - 1);
    i = j;

    if (prelude.startsWith("@font-face")) {
      out += prelude + " {" + block + "}";
    } else if (prelude.startsWith("@media") || prelude.startsWith("@supports")) {
      out += prelude + " {" + scopeCss(block) + "}";
    } else if (prelude.startsWith("@")) {
      // keyframes 等：原样保留（本项目当前没有；真出现时提醒维护者确认作用域）
      out += prelude + " {" + block + "}";
    } else {
      out += scopeSelectorList(prelude) + " {" + block + "}";
    }
  }
  return out;
}

function inlineFontUrls(css) {
  return css.replace(/url\((["']?)assets\/([^"')]+)\1\)/g, (match, quote, file) => {
    const abs = path.join(UI_DIR, "assets", file);
    if (!fs.existsSync(abs)) throw new Error("CSS 引用的字体缺失：" + file);
    const ext = path.extname(file).toLowerCase();
    const mime =
      ext === ".woff2"
        ? "font/woff2"
        : ext === ".ttf"
          ? "font/ttf"
          : "application/octet-stream";
    const base64 = fs.readFileSync(abs).toString("base64");
    return `url("data:${mime};base64,${base64}")`;
  });
}

/** 字体族改名，避免与公告页 / 其它插件自带的 bootstrap-icons、Noto Sans SC 冲突 */
function renameFontFamilies(css) {
  return css
    .replace(/"bootstrap-icons"/g, '"AnnoWeather Bootstrap Icons"')
    .replace(/"Noto Sans SC"/g, '"AnnoWeather Noto Sans SC"');
}

/**
 * 宽度断点 zoom（配合 #anno-weather-ui-host）。
 * 画布宽 749（见 buildCss 里 SCOPED_ROOT width），宿主 Modal 最大宽度 100vw - 32px、
 * 内容区再左右各 16px padding → 可用宽 = 视口宽 - 64。
 * 每 10px 一档（max-width 812 → 262），每档 zoom 按「该档最窄视口」(档界 - 9) 计算：
 *   floor((minViewport - 64 - 4) / 749 × 100) / 100
 * 4px 为取整 + 边框余量。这样档内任意视口宽度都不横向溢出（旧的 4 档在档内偏窄处会溢出）。
 */
function buildZoomRules() {
  const STEP = 10;
  const CHROME_W = 64;
  const SAFETY = 4;
  const CANVAS_W = 749;
  let out = "";
  for (let maxW = 812; maxW >= 262; maxW -= STEP) {
    const minW = maxW - STEP + 1;
    const zoom = Math.floor(((minW - CHROME_W - SAFETY) / CANVAS_W) * 100) / 100;
    if (zoom <= 0 || zoom >= 1) continue;
    out += `@media (max-width: ${maxW}px) { #anno-weather-ui-host { zoom: ${zoom.toFixed(2)}; } }\n`;
  }
  return out;
}

function buildCss(rawCss) {
  let css = inlineFontUrls(rawCss);
  css = scopeCss(css);
  css = renameFontFamilies(css);
  // 作用域根上的补充：字体回退栈（补上系统 Noto Sans SC）+ 宿主背景透明 + 固定画布
  css +=
    "\n/* ---- build-ui-assets.js 追加：作用域根兜底 ---- */\n" +
    `${SCOPED_ROOT} {\n` +
    '  --sans: "Arial", "Liberation Sans", "AnnoWeather Noto Sans SC", "Noto Sans SC",\n' +
    '    "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC",\n' +
    '    "Source Han Sans SC", sans-serif;\n' +
    "  width: 749px;\n" +
    "  background: transparent;\n" +
    "}\n" +
    // 公告页自身也可能有 .bi::before { font-family: bootstrap-icons !important }（Bootstrap Icons 官方
    // 写法）。伪元素上直接命中的 !important 会压过元素继承的字体，因此这里对 ::before 再声明一次。
    `${SCOPED_ROOT} .bi::before { font-family: "AnnoWeather Bootstrap Icons" !important; }\n` +
    // 小窗口适配：宿主 Modal 的 max-width 是 calc(100vw - 32px)，768 宽窗口下内容区只有 704px，
    // 装不下 749px 画布。用 CSS zoom 按宽度断点整体缩放（不改负责人 HTML 的任何尺寸/布局）。
    // 断点与档位由 buildZoomRules() 按「该档最窄视口」逐档算出（见函数说明）。
    buildZoomRules();
  return css;
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

function main() {
  const html = read(path.join(UI_DIR, "index.html"));
  const rawCss = read(path.join(UI_DIR, "styles.css"));
  const { defs, main } = extractHtmlParts(html);

  const modalHtml =
    `<div class="anno-weather-ui" id="anno-weather-ui">` + defs + main + `</div>`;

  const css = buildCss(rawCss);

  const content =
    "/**\n" +
    " * 自动生成文件（scripts/build-ui-assets.js）—— 请勿手改。\n" +
    " * 来源：ui/index.html、ui/styles.css、ui/assets/*（项目负责人提供的天气 UI）。\n" +
    " * 生成规则见 scripts/build-ui-assets.js 顶部说明：只做作用域化 / 字体内联 / 结构抽取。\n" +
    " */\n\n" +
    "export const WEATHER_UI_HTML: string = " +
    JSON.stringify(modalHtml) +
    ";\n\n" +
    "export const WEATHER_UI_CSS: string = " +
    JSON.stringify(css) +
    ";\n";

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, content, "utf8");
  process.stdout.write(
    `[build-ui-assets] 已生成 ${path.relative(ROOT, OUT_FILE)}` +
      `（HTML ${modalHtml.length} 字符，CSS ${css.length} 字符）\n`,
  );
}

main();
