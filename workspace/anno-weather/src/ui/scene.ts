/**
 * 天气情景背景（纯 CSS 图层，无学校 / 地域辨识元素）· 插件侧扩展，不改负责人 ui/ 源文件。
 * ---------------------------------------------------------------------------
 * 铺满首屏（2027-01-01 用户定方向，见 docs/24）：
 *   `.awc-scene` 作为 `.weather-ui` 的第一个子元素绝对定位铺满整个面板（inset: 0），
 *   位于导航 `.topbar`、滚动区 `.awu-scroll` 与底部信息条之下（z-index: 0）；
 *   所有液态玻璃卡片叠在它上面，透出天空色与云影。
 *
 * 图层（自底向上）：
 *   sky（多段大气渐变 + 天际暖光/雾霭）→ stars → celestial（日/月）→ clouds（多团柔和云层）
 *   → night（夜色罩）→ fog → rain / snow → flash（雷电）→ hero（大温度区）
 *
 * 维护者决定（HANDOFF.md 2027-01-01）：不使用校园场景插画、不内置图片或 base64 位图、
 * 不使用 5921 条路径的描摹 SVG；本模块全部为纯 CSS 渐变与少量 HTML div 图层。
 *
 * 约束：Chromium 108（禁用 color-mix / oklch / lch / text-wrap:balance / CSS 嵌套）。
 */

/** 大温度区（叠在情景上部；城市 / 温度 / 天气词 / 最高最低顺序由布局 CSS flex order 决定） */
export const SCENE_HERO_MARKUP: string =
  `<div class="awc-hero">` +
  `<div class="awc-hero__stack">` +
  `<span class="awc-hero__city">海口</span>` +
  `<span class="awc-hero__pill">—</span>` +
  `<div class="awc-hero__temp" aria-label="当前气温 —">—</div>` +
  `<div class="awc-hero__range">最高 — 最低 —</div>` +
  `</div></div>`;

/** 情景区块：作为 `.weather-ui` 的背景层插在其开标签之后（见 withWeatherScene） */
export const SCENE_MARKUP =
  `<section class="awc-scene" data-wx="unknown" data-night="0" data-sun="0" aria-hidden="true">` +
  `<div class="awc-layer awc-sky"></div>` +
  `<div class="awc-layer awc-stars"></div>` +
  `<div class="awc-layer awc-celestial"><i class="awc-sun"></i><i class="awc-moon"></i></div>` +
  `<div class="awc-layer awc-clouds">` +
  `<i class="awc-cloud awc-cloud--a"></i><i class="awc-cloud awc-cloud--b"></i>` +
  `<i class="awc-cloud awc-cloud--c"></i><i class="awc-cloud awc-cloud--d"></i>` +
  `</div>` +
  `<div class="awc-layer awc-night"></div>` +
  `<div class="awc-layer awc-fog"></div>` +
  `<div class="awc-layer awc-rain"></div>` +
  `<div class="awc-layer awc-snow"></div>` +
  `<div class="awc-layer awc-flash"></div>` +
  `</section>`;

/**
 * 把情景背景层插到 `<main class="weather-ui" ...>` 开标签之后（铺满面板的背景，不随滚动区移动）。
 * 找不到 `<main` 锚点时原样返回。
 */
export function withWeatherScene(ownerHtml: string): string {
  const mainAt = ownerHtml.indexOf('<main class="weather-ui"');
  if (mainAt < 0) return ownerHtml;
  const openEnd = ownerHtml.indexOf(">", mainAt);
  if (openEnd < 0) return ownerHtml;
  return ownerHtml.slice(0, openEnd + 1) + SCENE_MARKUP + ownerHtml.slice(openEnd + 1);
}

