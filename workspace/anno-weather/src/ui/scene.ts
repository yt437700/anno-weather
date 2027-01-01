/**
 * 校园情景（3:4 竖版）· 插件侧扩展，不改负责人 ui/ 源文件。
 * ---------------------------------------------------------------------------
 * 结构（自底向上，全部是绝对定位的 HTML 图层，动画只加在 HTML div 上）：
 *   sky → stars → celestial（日/月）→ clouds → campus（正式四中校园 SVG）
 *   → night（夜色罩）→ fog → rain / snow → flash（雷电）→ hero（大字报）
 *
 * 校园本体来自正式素材 assets/campus-sunny.svg（母版 1086×1448，3:4），
 * 由 `scripts/build-campus-scene.js` 机械生成 src/ui/campus-sunny.generated.ts：
 *   - 去掉母版的 background（不透明晴空）与 clouds（描摹的实色云）——
 *     天空与云继续由本文件的 `.awc-sky` / `.awc-clouds` CSS 图层负责，
 *     以便保留 12 档天气、昼夜与云漂移动画；
 *   - 保留 10 个校园图层组（campus-ground / clock-tower / left-building /
 *     right-building / relief-walls / school-entrance / vegetation /
 *     running-track / football-field / weather-effects，均带 campus- 前缀）；
 *   - 夜景只有夜色罩：新素材没有独立的「仅窗户」透明图层，暂不做窗灯
 *     （如需窗灯，应从母版另导透明窗层，不能整栋建筑点亮）。
 *
 * 约束：
 *   - 只按「时间段（昼夜）」变化，不做校园作息定制；
 *   - 不使用 color-mix / oklch / text-wrap:balance / CSS 嵌套（Chromium 108 不支持）；
 *   - 动画全部 CSS，prefers-reduced-motion 下停用；
 *   - 情景只是背景，不承载任何行动结论。
 */

import { CAMPUS_SUNNY_SVG } from "./campus-sunny.generated";

/** 正式四中校园 SVG（viewBox 0 0 1086 1448，由构建脚本从母版生成插件变体） */
export const CAMPUS_SCENE_SVG: string = CAMPUS_SUNNY_SVG;

/**
 * 大字报（叠在情景左上，避开画面中央的钟楼）：
 * 地点 + 天气现象胶囊 + 实时气温 + 最高/最低。只呈现客观事实。
 */
export const SCENE_HERO_MARKUP: string =
  `<div class="awc-hero">` +
  `<div class="awc-hero__scrim" aria-hidden="true"></div>` +
  `<div class="awc-hero__place"><i class="bi bi-geo-alt-fill" aria-hidden="true"></i><span>海口四中 · 美兰区</span></div>` +
  `<div class="awc-hero__stack">` +
  `<span class="awc-hero__pill">—</span>` +
  `<div class="awc-hero__temp" aria-label="当前气温 —">—</div>` +
  `<div class="awc-hero__range">最高 — 最低 —</div>` +
  `</div></div>`;

/** 情景区块：插在今日页 <section class="hero"> 之前（见 withCampusScene） */
export const SCENE_MARKUP =
  `<section class="awc-scene" data-wx="unknown" data-night="0" data-sun="0">` +
  `<div class="awc-layer awc-sky"></div>` +
  `<div class="awc-layer awc-stars"></div>` +
  `<div class="awc-layer awc-celestial"><i class="awc-sun"></i><i class="awc-moon"></i></div>` +
  `<div class="awc-layer awc-clouds"><i class="awc-cloud awc-cloud--a"></i><i class="awc-cloud awc-cloud--b"></i><i class="awc-cloud awc-cloud--c"></i></div>` +
  `<div class="awc-layer awc-campus">${CAMPUS_SCENE_SVG}</div>` +
  `<div class="awc-layer awc-night"></div>` +
  `<div class="awc-layer awc-fog"></div>` +
  `<div class="awc-layer awc-rain"></div>` +
  `<div class="awc-layer awc-snow"></div>` +
  `<div class="awc-layer awc-flash"></div>` +
  `${SCENE_HERO_MARKUP}` +
  `</section>`;

