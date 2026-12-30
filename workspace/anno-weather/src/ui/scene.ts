/**
 * 校园情景（3:4 竖版）· 插件侧扩展，不改负责人 ui/ 源文件。
 * ---------------------------------------------------------------------------
 * 结构（自底向上，全部是绝对定位的 HTML 图层，动画只加在 HTML div 上）：
 *   sky → stars → celestial（日/月）→ clouds → campus（校园 SVG）
 *   → night（夜色罩）→ lights（窗灯）→ fog → rain / snow → flash（雷电）
 *
 * 校园本体是占位 SVG（viewBox 0 0 900 1200，7 个命名图层组），
 * 等负责人提供正式的四中校园 SVG 后，只需替换 CAMPUS_SCENE_SVG 一个常量。
 *
 * 约束：
 *   - 只按「时间段（昼夜）」变化，不做校园作息定制；
 *   - 不使用 color-mix / oklch / text-wrap:balance / CSS 嵌套（Chromium 108 不支持）；
 *   - 动画全部 CSS，prefers-reduced-motion 下停用；
 *   - 情景只是背景，不承载任何行动结论。
 */

/** 占位校园 SVG：7 个必需图层组（campus-far / buildings / windows / ground / props / people / front） */
export const CAMPUS_SCENE_SVG = `<svg class="awc-campus-svg" viewBox="0 0 900 1200" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
<defs>
<linearGradient id="awc-hill-far" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#c3d8ea"/><stop offset="1" stop-color="#a9c4da"/>
</linearGradient>
<linearGradient id="awc-hill-near" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#b3cbe0"/><stop offset="1" stop-color="#93b0c9"/>
</linearGradient>
<linearGradient id="awc-wall" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#f4f8fd"/><stop offset="1" stop-color="#dce7f4"/>
</linearGradient>
<linearGradient id="awc-wall-shade" x1="0" y1="0" x2="1" y2="0">
<stop offset="0" stop-color="#c9d9ea" stop-opacity="0"/>
<stop offset="1" stop-color="#b6c9de" stop-opacity="0.55"/>
</linearGradient>
<linearGradient id="awc-tower" x1="0" y1="0" x2="1" y2="0">
<stop offset="0" stop-color="#eef4fb"/><stop offset="0.62" stop-color="#d8e4f2"/><stop offset="1" stop-color="#c5d6e8"/>
</linearGradient>
<linearGradient id="awc-roof" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#d3e2f1"/><stop offset="1" stop-color="#b6cbe0"/>
</linearGradient>
<linearGradient id="awc-glass" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e8f1fb"/>
</linearGradient>
<linearGradient id="awc-track" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#e09a70"/><stop offset="1" stop-color="#c87e58"/>
</linearGradient>
<linearGradient id="awc-grass" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#96c98a"/><stop offset="1" stop-color="#7fb26f"/>
</linearGradient>
<linearGradient id="awc-tree" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#79ad78"/><stop offset="1" stop-color="#55895b"/>
</linearGradient>
</defs>
<g id="campus-far">
<path d="M0 700 C120 660 210 684 300 666 C400 646 470 676 560 662 C660 646 760 678 900 650 L900 790 L0 790 Z" fill="url(#awc-hill-far)"/>
<path d="M0 726 C140 700 260 722 380 706 C520 686 640 716 780 700 C830 694 870 702 900 698 L900 790 L0 790 Z" fill="url(#awc-hill-near)"/>
</g>
<g id="campus-buildings">
<rect x="168" y="520" width="566" height="250" rx="10" fill="url(#awc-wall)"/>
<rect x="700" y="520" width="34" height="250" rx="10" fill="url(#awc-wall-shade)"/>
<rect x="150" y="498" width="602" height="32" rx="8" fill="url(#awc-roof)"/>
<rect x="150" y="524" width="602" height="7" fill="#a9c0d8" opacity="0.45"/>
<rect x="394" y="360" width="112" height="300" rx="8" fill="url(#awc-tower)"/>
<path d="M394 360 L450 318 L506 360 Z" fill="url(#awc-roof)"/>
<rect x="386" y="352" width="128" height="16" rx="6" fill="#b9cde1"/>
<circle cx="450" cy="420" r="36" fill="url(#awc-glass)" stroke="#9db7d1" stroke-width="6"/>
<circle cx="450" cy="420" r="29" fill="none" stroke="#d5e2ef" stroke-width="2"/>
<path d="M450 420 L450 398 M450 420 L468 430" fill="none" stroke="#5d7b9c" stroke-width="5" stroke-linecap="round"/>
<rect x="410" y="690" width="80" height="80" rx="10" fill="#cfe0f0"/>
<rect x="420" y="700" width="60" height="70" rx="6" fill="#9fb8cf"/>
<rect x="415" y="766" width="70" height="8" rx="4" fill="#c2d3e3"/>
<rect x="60" y="600" width="22" height="170" rx="6" fill="#c9d6e4"/>
<rect x="158" y="600" width="22" height="170" rx="6" fill="#c9d6e4"/>
<rect x="52" y="586" width="136" height="20" rx="8" fill="#b9cbdd"/>
</g>
<g id="campus-windows">
<rect x="196" y="548" width="44" height="34" rx="4"/>
<rect x="264" y="548" width="44" height="34" rx="4"/>
<rect x="332" y="548" width="44" height="34" rx="4"/>
<rect x="524" y="548" width="44" height="34" rx="4"/>
<rect x="592" y="548" width="44" height="34" rx="4"/>
<rect x="660" y="548" width="44" height="34" rx="4"/>
<rect x="196" y="612" width="44" height="34" rx="4"/>
<rect x="264" y="612" width="44" height="34" rx="4"/>
<rect x="332" y="612" width="44" height="34" rx="4"/>
<rect x="524" y="612" width="44" height="34" rx="4"/>
<rect x="592" y="612" width="44" height="34" rx="4"/>
<rect x="660" y="612" width="44" height="34" rx="4"/>
<rect x="196" y="676" width="44" height="34" rx="4"/>
<rect x="264" y="676" width="44" height="34" rx="4"/>
<rect x="332" y="676" width="44" height="34" rx="4"/>
<rect x="524" y="676" width="44" height="34" rx="4"/>
<rect x="592" y="676" width="44" height="34" rx="4"/>
<rect x="660" y="676" width="44" height="34" rx="4"/>
<rect x="422" y="474" width="18" height="30" rx="3"/>
<rect x="462" y="474" width="18" height="30" rx="3"/>
<rect x="422" y="534" width="18" height="30" rx="3"/>
<rect x="462" y="534" width="18" height="30" rx="3"/>
</g>
<g id="campus-ground">
<ellipse cx="450" cy="812" rx="352" ry="66" fill="url(#awc-track)"/>
<ellipse cx="450" cy="812" rx="296" ry="48" fill="url(#awc-grass)"/>
<ellipse cx="450" cy="812" rx="232" ry="30" fill="#7cb26e"/>
<path d="M110 806 A340 70 0 0 1 790 806" fill="none" stroke="#f0c3a4" stroke-width="2" opacity="0.6"/>
<rect x="150" y="744" width="602" height="10" rx="5" fill="#cfd9e3"/>
</g>
<g id="campus-props">
<rect x="760" y="600" width="6" height="170" rx="3" fill="#aebdcc"/>
<path d="M763 606 C782 610 796 616 812 620 L812 634 C796 630 782 624 763 620 Z" fill="#e05252"/>
<rect x="104" y="636" width="6" height="134" rx="3" fill="#b6c4d2"/>
<circle cx="107" cy="630" r="11" fill="#f4d47c"/>
<rect x="834" y="636" width="6" height="134" rx="3" fill="#b6c4d2"/>
<circle cx="837" cy="630" r="11" fill="#f4d47c"/>
</g>
<g id="campus-people">
<circle cx="330" cy="784" r="11" fill="#4d6582"/>
<rect x="322" y="796" width="16" height="30" rx="6" fill="#4d6582"/>
<circle cx="368" cy="790" r="10" fill="#5a7189"/>
<rect x="360" y="801" width="16" height="26" rx="6" fill="#5a7189"/>
<circle cx="560" cy="788" r="11" fill="#4d6582"/>
<rect x="552" y="800" width="16" height="28" rx="6" fill="#4d6582"/>
</g>
<g id="campus-front">
<path d="M52 1200 L52 862 C14 842 16 794 60 782 C52 742 112 730 126 768 C172 778 170 838 132 858 L132 1200 Z" fill="url(#awc-tree)"/>
<rect x="78" y="850" width="18" height="90" rx="6" fill="#6b5b4a" opacity="0.7"/>
<path d="M848 1200 L848 880 C808 860 810 812 854 800 C846 760 906 748 920 786 C966 796 964 856 926 876 L926 1200 Z" fill="url(#awc-tree)"/>
<rect x="872" y="868" width="18" height="90" rx="6" fill="#6b5b4a" opacity="0.7"/>
<rect x="0" y="1010" width="900" height="26" fill="#c7d2dd"/>
</g>
</svg>`;

