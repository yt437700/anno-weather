#!/usr/bin/env node
/**
 * 把正式的四中校园晴天 SVG 母版（assets/campus-sunny.svg）
 * 机械转换成插件可内联的 TypeScript 模块 src/ui/campus-sunny.generated.ts。
 *
 * 为什么需要这一步：
 *   - 母版 assets/campus-sunny.svg 是「参考一致性的母版」（48/48 独立验收），不得直接修改；
 *   - 插件情景（src/ui/scene.ts）需要的是「校园本体」：
 *       1) 去掉 background（不透明晴空）与 clouds（照原图蓝天描摹的实色云）——
 *          天空与云由 scene.ts 的 CSS 层负责（`.awc-sky` / `.awc-clouds`），
 *          这样 12 档天气、昼夜与云漂移动画才能继续用；
 *       2) 所有 id（图层组 + clipPath）统一加 `campus-` 前缀，避免与公告页 / 插件其他 ID 冲突；
 *       3) 根节点补 class="awc-campus-svg"、aria-hidden、focusable、preserveAspectRatio="xMidYMid slice"，
 *          去掉固定 width/height（尺寸由 CSS 容器决定），viewBox 保持母版的 1086×1448（3:4）；
 *   - 转换只做「删两个顶层组 + 删两个 defs + 改 id/引用 + 换根节点」，不修改任何 path 数据。
 *
 * 约定：
 *   - 产物 src/ui/campus-sunny.generated.ts 是构建期生成的 TypeScript 中间模块（不是编译产物）：
 *     不要手改；`.gitignore` 已忽略，不进版本库；`npm run build` / `npm run typecheck` 会重新生成；
 *   - 母版哈希固定（见 EXPECTED_MASTER_SHA256），母版被改动时脚本直接失败，防止静默漂移；
 *   - 产物必须仍满足素材约束：无 image / script / style / filter / foreignObject / 事件属性。
 *
 * 用法：node scripts/build-campus-scene.js（或 npm run build:campus）
 */

"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const MASTER_FILE = path.join(ROOT, "assets", "campus-sunny.svg");
const OUT_FILE = path.join(ROOT, "src", "ui", "campus-sunny.generated.ts");

/** 母版（campus-sunny.svg，2,107,605 字节）的 SHA-256：与 docs/handoff/campus-sunny-svg 一致 */
const EXPECTED_MASTER_SHA256 =
  "39a151dd31a08097ab7d40297fc25e707687fc00f20cca64054c01c63f843347";

/** 去掉 background / clouds 之后剩余的顶层图层组（绘制顺序，自下而上） */
const KEPT_GROUPS = [
  "ground",
  "clock-tower",
  "left-building",
  "right-building",
  "relief-walls",
  "school-entrance",
  "vegetation",
  "running-track",
  "football-field",
  "weather-effects",
];

/**
 * 母版 6,787 条描摹路径 - clouds 层 849 条 = 5,938 条（background 层无 path）；
 * 另外 9 个保留的 clipPath 各含 1 条 <path>（+9），再剔除 relief-walls 组里
 * 烘焙的原天空 / 云色块 26 条（-26），合计 5,921 条 <path> 元素。
 */
const EXPECTED_TRACED_PATHS = 5938;
const EXPECTED_BAKED_SKY_PATHS = 26;
const EXPECTED_PATH_ELEMENTS = EXPECTED_TRACED_PATHS - EXPECTED_BAKED_SKY_PATHS + 9;

/**
 * 母版各图层组在描摹时把「裁切区域内的原天空 / 云」也描进了组内（母版自带同样的天空，
 * 所以在母版里看不出来）。换成插件 CSS 天空后，这些色块会在浮雕墙（relief-walls）周围
 * 露出明显的淡蓝 / 青色描边，必须剔除。判据只用于 relief-walls 组：
 * 高亮天蓝 / 云白蓝族（蓝通道最高、绿色不低、比红色明显偏蓝）。
 * 其余图层组不做剔除（已逐组在品红底上核对：不含烘焙天空，窗玻璃等天蓝色是建筑本体）。
 */
function isBakedSkyColor(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return b >= 200 && g >= 150 && r <= 190 && b - r >= 40;
}