/**
 * 把情景区块插进今日页（在 <section class="hero"> 之前）。
 * 找不到锚点时原样返回，不破坏负责人 HTML。
 */
export function withCampusScene(ownerHtml: string): string {
  const anchor = ownerHtml.indexOf('<section class="hero"');
  if (anchor < 0) return ownerHtml;
  return ownerHtml.slice(0, anchor) + SCENE_MARKUP + ownerHtml.slice(anchor);
}

export const SCENE_CSS: string = `
/* ==========================================================================
   校园情景（3:4 画稿按 slice 裁中部显示）
   ========================================================================== */
.anno-weather-ui .awc-scene {
  position: relative;
  height: 480px;
  flex: 0 0 480px;
  margin: 12px 18px 0;
  overflow: hidden;
  border-radius: 18px;
  background: #8fb8e0;
}
.anno-weather-ui .awc-layer { position: absolute; inset: 0; pointer-events: none; }

/* ---- 天空（按天气档位写死色值；夜间统一压深） ---- */
.anno-weather-ui .awc-sky { background: linear-gradient(180deg, #4a95e6 0%, #cfeaff 100%); }
.anno-weather-ui .awc-scene[data-wx="partly"] .awc-sky { background: linear-gradient(180deg, #5b9bd5 0%, #dcebf7 100%); }
.anno-weather-ui .awc-scene[data-wx="overcast"] .awc-sky { background: linear-gradient(180deg, #8d97b0 0%, #d5dde4 100%); }
.anno-weather-ui .awc-scene[data-wx="fog"] .awc-sky { background: linear-gradient(180deg, #b9c2cc 0%, #e6ebef 100%); }
.anno-weather-ui .awc-scene[data-wx="drizzle"] .awc-sky { background: linear-gradient(180deg, #7c94ad 0%, #c4d2de 100%); }
.anno-weather-ui .awc-scene[data-wx="rain"] .awc-sky { background: linear-gradient(180deg, #5d7896 0%, #b9c9d8 100%); }
.anno-weather-ui .awc-scene[data-wx="heavy-rain"] .awc-sky { background: linear-gradient(180deg, #4a6178 0%, #93a9bc 100%); }
.anno-weather-ui .awc-scene[data-wx="thunder"] .awc-sky { background: linear-gradient(180deg, #3a4660 0%, #7d94ad 100%); }
.anno-weather-ui .awc-scene[data-wx="snow"] .awc-sky { background: linear-gradient(180deg, #8fa3b8 0%, #e3ebf2 100%); }
.anno-weather-ui .awc-scene[data-wx="unknown"] .awc-sky { background: linear-gradient(180deg, #8aa3bd 0%, #d7e2ec 100%); }
.anno-weather-ui .awc-scene[data-night="1"] .awc-sky { background: linear-gradient(180deg, #0b1626 0%, #27405f 100%); }

/* ---- 星 / 日 / 月 ---- */
.anno-weather-ui .awc-stars {
  opacity: 0;
  transition: opacity 0.4s;
  background-image:
    radial-gradient(circle at 10% 14%, rgba(255, 255, 255, 0.72) 0 1px, transparent 1.6px),
    radial-gradient(circle at 26% 21%, rgba(255, 255, 255, 0.5) 0 1px, transparent 1.6px),
    radial-gradient(circle at 44% 12%, rgba(255, 255, 255, 0.6) 0 1px, transparent 1.8px),
    radial-gradient(circle at 62% 9%, rgba(255, 255, 255, 0.45) 0 1px, transparent 1.5px),
    radial-gradient(circle at 78% 18%, rgba(255, 255, 255, 0.55) 0 1.2px, transparent 1.9px),
    radial-gradient(circle at 90% 28%, rgba(255, 255, 255, 0.42) 0 1px, transparent 1.6px),
    radial-gradient(circle at 16% 36%, rgba(255, 255, 255, 0.4) 0 1px, transparent 1.6px),
    radial-gradient(circle at 70% 34%, rgba(255, 255, 255, 0.5) 0 1px, transparent 1.6px);
}
.anno-weather-ui .awc-scene[data-night="1"][data-wx="clear"] .awc-stars,
.anno-weather-ui .awc-scene[data-night="1"][data-wx="partly"] .awc-stars { opacity: 1; }

.anno-weather-ui .awc-sun,
.anno-weather-ui .awc-moon { position: absolute; border-radius: 50%; opacity: 0; transition: opacity 0.4s; }
/* 太阳：位置由真实太阳位置计算（src/weather/sun.ts → WeatherView.scene.sun），
   modal applyData 用 setStyle 写入 left / top（百分比，随观测时刻变化：上午偏左、正午居中、
   下午偏右；高度角越高越靠上）。太阳层在校园 SVG 之下，低高度角会被建筑自然遮挡；
   data-sun="0"（夜间 / 太阳在地平线下 / 时间解析失败）时不显示。
   以下 left/top 是无太阳数据时的占位值（正午附近的顶部居中）。 */
.anno-weather-ui .awc-sun {
  left: 50%; top: 16%; width: 156px; height: 156px; margin-left: -78px; margin-top: -78px;
  background: radial-gradient(circle at 50% 50%, rgba(255, 250, 228, 0.98) 0%, rgba(255, 240, 176, 0.94) 14%, rgba(255, 226, 130, 0.76) 30%, rgba(255, 214, 104, 0.44) 45%, rgba(255, 206, 92, 0.18) 60%, rgba(255, 204, 90, 0) 74%);
}
/* 太阳 = 柔和发光球：中心近白、向外由暖黄过渡到透明（与画稿的平滑天空渐变相融），
   不用硬边圆盘 / 同心光环，避免像贴纸。 */
.anno-weather-ui .awc-sun::before {
  content: ""; position: absolute; left: 50%; top: 50%;
  width: 62px; height: 62px; margin: -31px 0 0 -31px;
  border-radius: 50%;
  background: radial-gradient(circle at 46% 42%, #fffbe6 0%, #fff2b8 46%, #ffdc74 100%);
  box-shadow: 0 0 18px 4px rgba(255, 232, 150, 0.5);
}
.anno-weather-ui .awc-scene[data-sun="0"] .awc-sun { display: none; }
/* 月亮：固定在右上天际线以上的净空（随真实月相 / 月位计算留待后续） */
.anno-weather-ui .awc-moon {
  right: 104px; top: 20px; width: 66px; height: 66px;
  background: radial-gradient(circle at 38% 36%, #f4f8ff 0%, #dce8f7 58%, rgba(220, 232, 247, 0) 76%);
}
.anno-weather-ui .awc-scene[data-night="0"][data-wx="clear"] .awc-sun,
.anno-weather-ui .awc-scene[data-night="0"][data-wx="partly"] .awc-sun { opacity: 1; }
.anno-weather-ui .awc-scene[data-night="1"][data-wx="clear"] .awc-moon,
.anno-weather-ui .awc-scene[data-night="1"][data-wx="partly"] .awc-moon { opacity: 1; }

/* ---- 云（缓慢平移的 HTML div，不进 SVG 节点） ---- */
.anno-weather-ui .awc-clouds { display: none; }
.anno-weather-ui .awc-scene[data-wx="partly"] .awc-clouds,
.anno-weather-ui .awc-scene[data-wx="overcast"] .awc-clouds,
.anno-weather-ui .awc-scene[data-wx="drizzle"] .awc-clouds,
.anno-weather-ui .awc-scene[data-wx="rain"] .awc-clouds,
.anno-weather-ui .awc-scene[data-wx="heavy-rain"] .awc-clouds,
.anno-weather-ui .awc-scene[data-wx="thunder"] .awc-clouds,
.anno-weather-ui .awc-scene[data-wx="snow"] .awc-clouds { display: block; }
.anno-weather-ui .awc-cloud {
  position: absolute; left: -340px; width: 320px; height: 108px;
  background:
    radial-gradient(closest-side, rgba(255, 255, 255, 0.95) 0%, rgba(255, 255, 255, 0) 100%) 22% 62% / 58% 68% no-repeat,
    radial-gradient(closest-side, rgba(255, 255, 255, 0.92) 0%, rgba(255, 255, 255, 0) 100%) 54% 38% / 62% 92% no-repeat,
    radial-gradient(closest-side, rgba(255, 255, 255, 0.88) 0%, rgba(255, 255, 255, 0) 100%) 86% 70% / 50% 58% no-repeat;
  opacity: 0.9;
  animation: awc-drift 92s linear infinite;
}
.anno-weather-ui .awc-cloud--a { top: 34px; animation-duration: 92s; }
.anno-weather-ui .awc-cloud--b { top: 116px; animation-duration: 128s; animation-delay: -38s; opacity: 0.7; }
.anno-weather-ui .awc-cloud--c { top: 6px; animation-duration: 150s; animation-delay: -70s; opacity: 0.55; }
.anno-weather-ui .awc-scene[data-wx="overcast"] .awc-cloud { opacity: 0.95; }
.anno-weather-ui .awc-scene[data-wx="heavy-rain"] .awc-cloud,
.anno-weather-ui .awc-scene[data-wx="thunder"] .awc-cloud { opacity: 0.8; }

/* ---- 校园本体（正式四中校园 SVG，viewBox 1086×1448，按 slice 裁中部） ---- */
.anno-weather-ui .awc-campus-svg { display: block; width: 100%; height: 100%; }

/* ---- 夜色罩（新素材无独立窗层，夜景只压深，不做窗灯） ---- */
.anno-weather-ui .awc-night { background: rgba(11, 22, 38, 0.55); opacity: 0; transition: opacity 0.4s; }
.anno-weather-ui .awc-scene[data-night="1"] .awc-night { opacity: 1; }

/* ---- 大字报（左上，避开画面中央的钟楼） ---- */
.anno-weather-ui .awc-hero { position: absolute; inset: 0; z-index: 20; pointer-events: none; }
.anno-weather-ui .awc-hero__scrim {
  position: absolute; inset: 0;
  background: radial-gradient(62% 62% at 22% 40%, rgba(13, 34, 72, 0.33) 0%, rgba(13, 34, 72, 0.14) 50%, rgba(13, 34, 72, 0) 78%);
}
.anno-weather-ui .awc-hero__place {
  position: absolute; top: 14px; left: 16px;
  display: inline-flex; align-items: center; gap: 5px;
  color: #fff; font-size: 14px; letter-spacing: 0.2px;
  text-shadow: 0 1px 4px rgba(10, 30, 66, 0.55);
}
.anno-weather-ui .bi-geo-alt-fill::before { content: "\\f3e7"; }
.anno-weather-ui .awc-hero__stack { position: absolute; left: 22px; top: 44px; display: flex; flex-direction: column; align-items: flex-start; }
.anno-weather-ui .awc-hero__pill {
  display: inline-flex; align-items: center; justify-content: center;
  height: 28px; padding: 0 14px; border-radius: 999px;
  background: rgba(255, 255, 255, 0.26);
  -webkit-backdrop-filter: blur(12px) saturate(140%);
  backdrop-filter: blur(12px) saturate(140%);
  border: 1px solid rgba(255, 255, 255, 0.55);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5);
  color: #fff; font-size: 15px; font-weight: 500; letter-spacing: 1px;
}
.anno-weather-ui .awc-hero__temp {
  margin-top: 2px;
  color: #fff; font-size: 88px; font-weight: 300; line-height: 1.02; letter-spacing: -4.5px;
  text-shadow: 0 2px 18px rgba(10, 30, 66, 0.42);
}
.anno-weather-ui .awc-hero__temp .deg { font-weight: 200; }
.anno-weather-ui .awc-hero__range {
  margin-top: 2px;
  color: rgba(255, 255, 255, 0.95); font-size: 17px; letter-spacing: 0.4px;
  text-shadow: 0 1px 6px rgba(10, 30, 66, 0.5);
  font-variant-numeric: tabular-nums;
}

/* ---- 雾 ---- */
.anno-weather-ui .awc-fog { display: none; }
.anno-weather-ui .awc-scene[data-wx="fog"] .awc-fog {
  display: block;
  background:
    linear-gradient(180deg, rgba(230, 235, 239, 0) 0%, rgba(230, 235, 239, 0.72) 35%, rgba(230, 235, 239, 0.35) 60%, rgba(230, 235, 239, 0) 100%),
    radial-gradient(60% 30% at 20% 55%, rgba(255, 255, 255, 0.55) 0%, rgba(255, 255, 255, 0) 100%),
    radial-gradient(70% 26% at 78% 70%, rgba(255, 255, 255, 0.45) 0%, rgba(255, 255, 255, 0) 100%);
  animation: awc-fogdrift 26s ease-in-out infinite alternate;
}

/* ---- 雨（斜向雨丝，背景位移循环；雨量大时更密更快） ---- */
.anno-weather-ui .awc-rain { display: none; }
.anno-weather-ui .awc-scene[data-wx="drizzle"] .awc-rain,
.anno-weather-ui .awc-scene[data-wx="rain"] .awc-rain,
.anno-weather-ui .awc-scene[data-wx="heavy-rain"] .awc-rain,
.anno-weather-ui .awc-scene[data-wx="thunder"] .awc-rain {
  display: block;
  background-image: repeating-linear-gradient(104deg, rgba(230, 242, 252, 0.55) 0 1px, rgba(230, 242, 252, 0) 1px 11px);
  background-size: 100% 64px;
  animation: awc-rainfall 0.9s linear infinite;
}
.anno-weather-ui .awc-scene[data-wx="drizzle"] .awc-rain { opacity: 0.45; animation-duration: 1.6s; }
.anno-weather-ui .awc-scene[data-wx="heavy-rain"] .awc-rain {
  opacity: 0.85;
  background-image: repeating-linear-gradient(108deg, rgba(230, 242, 252, 0.7) 0 2px, rgba(230, 242, 252, 0) 2px 9px);
  animation-duration: 0.55s;
}
.anno-weather-ui .awc-scene[data-wx="thunder"] .awc-rain {
  opacity: 0.75;
  background-image: repeating-linear-gradient(108deg, rgba(230, 242, 252, 0.65) 0 2px, rgba(230, 242, 252, 0) 2px 10px);
  animation-duration: 0.62s;
}

/* ---- 雪（预留：简单白点下落） ---- */
.anno-weather-ui .awc-snow { display: none; }
.anno-weather-ui .awc-scene[data-wx="snow"] .awc-snow {
  display: block;
  background-image:
    radial-gradient(circle, rgba(255, 255, 255, 0.9) 0 2px, transparent 2.4px),
    radial-gradient(circle, rgba(255, 255, 255, 0.7) 0 1.6px, transparent 2px);
  background-size: 72px 72px, 54px 54px;
  background-position: 0 0, 26px 34px;
  animation: awc-rainfall 9s linear infinite;
}

/* ---- 雷电（低频白闪，峰值不超过 0.35） ---- */
.anno-weather-ui .awc-flash { display: none; background: #fff; opacity: 0; }
.anno-weather-ui .awc-scene[data-wx="thunder"] .awc-flash { display: block; animation: awc-flash 11s linear infinite; }

@keyframes awc-drift {
  from { transform: translateX(0); }
  to { transform: translateX(1240px); }
}
@keyframes awc-rainfall {
  from { background-position: 0 0; }
  to { background-position: -120px 64px; }
}
@keyframes awc-fogdrift {
  from { transform: translateX(-16px); }
  to { transform: translateX(16px); }
}
@keyframes awc-flash {
  0%, 88% { opacity: 0; }
  89% { opacity: 0.3; }
  90% { opacity: 0; }
  92% { opacity: 0.18; }
  93%, 100% { opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .anno-weather-ui .awc-cloud,
  .anno-weather-ui .awc-rain,
  .anno-weather-ui .awc-snow,
  .anno-weather-ui .awc-fog,
  .anno-weather-ui .awc-flash { animation: none !important; }
}
`;