export const SCENE_CSS: string = `
/* ==========================================================================
   天气情景背景：铺满整个首屏画布的纯 CSS 大气层
   ========================================================================== */
.anno-weather-ui .weather-ui {
  position: relative;
  background: #eef3fc;
}
.anno-weather-ui .weather-ui[data-tab="0"] {
  background: linear-gradient(180deg, #4a95e6 0%, #cfeaff 100%);
}
.anno-weather-ui .weather-ui[data-tab="1"],
.anno-weather-ui .weather-ui[data-tab="2"],
.anno-weather-ui .weather-ui[data-tab="3"],
.anno-weather-ui .weather-ui[data-tab="4"] {
  background: linear-gradient(155deg, #d7e7fa, #ecf3fc 46%, #e1eaf8);
}
.anno-weather-ui .weather-ui[data-tab="1"][data-tone="dark"],
.anno-weather-ui .weather-ui[data-tab="2"][data-tone="dark"],
.anno-weather-ui .weather-ui[data-tab="3"][data-tone="dark"],
.anno-weather-ui .weather-ui[data-tab="4"][data-tone="dark"] {
  background: linear-gradient(150deg, #193458, #10243f 42%, #0c1a30);
}
.anno-weather-ui .weather-ui > .awu-scroll {
  z-index: 1;
}

.anno-weather-ui .awc-scene {
  position: absolute;
  inset: 0;
  width: auto;
  height: auto;
  margin: 0;
  overflow: hidden;
  border-radius: inherit;
  pointer-events: none;
  background: transparent;
  z-index: 0;
}
.anno-weather-ui .weather-ui:not([data-tab="0"]) .awc-scene { display: none; }
.anno-weather-ui .awc-layer { position: absolute; inset: 0; pointer-events: none; }

/* ---- 天空（多段大气渐变 + 柔和天光） ---- */
.anno-weather-ui .awc-sky {
  background: linear-gradient(180deg, #2b7de0 0%, #5aa6ec 42%, #9fd3f7 76%, #d9effd 100%);
}
.anno-weather-ui .awc-sky::after {
  content: "";
  position: absolute;
  inset: 0;
  background:
    radial-gradient(90% 55% at 82% 52%, rgba(255,245,217,.36), transparent 70%),
    linear-gradient(to top, rgba(255,248,231,.45), transparent 42%);
}
.anno-weather-ui .awc-scene[data-wx="clear"] .awc-sky {
  background: linear-gradient(180deg, #1d74db 0%, #3e98ec 40%, #86c8f7 74%, #d5efff 100%);
}
.anno-weather-ui .awc-scene[data-wx="partly"] .awc-sky {
  background: linear-gradient(165deg, #094aab, #287fce 28%, #81c5fa 47%, #589ee0 64%, #99d8f6 83%, #ffddbd);
}
.anno-weather-ui .awc-scene[data-wx="overcast"] .awc-sky {
  background: linear-gradient(180deg, #667d99 0%, #8ea2ba 42%, #c2d0df 78%, #dfe8f0 100%);
}
.anno-weather-ui .awc-scene[data-wx="fog"] .awc-sky {
  background: linear-gradient(180deg, #9aa7b5 0%, #bcc7d2 50%, #e3e9ee 100%);
}
.anno-weather-ui .awc-scene[data-wx="drizzle"] .awc-sky {
  background: linear-gradient(180deg, #4f6c8c 0%, #7592b0 48%, #b0c6da 84%, #d3e1ee 100%);
}
.anno-weather-ui .awc-scene[data-wx="rain"] .awc-sky {
  background: linear-gradient(180deg, #2c4463 0%, #466586 46%, #7996b3 80%, #b3c9db 100%);
}
.anno-weather-ui .awc-scene[data-wx="heavy-rain"] .awc-sky {
  background: linear-gradient(180deg, #22334d 0%, #374f6d 46%, #647f9b 80%, #9bb4c9 100%);
}
.anno-weather-ui .awc-scene[data-wx="thunder"] .awc-sky {
  background: linear-gradient(180deg, #1d2640 0%, #344266 48%, #5c7194 82%, #8fa6bf 100%);
}
.anno-weather-ui .awc-scene[data-wx="snow"] .awc-sky {
  background: linear-gradient(180deg, #7893b1 0%, #a6bcd4 52%, #dce8f3 100%);
}
.anno-weather-ui .awc-scene[data-wx="unknown"] .awc-sky {
  background: linear-gradient(180deg, #6f8cab 0%, #9cb8d4 52%, #d6e5f2 100%);
}
.anno-weather-ui .awc-scene[data-night="1"] .awc-sky {
  background: linear-gradient(180deg, #070f29, #18376b 28%, #485f99 45%, #1c406f 67%, #121d3d);
}
.anno-weather-ui .awc-scene[data-night="1"] .awc-sky::after {
  background: radial-gradient(80% 32% at 50% 100%, rgba(92, 130, 182, 0.24) 0%, rgba(92, 130, 182, 0) 72%);
}

/* ---- 星 / 日 / 月 ---- */
.anno-weather-ui .awc-stars {
  opacity: 0;
  transition: opacity 0.4s;
  background-image:
    radial-gradient(circle at 8% 11%, rgba(255, 255, 255, 0.85) 0 1px, transparent 1.6px),
    radial-gradient(circle at 21% 24%, rgba(255, 255, 255, 0.55) 0 1px, transparent 1.6px),
    radial-gradient(circle at 36% 8%, rgba(255, 255, 255, 0.7) 0 1.2px, transparent 1.8px),
    radial-gradient(circle at 52% 18%, rgba(255, 255, 255, 0.5) 0 1px, transparent 1.6px),
    radial-gradient(circle at 67% 9%, rgba(255, 255, 255, 0.8) 0 1.2px, transparent 1.9px),
    radial-gradient(circle at 84% 20%, rgba(255, 255, 255, 0.6) 0 1px, transparent 1.6px),
    radial-gradient(circle at 93% 11%, rgba(255, 255, 255, 0.45) 0 1px, transparent 1.5px),
    radial-gradient(circle at 14% 38%, rgba(255, 255, 255, 0.45) 0 1px, transparent 1.6px),
    radial-gradient(circle at 74% 36%, rgba(255, 255, 255, 0.4) 0 1px, transparent 1.6px),
    radial-gradient(circle at 44% 32%, rgba(255, 255, 255, 0.36) 0 1px, transparent 1.5px);
}
.anno-weather-ui .awc-scene[data-night="1"][data-wx="clear"] .awc-stars,
.anno-weather-ui .awc-scene[data-night="1"][data-wx="partly"] .awc-stars { opacity: 1; }


.anno-weather-ui .awc-sun,
.anno-weather-ui .awc-moon { position: absolute; border-radius: 50%; opacity: 0; transition: opacity 0.4s; }
/* 太阳位置由 NOAA 公式计算（src/weather/sun.ts），modal applyData 写 left/top 百分比。
   南向通用视野下，太阳位置按比例映射到面板背景（南向通用视野）；发光晕柔和不刺眼。 */
.anno-weather-ui .awc-sun {
  left: 50%; top: 18%; width: 300px; height: 300px; margin-left: -150px; margin-top: -150px;
  background: radial-gradient(circle at 50% 50%, rgba(255, 248, 214, 0.85) 0%, rgba(255, 236, 166, 0.52) 16%, rgba(255, 224, 128, 0.26) 32%, rgba(255, 214, 112, 0.11) 50%, rgba(255, 208, 100, 0) 72%);
}
.anno-weather-ui .awc-sun::before {
  content: ""; position: absolute; left: 50%; top: 50%;
  width: 58px; height: 58px; margin: -29px 0 0 -29px;
  border-radius: 50%;
  background: radial-gradient(circle at 45% 40%, #fffffa 0%, #fffde7 64%, #fff4bc 100%);
  box-shadow: 0 0 12px 4px #fff9da, 0 0 42px 18px #ffdf98aa, 0 0 96px 60px #fff7cd47;
}
.anno-weather-ui .awc-scene[data-sun="0"] .awc-sun { display: none; }
.anno-weather-ui .awc-moon {
  right: 56px; top: 87px; width: 120px; height: 120px;
  background: radial-gradient(circle at 50% 50%, rgba(200, 222, 255, 0.3) 0%, rgba(170, 204, 255, 0.1) 45%, rgba(170, 204, 255, 0) 70%);
}
.anno-weather-ui .awc-moon::before {
  content: ""; position: absolute; left: 50%; top: 50%;
  width: 46px; height: 46px; margin: -23px 0 0 -23px;
  border-radius: 50%;
  background: radial-gradient(circle at 38% 34%, #ffffff 0%, #e9f1ff 58%, #c6d8f5 100%);
  -webkit-mask-image: radial-gradient(circle 22px at 72% 29%, transparent 97%, black 103%);
}
.anno-weather-ui .awc-scene[data-night="0"][data-wx="clear"] .awc-sun,
.anno-weather-ui .awc-scene[data-night="0"][data-wx="partly"] .awc-sun { opacity: 1; }
.anno-weather-ui .awc-scene[data-night="1"][data-wx="clear"] .awc-moon,
.anno-weather-ui .awc-scene[data-night="1"][data-wx="partly"] .awc-moon { opacity: 1; }

/* ---- 云（层积云，体积感与远近层次，缓慢平移） ---- */
.anno-weather-ui .awc-clouds { display: none; }
.anno-weather-ui .awc-scene[data-wx="partly"] .awc-clouds,
.anno-weather-ui .awc-scene[data-wx="overcast"] .awc-clouds,
.anno-weather-ui .awc-scene[data-wx="drizzle"] .awc-clouds,
.anno-weather-ui .awc-scene[data-wx="rain"] .awc-clouds,
.anno-weather-ui .awc-scene[data-wx="heavy-rain"] .awc-clouds,
.anno-weather-ui .awc-scene[data-wx="thunder"] .awc-clouds,
.anno-weather-ui .awc-scene[data-wx="snow"] .awc-clouds,
.anno-weather-ui .awc-scene[data-wx="clear"] .awc-clouds { display: block; }
.anno-weather-ui .awc-cloud {
  position: absolute;
  --rim: #fffef7;
  --light: #eaf6ff;
  --shade: #afd0ef;
  --base: #699adb;
  animation: awc-drift 78s ease-in-out infinite alternate;
}
/* 多个遮罩合成连续云缘，前后两层分别受光。仅移动外层。 */
.anno-weather-ui .awc-cloud::before,
.anno-weather-ui .awc-cloud::after {
  content: ""; position: absolute; inset: 0;
  -webkit-mask-image:
    radial-gradient(ellipse 22% 43% at 26% 51%, black 92%, transparent 100%),
    radial-gradient(ellipse 14% 29% at 42% 54%, black 91%, transparent 100%),
    radial-gradient(ellipse 9% 15% at 54% 60%, black 89%, transparent 100%),
    radial-gradient(ellipse 12% 21% at 61% 70%, black 88%, transparent 100%),
    radial-gradient(ellipse 8% 11% at 73% 76%, black 84%, transparent 100%),
    radial-gradient(ellipse 42% 14% at 48% 85%, black 78%, transparent 100%);
  background:
    radial-gradient(ellipse 24% 43% at 20% 57%, var(--shade) 16%, var(--light) 78%, transparent 100%),
    radial-gradient(ellipse 16% 31% at 39% 61%, var(--shade), var(--light) 83%, transparent),
    radial-gradient(ellipse 17% 27% at 59% 79%, var(--shade), var(--light) 85%, transparent),
    linear-gradient(162deg,var(--rim) 53%,var(--light) 67%,var(--shade) 87%,var(--base));
}
.anno-weather-ui .awc-cloud::after {
  inset: 37% 12% -10% -5%;
  background: linear-gradient(172deg,var(--rim) 15%,var(--light) 35%,var(--shade) 68%,var(--base));
}
.anno-weather-ui .awc-cloud { filter: blur(2px); -webkit-mask-image: linear-gradient(black 60%,transparent 100%); }
.anno-weather-ui .awc-cloud--a { top: 118px; left: -135px; width: 438px; height: 214px; }
.anno-weather-ui .awc-cloud--b { top: 212px; right: -168px; width: 490px; height: 156px; animation-duration: 94s; }
.anno-weather-ui .awc-cloud--b::before, .anno-weather-ui .awc-cloud--b::after,
.anno-weather-ui .awc-cloud--d::before, .anno-weather-ui .awc-cloud--d::after { transform: scaleX(-1); }
.anno-weather-ui .awc-cloud--c { top: 256px; left: -160px; width: 614px; height: 182px; animation-duration: 66s; opacity: .68; }
.anno-weather-ui .awc-cloud--d { top: 290px; right: -95px; width: 540px; height: 140px; animation-duration: 108s; opacity: .56; }
.anno-weather-ui .awc-scene[data-wx="clear"] .awc-clouds { opacity: .16; }
.anno-weather-ui .awc-scene[data-wx="overcast"] .awc-clouds,
.anno-weather-ui .awc-scene[data-wx*="rain"] .awc-clouds,
.anno-weather-ui .awc-scene[data-wx="thunder"] .awc-clouds { opacity: .43; }
.anno-weather-ui .awc-scene[data-night="1"] .awc-cloud {
  --rim: #7598c9; --light: #44639a; --shade: #294678; --base: #1c3059; opacity: .68;
}
/* ---- 夜色罩 ---- */
.anno-weather-ui .awc-night { background: rgba(6, 15, 30, 0.12); opacity: 0; transition: opacity 0.4s; }
.anno-weather-ui .awc-scene[data-night="1"] .awc-night { opacity: 1; }

/* ---- 大温度区（放在 .awc-today 内、随 .awu-scroll 一起滚动；不叠在卡片上） ---- */
.anno-weather-ui .awc-hero {
  position: relative;
  flex: 0 0 auto;
  width: 100%;
  padding: 18px 0 22px;
  pointer-events: none;
  z-index: 2;
}
.anno-weather-ui .awc-scene::after {
  content: "";
  position: absolute; inset: 0;
  pointer-events: none;
  background: radial-gradient(ellipse 270px 320px at 50% 253px, rgba(4,44,99,.59), rgba(9,53,113,.39) 49%, transparent 100%);
}
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-scene::after { opacity: .25; }
.anno-weather-ui .awc-hero__stack {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.anno-weather-ui .awc-hero__city {
  order: 1;
  color: white;
  font-size: 20px;
  font-weight: 500;
  line-height: 27px;
  letter-spacing: .5px;
  text-shadow: 0 1px 10px rgba(8, 26, 56, 0.32);
  white-space: nowrap;
}
.anno-weather-ui .awc-hero__temp {
  order: 2;
  position: relative;
  color: #fff;
  font-size: 96px;
  font-weight: 300;
  line-height: 1.02;
  letter-spacing: -.03em;
  text-shadow: 0 4px 28px rgba(10, 32, 70, 0.28);
  font-variant-numeric: tabular-nums;
}
.anno-weather-ui .awc-hero__temp .deg {
  position: absolute; top: .1em; left: 100%; margin-left: .06em;
  font-size: .55em; line-height: 1;
}
.anno-weather-ui .awc-hero__pill {
  order: 3;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 21px;
  font-weight: 500;
  line-height: 28px;
  letter-spacing: 0.6px;
  text-shadow: 0 1px 10px rgba(8, 26, 56, 0.34);
  white-space: nowrap;
}
.anno-weather-ui .awc-hero__range {
  order: 4;
  margin-top: 4px;
  color: #fff;
  font-size: 16px;
  font-weight: 500;
  line-height: 23px;
  word-spacing: 4px;
  letter-spacing: 0.4px;
  text-shadow: 0 1px 8px rgba(8, 26, 56, 0.32);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* ---- 雾 / 雨 / 雪 / 雷电 ---- */
.anno-weather-ui .awc-fog { display: none; }
.anno-weather-ui .awc-scene[data-wx="fog"] .awc-fog {
  display: block;
  background:
    linear-gradient(180deg, rgba(230, 235, 239, 0) 0%, rgba(230, 235, 239, 0.72) 35%, rgba(230, 235, 239, 0.35) 60%, rgba(230, 235, 239, 0) 100%),
    radial-gradient(60% 30% at 20% 55%, rgba(255, 255, 255, 0.55) 0%, rgba(255, 255, 255, 0) 100%),
    radial-gradient(70% 26% at 78% 70%, rgba(255, 255, 255, 0.45) 0%, rgba(255, 255, 255, 0) 100%);
  animation: awc-fogdrift 26s ease-in-out infinite alternate;
}
.anno-weather-ui .awc-rain { display: none; }
.anno-weather-ui .awc-scene[data-wx="drizzle"] .awc-rain,
.anno-weather-ui .awc-scene[data-wx="rain"] .awc-rain,
.anno-weather-ui .awc-scene[data-wx="heavy-rain"] .awc-rain,
.anno-weather-ui .awc-scene[data-wx="thunder"] .awc-rain {
  display: block;
  background-image: repeating-linear-gradient(104deg, rgba(230, 242, 252, 0.48) 0 1px, rgba(230, 242, 252, 0) 1px 12px);
  background-size: 100% 64px;
  animation: awc-rainfall 0.9s linear infinite;
}
.anno-weather-ui .awc-scene[data-wx="drizzle"] .awc-rain { opacity: 0.4; animation-duration: 1.6s; }
.anno-weather-ui .awc-scene[data-wx="heavy-rain"] .awc-rain {
  opacity: 0.8;
  background-image: repeating-linear-gradient(108deg, rgba(230, 242, 252, 0.68) 0 2px, rgba(230, 242, 252, 0) 2px 9px);
  animation-duration: 0.55s;
}
.anno-weather-ui .awc-scene[data-wx="thunder"] .awc-rain {
  opacity: 0.7;
  background-image: repeating-linear-gradient(108deg, rgba(230, 242, 252, 0.62) 0 2px, rgba(230, 242, 252, 0) 2px 10px);
  animation-duration: 0.62s;
}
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
.anno-weather-ui .awc-flash { display: none; background: #fff; opacity: 0; }
.anno-weather-ui .awc-scene[data-wx="thunder"] .awc-flash { display: block; animation: awc-flash 11s linear infinite; }

@keyframes awc-drift {
  from { transform: translateX(-24px); }
  to { transform: translateX(32px); }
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