function stripBakedSkyFromReliefWalls(xml) {
  const open = '<g id="relief-walls"';
  const start = xml.indexOf(open);
  if (start < 0) throw new Error("找不到 relief-walls 图层组");
  const end = findBalancedEnd(xml, start, "g");
  const seg = xml.slice(start, end);
  let removed = 0;
  const cleaned = seg.replace(/<path\b[^>]*\bfill="(#[0-9A-Fa-f]{6})"[^>]*\/>\s*/g, (match, fill) => {
    if (!isBakedSkyColor(fill)) return match;
    removed += 1;
    return "";
  });
  if (removed !== EXPECTED_BAKED_SKY_PATHS) {
    throw new Error(
      `relief-walls 烘焙天空剔除数量异常：期望 ${EXPECTED_BAKED_SKY_PATHS}，实际 ${removed}`,
    );
  }
  return xml.slice(0, start) + cleaned + xml.slice(end);
}

function log(message) {
  process.stdout.write("[build-campus-scene] " + message + "\n");
}

function fail(message) {
  process.stderr.write("[build-campus-scene] 失败：" + message + "\n");
  process.exit(1);
}

/** 从 startIndex 处的 `<tag ...>` 开始，按同名开闭标签配对找到结束位置（返回结束下标，不含） */
function findBalancedEnd(xml, startIndex, tagName) {
  const pattern = new RegExp(`<${tagName}\\b|</${tagName}>`, "g");
  pattern.lastIndex = startIndex;
  let depth = 0;
  let match;
  while ((match = pattern.exec(xml)) !== null) {
    if (match[0].startsWith("</")) {
      depth -= 1;
      if (depth === 0) return pattern.lastIndex;
    } else {
      depth += 1;
    }
  }
  throw new Error(`未找到 <${tagName}> 的闭合标签（起点 ${startIndex}）`);
}

/** 删除一个顶层元素（按起始标记定位，配对删除整个元素及其前后空白） */
function removeElement(xml, openMarker, tagName) {
  const start = xml.indexOf(openMarker);
  if (start < 0) throw new Error(`找不到元素：${openMarker}`);
  const end = findBalancedEnd(xml, start, tagName);
  let cutFrom = start;
  let cutTo = end;
  while (cutFrom > 0 && /\s/.test(xml[cutFrom - 1])) cutFrom -= 1;
  while (cutTo < xml.length && /\s/.test(xml[cutTo])) cutTo += 1;
  return xml.slice(0, cutFrom) + "\n" + xml.slice(cutTo);
}

function countMatches(text, pattern) {
  const all = text.match(pattern);
  return all ? all.length : 0;
}