/** 情景区块：插在今日页 <section class="hero"> 之前（见 withCampusScene） */
export const SCENE_MARKUP =
  `<section class="awc-scene" data-wx="unknown" data-night="0" aria-hidden="true">` +
  `<div class="awc-layer awc-sky"></div>` +
  `<div class="awc-layer awc-stars"></div>` +
  `<div class="awc-layer awc-celestial"><i class="awc-sun"></i><i class="awc-moon"></i></div>` +
  `<div class="awc-layer awc-clouds"><i class="awc-cloud awc-cloud--a"></i><i class="awc-cloud awc-cloud--b"></i><i class="awc-cloud awc-cloud--c"></i></div>` +
  `<div class="awc-layer awc-campus">${CAMPUS_SCENE_SVG}</div>` +
  `<div class="awc-layer awc-night"></div>` +
  `<div class="awc-layer awc-lights"><svg viewBox="0 0 900 1200" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"><use href="#campus-windows"/></svg></div>` +
  `<div class="awc-layer awc-fog"></div>` +
  `<div class="awc-layer awc-rain"></div>` +
  `<div class="awc-layer awc-snow"></div>` +
  `<div class="awc-layer awc-flash"></div>` +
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
  margin: 18px 18px 0;
  overflow: hidden;
  border-radius: 16px;
  background: #8fb8e0;
}
.anno-weather-ui .awc-layer { position: absolute; inset: 0; pointer-events: none; }
.anno-weather-ui .awc-scene[data-wx="clear"] ~ .hero,
.anno-weather-ui .awc-scene ~ .hero { margin-top: 18px; }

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
.anno-weather-ui .awc-sun {
  right: 78px; top: 52px; width: 132px; height: 132px;
  background: radial-gradient(circle at 50% 50%, #fff7dd 0%, #ffd166 42%, rgba(255, 209, 102, 0) 72%);
}
.anno-weather-ui .awc-moon {
  right: 92px; top: 62px; width: 74px; height: 74px;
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

/* ---- 校园本体（固定 viewBox 900×1200，按 slice 裁中部） ---- */
.anno-weather-ui .awc-campus-svg { display: block; width: 100%; height: 100%; }
.anno-weather-ui .awc-campus-svg #campus-windows { fill: #a9c7e6; }

/* ---- 夜色罩 + 窗灯 ---- */
.anno-weather-ui .awc-night { background: rgba(11, 22, 38, 0.55); opacity: 0; transition: opacity 0.4s; }
.anno-weather-ui .awc-scene[data-night="1"] .awc-night { opacity: 1; }
.anno-weather-ui .awc-lights { opacity: 0; transition: opacity 0.4s; }
.anno-weather-ui .awc-lights svg { display: block; width: 100%; height: 100%; }
.anno-weather-ui .awc-lights use { fill: #ffd166; }
.anno-weather-ui .awc-scene[data-night="1"] .awc-lights { opacity: 0.92; }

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