function transform(master) {
  let svg = master;

  // 1) 去掉 XML 声明与注释（注释里是生成工具说明，不进入插件产物）
  svg = svg.replace(/<\?xml[^>]*\?>\s*/g, "");
  svg = svg.replace(/<!--[\s\S]*?-->\s*/g, "");

  // 2) 只保留 <svg>...</svg> 内部
  const rootStart = svg.indexOf("<svg");
  const rootEnd = svg.lastIndexOf("</svg>");
  if (rootStart < 0 || rootEnd < 0) throw new Error("母版缺少 <svg> 根节点");
  svg = svg.slice(rootStart, rootEnd + "</svg>".length);

  // 3) 删掉不透明天空（background）与实色描摹云（clouds），以及它们专用的 sky-gradient / clip-clouds
  svg = removeElement(svg, '<g id="background">', "g");
  svg = removeElement(svg, '<g id="clouds"', "g");
  svg = removeElement(svg, '<linearGradient id="sky-gradient"', "linearGradient");
  svg = removeElement(svg, '<clipPath id="clip-clouds"', "clipPath");

  // 3b) 剔除 relief-walls 组里烘焙的原天空 / 云色块（换 CSS 天空后会露出来）
  svg = stripBakedSkyFromReliefWalls(svg);

  // 4) id 统一加 campus- 前缀，并重写 clip-path / url(#...) / href 引用
  const idPattern = /\bid="([^"]+)"/g;
  const ids = [];
  let idMatch;
  while ((idMatch = idPattern.exec(svg)) !== null) ids.push(idMatch[1]);
  if (new Set(ids).size !== ids.length) throw new Error("母版存在重复 id，无法安全加前缀");
  svg = svg.replace(idPattern, (_m, id) => `id="campus-${id}"`);
  svg = svg.replace(/url\(#([^)]+)\)/g, (_m, id) => `url(#campus-${id})`);
  svg = svg.replace(/\bhref="#([^"]+)"/g, (_m, id) => `href="#campus-${id}"`);

  // 5) 换根节点：保留 viewBox（1086×1448，3:4），补无障碍 / 裁切属性，去掉固定宽高
  const viewBoxMatch = /viewBox="([^"]+)"/.exec(svg);
  if (!viewBoxMatch) throw new Error("母版缺少 viewBox");
  const viewBox = viewBoxMatch[1];
  if (viewBox !== "0 0 1086 1448") throw new Error(`母版 viewBox 变了：${viewBox}`);

  const titleMatch = /<title>[\s\S]*?<\/title>/.exec(svg);
  const descMatch = /<desc>[\s\S]*?<\/desc>/.exec(svg);
  if (!titleMatch || !descMatch) throw new Error("母版缺少根节点 <title>/<desc>");

  const openTagEnd = svg.indexOf(">") + 1;
  // 母版根节点自带的 title/desc 换成插件侧的说明（原 desc 描述的是含天空/云的完整母版）
  const body = svg
    .slice(openTagEnd)
    .replace(/<title>[\s\S]*?<\/title>\s*/, "")
    .replace(/<desc>[\s\S]*?<\/desc>\s*/, "");
  const rootOpen =
    '<svg xmlns="http://www.w3.org/2000/svg" class="awc-campus-svg" ' +
    `viewBox="${viewBox}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">`;
  const rootTitle = "<title>海口四中校园 · 晴天情景</title>";
  const rootDesc = "<desc>海口四中校园本体的纯矢量校园情景（天空与云由插件 CSS 图层绘制）。</desc>";
  svg = rootOpen + "\n" + rootTitle + "\n" + rootDesc + body;

  // 6) 输出校验：结构 / 禁止内容 / 路径数量
  for (const name of KEPT_GROUPS) {
    if (!svg.includes(`<g id="campus-${name}"`)) throw new Error(`缺少顶层图层组 campus-${name}`);
  }
  for (const banned of ['id="background"', 'id="clouds"', "clip-clouds", "sky-gradient"]) {
    if (svg.includes(banned)) throw new Error(`残留了应删除的内容：${banned}`);
  }
  const forbidden = [
    /<image\b/i,
    /<script\b/i,
    /<style\b/i,
    /<filter\b/i,
    /<foreignObject\b/i,
    /<text\b/i,
    /<animate/i,
    /\son[a-z]+\s*=\s*"/i,
    /javascript:/i,
    /xlink:href/i,
  ];
  for (const pattern of forbidden) {
    if (pattern.test(svg)) throw new Error(`产物包含禁止内容：${pattern}`);
  }
  const pathCount = countMatches(svg, /<path\b/g);
  if (pathCount !== EXPECTED_PATH_ELEMENTS) {
    throw new Error(`路径元素数量异常：期望 ${EXPECTED_PATH_ELEMENTS}，实际 ${pathCount}`);
  }
  const clipCount = countMatches(svg, /<clipPath\b/g);
  if (clipCount !== 9) throw new Error(`clipPath 数量异常：期望 9（母版 10 减去 clip-clouds），实际 ${clipCount}`);

  return { svg, viewBox, pathCount, clipCount };
}

function main() {
  const master = fs.readFileSync(MASTER_FILE, "utf8");
  const sha256 = crypto.createHash("sha256").update(fs.readFileSync(MASTER_FILE)).digest("hex");
  if (sha256 !== EXPECTED_MASTER_SHA256) {
    fail(
      "assets/campus-sunny.svg 与交接母版不一致（母版不得修改）。\n" +
        "  期望 SHA-256：" + EXPECTED_MASTER_SHA256 + "\n" +
        "  实际 SHA-256：" + sha256,
    );
  }

  let result;
  try {
    result = transform(master);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
    return;
  }

  // 模板字符串转义（母版里不应出现这些字符；出现则转义保证生成 TS 合法）
  const escaped = result.svg
    .replace(/\\/g, "\\\\")
    .replace(/`/g, "\\`")
    .replace(/\$\{/g, "\\${");

  const ts =
    "/**\n" +
    " * 自动生成文件（scripts/build-campus-scene.js）—— 请勿手改。\n" +
    " * 来源：assets/campus-sunny.svg（正式四中校园晴天 SVG 母版，viewBox 0 0 1086 1448）。\n" +
    " * 转换：去掉 background / clouds（天空与云由 src/ui/scene.ts 的 CSS 图层负责）、\n" +
    " *       id 统一加 campus- 前缀、根节点补 .awc-campus-svg 与 xMidYMid slice。\n" +
    " */\n\n" +
    "export const CAMPUS_SUNNY_VIEWBOX = \"" + result.viewBox + "\";\n\n" +
    "export const CAMPUS_SUNNY_SVG: string = `" + escaped + "`;\n";

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, ts, "utf8");
  log(
    "已生成 " + path.relative(ROOT, OUT_FILE) +
      "（" + result.pathCount + " 条 path / " + result.clipCount + " 个 clipPath / " +
      result.svg.length + " 字符 SVG / 产物 " + ts.length + " 字符）",
  );
}

main();
