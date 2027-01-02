/**
 * 今日页首屏液态玻璃（方案 A 定稿版，2027-01-01 用户拍板）· 不改负责人 ui/ 源文件。
 * ---------------------------------------------------------------------------
 * 结构：天空画布 .awc-scene 作为 .weather-ui 背景层固定铺底（z-index:0，不随滚动移动）；
 *       大字报 .awc-hero 放进 .awc-today 内部、随 .awu-scroll 一起滚动 ——
 *       这样往下滚动时城市/大温度会跟着滚出可视区，不会再从半透明玻璃小卡缝隙里透出来。
 * 布局：城市 + 102px 温度 + 天气现象 + 最高最低 → 预警玻璃条（有才显示）
 *       → 1 张未来 6 小时降水主卡 + 2×2 四张独立玻璃小卡 → 极简下滑提示。
 * 交互：「查看完整预报」跳「未来」标签；提醒卡有官方正文时可点击展开/收起（支持多条全文）；
 *       无跳转页的假箭头隐藏；降水量统一「未来 6 小时」口径。
 * 主题：白天亮玻璃深藏青字；夜间或雨/暴雨/雷雨 data-tone="dark" 切暗玻璃白字（覆盖全部 5 个分页）。
 * 约束：Chromium 108（禁用 color-mix / oklch / CSS 嵌套 / :has()；高度链保持 flex:1 1 0; min-height:0）。
 */

import { SCENE_HERO_MARKUP, withWeatherScene } from "./scene";

/** 和风预警首屏玻璃条（data-show=0 时隐藏；data-level 决定级别色） */
export const WARN_BAR_MARKUP: string =
  `<details class="awc-warnbar" data-show="0" data-level="blue">` +
  `<summary><span class="awc-warnbar__badge">官方预警</span>` +
  `<span class="awc-warnbar__body">` +
  `<span class="awc-warnbar__title">—</span>` +
  `<span class="awc-warnbar__meta">—</span></span>` +
  `<span class="awc-warnbar__action">预警详情 <i class="bi bi-chevron-right" aria-hidden="true"></i></span></summary>` +
  `<p class="awc-warnbar__detail"></p></details>`;

/** 6 根逐小时降水概率柱（柱高与百分比由 applyData 按 view.hours 写入） */
function pbarMarkup(): string {
  let out = "";
  for (let i = 0; i < 6; i += 1) {
    out +=
      `<div class="awc-pbar">` +
      `<span class="awc-pbar__pct"></span>` +
      `<div class="awc-pbar__track"><i class="awc-pbar__fill"></i></div>` +
      `<span class="awc-pbar__h">—</span>` +
      `</div>`;
  }
  return `<div class="awc-pbars" aria-label="未来 6 小时逐小时降水概率">${out}</div>`;
}

/** 降水主玻璃卡（保留 .hero 类名与 awc-main__* 绑定钩子） */
export const MAIN_CARD_MARKUP: string =
  `<section class="hero awc-main" aria-label="未来 6 小时降水">` +
  `<div class="awc-main__head">` +
  `<i class="bi bi-droplet-fill awc-main__ic" aria-hidden="true"></i>` +
  `<span class="awc-main__title">降水</span>` +
  `<span class="awc-main__tag">未来 6 小时</span>` +

  `</div>` +
  `<div class="awc-main__body">` +
  `<div class="awc-main__row">` +
  `<div class="awc-main__big awc-main__big--prob">—</div>` +
  `<div class="awc-main__sub"><b>最高降水概率</b><span class="awc-main__window awc-main__window--precip">—</span></div>` +
  `</div>` +
  pbarMarkup() +
  `</div>` +
  `<p class="awc-main__note awc-main__note--state"></p>` +
  `</section>`;

/** 四项核心指标（四张独立玻璃小卡） */
export const QUADS_MARKUP: string =
  `<section class="awc-quads" aria-label="核心天气指标">` +
  `<div class="awc-quad"><div class="awc-quad__head"><i class="bi bi-thermometer-half awc-quad__ic" aria-hidden="true"></i><span class="k">体感温度</span></div><span class="v awc-main__v--feels">—</span><span class="s awc-main__s--feels"></span></div>` +
  `<div class="awc-quad"><div class="awc-quad__head"><i class="bi bi-wind awc-quad__ic" aria-hidden="true"></i><span class="k">风力</span></div><span class="v awc-main__v--wind">—</span><span class="s awc-main__s--wind">—</span></div>` +
  `<div class="awc-quad"><div class="awc-quad__head"><i class="bi bi-leaf-fill awc-quad__ic" aria-hidden="true"></i><span class="k">空气质量</span></div><span class="v awc-main__v--air">—</span><span class="s awc-main__s--air">—</span></div>` +
  `<div class="awc-quad"><div class="awc-quad__head"><svg class="awc-quad__ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/></svg><span class="k">紫外线</span></div><span class="v awc-main__v--uv">—</span><span class="s awc-main__s--uv"></span></div>` +
  `</section>`;

/** 极简下滑提示（半透小胶囊） */
export const DOCK_MARKUP: string =
  `<div class="awc-dock" aria-hidden="true"><span class="awc-dock__hint"><i class="bi bi-chevron-right" aria-hidden="true"></i>下滑查看更多</span></div>`;

/** 找到 ownerHtml 中第一个 `<section class="hero"` 的整段 */
function findHeroSection(html: string): { start: number; end: number } | null {
  const start = html.indexOf('<section class="hero"');
  if (start < 0) return null;
  const pattern = /<section\b|<\/section>/g;
  pattern.lastIndex = start;
  let depth = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) !== null) {
    if (match[0] === "</section>") {
      depth -= 1;
      if (depth === 0) return { start, end: pattern.lastIndex };
    } else {
      depth += 1;
    }
  }
  return null;
}

/**
 * 首屏注入：
 *   1) 纯天空画布 .awc-scene 插到 <main class="weather-ui"> 之后（固定铺底）；
 *   2) 负责人 .hero 替换为 .awc-today（随滚动的大字报 + 预警条 + 降水主卡 + 四小卡 + 下滑提示）；
 *   3) 提醒卡内注入可展开正文容器与来源标注（本地提示时显示「本地提示」；官方预警留空，来源统一在设置页角落展示）。
 */
export function withFirstScreen(ownerHtml: string): string {
  if (!ownerHtml.includes('<main class="weather-ui"')) return ownerHtml;
  let out = withWeatherScene(ownerHtml);
  out = out.replace(
    '<main class="weather-ui"',
    '<main class="weather-ui" data-tab="0" data-layout="a" data-tone="light" data-night="0"',
  );

  const hero = findHeroSection(out);
  if (hero) {
    const todayMarkup =
      `<div class="awc-today">` +
      SCENE_HERO_MARKUP +
      WARN_BAR_MARKUP +
      MAIN_CARD_MARKUP +
      QUADS_MARKUP +
      DOCK_MARKUP +
      `</div>`;
    out = out.slice(0, hero.start) + todayMarkup + out.slice(hero.end);
  }

  const alertStart = out.indexOf('<section class="alert"');
  if (alertStart >= 0) {
    const alertOpenEnd = out.indexOf(">", alertStart);
    if (alertOpenEnd >= 0) {
      out =
        out.slice(0, alertOpenEnd + 1) +
        `<button type="button" class="awc-alert-toggle" aria-expanded="false" aria-controls="awc-alert-body" aria-label="预警详情"></button><p id="awc-alert-body" class="awc-alert-detail"></p>` +
        `<span class="awc-alert-src"></span>` +
        out.slice(alertOpenEnd + 1);
    }
  }
  return out;
}

export const FIRST_SCREEN_CSS: string = `
/* ==========================================================================
   内置 Bootstrap Icons 字体补充字形（字体文件为官方完整包，仅原 CSS 未声明这两个 class）
   ========================================================================== */
.anno-weather-ui .bi-thermometer-half::before { content: "\\f5cd"; }
.anno-weather-ui .bi-moisture::before { content: "\\f493"; }

/* ==========================================================================
   液态玻璃基础材质（亮玻璃 / 暗玻璃；仅顶层卡片使用 backdrop-filter，嵌套格不重复模糊）
   ========================================================================== */
.anno-weather-ui .topbar {
  flex: 0 0 50px;
  height: 50px;
  margin: 14px 18px 6px;
  padding: 0 5px;
  border-radius: 25px;
  border: 1px solid rgba(255,255,255,.55);
  background: rgba(245,250,255,.77);
  backdrop-filter: blur(18px) saturate(135%);
  box-shadow: 0 4px 16px rgba(20,52,108,.09);
  position: relative;
  z-index: 5;
}
.anno-weather-ui .tabs { height: 42px; }
.anno-weather-ui .tab,
.anno-weather-ui .tab--active,
.anno-weather-ui .tab--future,
.anno-weather-ui .tab--trend,
.anno-weather-ui .tab--air,
.anno-weather-ui .tab--setting {
  flex: 1 1 0;
  width: auto;
  height: 42px;
  padding-left: 0;
  font-size: 16px;
  font-weight: 500;
  gap: 6px;
  border-radius: 20px;
  color: #15335c;
}
.anno-weather-ui .tab .bi { font-size: 16px; }
.anno-weather-ui .tab:not(.tab--active):not(:last-child)::after { display: none; }
.anno-weather-ui .tab--active {
  font-size: 16px;
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.92);
  color: #0758bf;
  font-weight: 600;
  box-shadow: 0 3px 10px rgba(22, 74, 152, 0.14), inset 0 1px 0 rgba(255, 255, 255, 1);
}
.anno-weather-ui .tab--active .bi { font-size: 16px; }

/* 液态玻璃主卡与小卡（亮） */
.anno-weather-ui .weather-ui {
  --ink: #102849;
  --muted: #36516f;
  --accent: #064c9b;
  --rain: linear-gradient(#338cf5, #075ac8);
  --sheet: linear-gradient(135deg, rgba(255,255,255,.84), rgba(234,247,255,.61) 54%, rgba(251,253,255,.74));
  --edge: rgba(255,255,255,.55);
  --depth: inset 0 1px 1px #ffffffab, inset 0 -1px 1px #ffffff38, 0 2px 4px #183c6f08, 0 9px 22px #183c6f14;
  --high: #be5318;
  --low: #1b69cf;
}
.anno-weather-ui .weather-ui[data-tone="dark"] {
  --ink: #f5f9ff;
  --muted: #c3d5ed;
  --accent: #94d4ff;
  --rain: linear-gradient(#90deff, #4d9cff);
  --sheet: linear-gradient(135deg, rgba(51,80,121,.78), rgba(14,33,63,.68) 65%, rgba(24,47,81,.8));
  --edge: rgba(199,226,255,.24);
  --depth: inset 0 1px 1px #ffffff24, inset 0 -1px #bddcff12, 0 6px 20px rgba(0,10,25,.16);
  --high: #ffb37d;
  --low: #79c7ff;
}
.anno-weather-ui .weather-ui :is(button,summary,.awu-scroll):focus-visible {
  outline: 3px solid var(--accent); outline-offset: -3px;
}
.anno-weather-ui .weather-ui .awu-scroll:focus-visible { outline-color: var(--ink); }
.anno-weather-ui .weather-ui :is(.tab--active,.awu-seg__btn--active):focus-visible {
  outline-color: currentColor; outline-offset: -5px;
}
.anno-weather-ui .tab:not(.tab--active):hover { background: rgba(255,255,255,.24); }
.anno-weather-ui .hero.awc-main,
.anno-weather-ui .awc-quad,
.anno-weather-ui .hourly,
.anno-weather-ui .details,
.anno-weather-ui .awu-fact {
  border: 1px solid var(--edge);
  background: var(--sheet);
  backdrop-filter: blur(18px) saturate(130%);
  box-shadow: var(--depth);
  border-radius: 20px;
}

/* 暗色玻璃（夜间 / 降雨 / 雷雨） */
.anno-weather-ui .weather-ui[data-tone="dark"] .topbar {
  border-color: rgba(255, 255, 255, 0.14);
  background: linear-gradient(160deg, rgba(26, 44, 76, 0.5), rgba(18, 32, 58, 0.36));
  box-shadow: 0 10px 26px rgba(4, 12, 28, 0.26), inset 0 1px 0 rgba(255, 255, 255, 0.14);
}
.anno-weather-ui .weather-ui[data-tone="dark"] .tab { color: rgba(226, 236, 252, 0.84); }
.anno-weather-ui .weather-ui[data-tone="dark"] .tab--active {
  background: rgba(255, 255, 255, 0.2);
  color: #fff;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2), inset 0 1px 0 rgba(255, 255, 255, 0.22);
}


/* ==========================================================================
   今日页首屏容器与排版（方案 A：大字报在滚动流里，卡片跟在其下方）
   ========================================================================== */
@media (min-width: 814px) and (min-height: 960px) {
  .anno-weather-ui .awc-today { min-height: min(775px, calc(100vh - 241px)); }
  .anno-weather-ui .awc-today .awc-hero { flex: 1 0 auto; display: grid; place-content: center; }
}
.anno-weather-ui .awc-today {
  display: flex;
  flex-direction: column;
  flex: 0 0 auto;
  margin: 0 18px;
}

/* ---- 首屏官方预警玻璃条 ---- */
.anno-weather-ui .awc-warnbar {
  position: relative;
  flex: 0 0 auto;
  margin: 0 0 12px;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.7);
  background: linear-gradient(135deg, #fffaf1, rgba(255,239,209,.92));
  -webkit-backdrop-filter: blur(18px) saturate(165%);
  backdrop-filter: blur(18px) saturate(165%);
  box-shadow: 0 8px 22px rgba(120, 62, 14, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.92);
}
.anno-weather-ui .awc-warnbar[data-show="0"] { display: none; }
.anno-weather-ui .awc-warnbar summary {
  display: flex; align-items: center; gap: 14px;
  cursor: pointer; padding: 10px 18px; border-radius: inherit; list-style: none;
}
.anno-weather-ui .awc-warnbar__detail {
  margin: 0; padding: 12px 18px 16px; border-top: 1px solid rgba(170,123,55,.35);
  color: #422c16; font-size: 16px; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere;
}
.anno-weather-ui .awc-warnbar__action { color: #643f13; font-size: 14px; font-weight: 600; }
.anno-weather-ui .awc-warnbar__action i { display: inline-block; vertical-align: middle; }
.anno-weather-ui .awc-warnbar[open] .awc-warnbar__action i { transform: rotate(90deg); }
.anno-weather-ui .awc-warnbar__badge {
  flex: none; padding: 5px 10px; border-radius: 9px;
  color: #fff; font-size: 14px; font-weight: 700; background: #1858bf;
}
.anno-weather-ui .awc-warnbar[data-level="unknown"] .awc-warnbar__badge { background: #49566a; color: white; }
.anno-weather-ui .awc-warnbar[data-level="red"] .awc-warnbar__badge { background: #bb1b2c; }
.anno-weather-ui .awc-warnbar[data-level="orange"] .awc-warnbar__badge { background: #ff922e; color: #442000; }
.anno-weather-ui .awc-warnbar[data-level="yellow"] .awc-warnbar__badge { background: #ffda56; color: #422e00; }
.anno-weather-ui .awc-warnbar__body { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1 1 auto; }
.anno-weather-ui .awc-warnbar__title {
  color: #332413; font-size: 16px; font-weight: 600; line-height: 22px; overflow-wrap: anywhere;
}
.anno-weather-ui .awc-warnbar__meta { color: #664826; font-size: 13px; line-height: 18px; }
.anno-weather-ui .awc-warnbar__meta:empty { display: none; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-warnbar {
  background: linear-gradient(135deg, rgba(74,48,25,.94), rgba(52,39,29,.9));
  border-color: rgba(255, 214, 160, 0.28);
}
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-warnbar__detail,
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-warnbar__action,
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-warnbar__title { color: #fff5e8; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-warnbar__meta { color: rgba(255, 228, 196, 0.78); }

/* ---- 降水主卡内部 ---- */
.anno-weather-ui .hero.awc-main {
  display: flex; flex-direction: column;
  height: auto; flex: none; margin: 0; padding: 16px 20px 18px;
  color: var(--ink); border-radius: 22px;
}
.anno-weather-ui .awc-main__head { display: flex; align-items: center; gap: 8px; line-height: 24px; }
.anno-weather-ui .awc-main__ic { color: var(--accent); font-size: 18px; }
.anno-weather-ui .awc-main__title { font-size: 18px; font-weight: 600; }
.anno-weather-ui .awc-main__tag { color: var(--muted); font-size: 15px; }
.anno-weather-ui .awc-main__body {
  display: grid; grid-template-columns: 240px 1fr; gap: 18px; align-items: center; margin-top: 10px;
}
.anno-weather-ui .awc-main__row { display: flex; gap: 14px; align-items: center; }
.anno-weather-ui .awc-main__big { font-variant-numeric: tabular-nums; font-size: 46px; font-weight: 600; letter-spacing: -.03em; line-height: 1; }
.anno-weather-ui .awc-main__sub { display: flex; flex-direction: column; gap: 4px; }
.anno-weather-ui .awc-main__sub b { font-size: 16px; font-weight: 600; }
.anno-weather-ui .awc-main__sub span { color: var(--muted); font-size: 14px; line-height: 20px; }
.anno-weather-ui .awc-pbars {
  display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; font-variant-numeric: tabular-nums;
}
.anno-weather-ui .awc-pbar { position: relative; display: flex; flex-direction: column; align-items: center; gap: 5px; }
.anno-weather-ui .awc-pbar__pct[data-peak="1"] { color: var(--accent); }
.anno-weather-ui .awc-pbar__pct[data-peak="1"]::before {
  content: ""; position: absolute; inset: -6px 2px; border: 1px solid currentColor;
  border-radius: 14px; background: currentColor; opacity: .11; pointer-events: none;
}
.anno-weather-ui .awc-pbar__pct[data-peak="1"] ~ .awc-pbar__h { color: var(--accent); font-weight: 700; }
.anno-weather-ui .awc-pbar__pct { font-size: 15px; font-weight: 600; line-height: 19px; }
.anno-weather-ui .awc-pbar__track {
  display: flex; align-items: flex-end; width: 30px; height: 42px;
  background: rgba(43,103,167,.12); border-radius: 7px; overflow: hidden;
}
.anno-weather-ui .awc-pbar__fill { width: 100%; height: 0; border-radius: 5px; background: var(--rain); }
.anno-weather-ui .awc-pbar__h { color: var(--muted); font-size: 14px; line-height: 19px; }
.anno-weather-ui .awc-main__note { margin: 8px 0 0; color: #75400b; font-size: 14px; line-height: 21px; }
.anno-weather-ui .awc-main__note:empty { display: none; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-pbar__track { background: rgba(255,255,255,.12); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-main__note { color: #ffdc9b; }

.anno-weather-ui .awc-quads {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px; flex: none; margin-top: 12px;
}
.anno-weather-ui .awc-quad {
  display: grid; grid-template-columns: 1fr auto; align-items: center;
  padding: 15px 20px; row-gap: 6px; min-width: 0; color: var(--ink);
}
.anno-weather-ui .awc-quad__head { display: flex; align-items: center; gap: 7px; grid-column: span 2; }
.anno-weather-ui .awc-quad__ic { display: inline-grid; width: 19px; height: 20px; place-items: center; color: var(--accent); font-size: 18px; }
.anno-weather-ui .awc-quad .k { font-size: 16px; font-weight: 500; line-height: 22px; }
.anno-weather-ui .awc-quad .v { font-size: 32px; font-weight: 600; line-height: 40px; font-variant-numeric: tabular-nums; }
.anno-weather-ui .awc-quad .s { color: var(--muted); font-size: 15px; line-height: 22px; text-align: right; }
@media (max-height: 850px) {
  .anno-weather-ui .awc-hero { padding: 4px 0 10px; }
  .anno-weather-ui .awc-hero__temp { font-size: 74px; }
  .anno-weather-ui .awc-hero__range { margin-top: 0; }
  .anno-weather-ui .awc-quad { padding-block: 9px; row-gap: 2px; }
  .anno-weather-ui .hero.awc-main { padding-block: 10px; }
  .anno-weather-ui .awc-pbar__track { height: 30px; }
}

/* ---- 下滑提示 ---- */
.anno-weather-ui .awc-dock {
  display: flex; align-items: center; justify-content: center;
  flex: 0 0 36px; margin: 4px 0;
  background: none; border: 0; box-shadow: none; border-radius: 0;
  -webkit-backdrop-filter: none; backdrop-filter: none;
}
.anno-weather-ui .awc-dock__hint {
  padding: 4px 12px; border-radius: 16px; background: rgba(248,252,255,.68);
  display: inline-flex; align-items: center; gap: 6px; color: var(--ink); font-size: 14px;
}
.anno-weather-ui .awc-dock__hint i { transform: rotate(90deg); }

.anno-weather-ui .weather-ui[data-tone="dark"] .awc-dock__hint {
  background: rgba(6,20,46,.65);
  color: #eef6ff;
}

/* ==========================================================================
   首屏以下卡片统一玻璃皮肤
   注意：负责人原样式给 .alert/.hourly/.details 内部子元素用了绝对定位（top/left），
   展开正文时必须把 .alert 切回普通流布局，否则正文会被绝对定位压住或高度被裁剪。
   ========================================================================== */
.anno-weather-ui .alert {
  position: relative;
  flex: 0 0 auto;
  min-height: 92px;
  margin: 6px 18px 0;
  border-radius: 20px;
  border: 1px solid rgba(255, 255, 255, 0.72);
  background: linear-gradient(145deg, rgba(255, 249, 238, 0.8) 0%, rgba(255, 239, 214, 0.62) 100%);
  -webkit-backdrop-filter: blur(18px) saturate(160%);
  backdrop-filter: blur(18px) saturate(160%);
  box-shadow: 0 10px 26px rgba(110, 70, 20, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.86);
  cursor: default;
  overflow: hidden;
}
.anno-weather-ui .alert__warn { top: 12px; left: 17px; font-size: 26px; width: 28px; height: 30px; }
.anno-weather-ui .alert__title {
  top: 12px; left: 54px; right: 132px; font-size: 17px; line-height: 24px; color: #5b3208; letter-spacing: 0;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.anno-weather-ui .alert__count {
  top: 13px; left: auto; right: 42px; height: 22px; font-size: 12px; padding: 0 9px; border-radius: 11px;
  background: linear-gradient(180deg, #f7a645 0%, #ee8b24 100%); color: #fff; line-height: 22px; white-space: nowrap;
}
.anno-weather-ui .alert__chevron { top: 0; bottom: auto; height: 46px; font-size: 16px; color: #6b5a45; transition: transform 140ms ease; }
.anno-weather-ui .alert[data-expandable="1"] { cursor: pointer; }
.anno-weather-ui .alert[data-expandable="1"]:not(.alert--expanded) { min-height: 50px; }
.anno-weather-ui .alert[data-expandable="1"]:not(.alert--expanded) :is(.alert__text,.alert__rain) { display: none; }
.anno-weather-ui .alert[data-expandable="1"]:not(.alert--expanded) .awc-alert-toggle { height: 100%; }
.anno-weather-ui .awc-alert-toggle { position: absolute; inset: 0 0 auto; width: 100%; height: 90px; z-index: 1; background: transparent; border: none; cursor: pointer; border-radius: inherit; }
.anno-weather-ui .alert[data-expandable="0"] .awc-alert-toggle { display: none; }
.anno-weather-ui .weather-ui .alert[data-expandable="0"] { background: var(--sheet); border-color: var(--edge); }
.anno-weather-ui .weather-ui .alert[data-expandable="0"] :is(.alert__title,.alert__text,.awc-alert-src) { color: var(--ink); }
.anno-weather-ui .alert[data-expandable="0"] .alert__warn { display: none; }
.anno-weather-ui .alert[data-expandable="0"] .alert__title { left: 18px; }
.anno-weather-ui .alert[data-expandable="0"] .alert__count { right: 18px; color: var(--muted); background: none; font-size: 14px; }
.anno-weather-ui .alert[data-expandable="1"] .alert__count { background: #ffb359; color: #422005; }
.anno-weather-ui .alert[data-expandable="0"] .alert__chevron { display: none; }
.anno-weather-ui .alert--expanded .alert__chevron { transform: rotate(90deg); }
.anno-weather-ui .alert__rain { top: 53px; left: 18px; width: 28px; height: 26px; }
.anno-weather-ui .alert__text {
  top: 53px; left: 54px; right: 100px; font-size: 16px; line-height: 23px; letter-spacing: 0;
  color: #2a2c3c; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.anno-weather-ui .awc-alert-src {
  position: absolute; top: 59px; right: 46px; color: #93724d; font-size: 11px; line-height: 14px; pointer-events: none;
}
.anno-weather-ui .alert .awc-alert-src { font-size: 14px; right: 19px; top: 56px; }
.anno-weather-ui .awc-alert-src:empty { display: none; }

/* 展开正文：静态文档流排在卡片底部，不再靠 padding-top 硬顶（彻底避免压住标题/来源小字） */
.anno-weather-ui .awc-alert-detail {
  display: none;
  position: static;
  margin: 0 42px 0 54px;
  padding: 0 0 14px;
  color: #4a3d2c;
  font-size: 16px;
  line-height: 26px;
  white-space: pre-wrap;
  word-break: break-word;
}
/* 展开正文排在静态流底部：padding-top 加在父卡上不影响子元素绝对定位（绝对定位以 padding-box 为基准） */
.anno-weather-ui .alert--expanded {
  display: block;
  height: auto;
  padding-top: 88px;
}
.anno-weather-ui .alert--expanded .awc-alert-detail {
  display: block;
  padding-top: 0;
}

.anno-weather-ui .weather-ui[data-tone="dark"] .alert {
  background: linear-gradient(145deg, rgba(58, 48, 44, 0.54) 0%, rgba(36, 38, 56, 0.44) 100%);
  border-color: rgba(255, 220, 175, 0.24);
}
.anno-weather-ui .weather-ui[data-tone="dark"] .alert__title { color: #ffe3bd; }
.anno-weather-ui .weather-ui[data-tone="dark"] .alert__text { color: rgba(248, 236, 222, 0.94); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-alert-detail { color: rgba(238, 224, 208, 0.88); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-alert-src { color: rgba(235, 208, 170, 0.78); }
.anno-weather-ui .weather-ui[data-tone="dark"] .alert__chevron { color: rgba(255, 228, 196, 0.8); }

/* 未来 6 小时 / 更多详情 */

.anno-weather-ui .hourly__title,
.anno-weather-ui .details__title { font-size: 17px; font-weight: 600; color: #1f3358; }
.anno-weather-ui .hourly .hour .hour__label { top: 50px; transform: none; }
.anno-weather-ui .hourly .hour .hour__temp { top: 114px; transform: none; font-size: 23px; }
.anno-weather-ui .hourly .hour .hour__icon { top: 73px; height: 39px; align-items: center; transform: none; }
.anno-weather-ui .hourly .hour .hour__icon svg { max-height: 38px; }
.anno-weather-ui .weather-ui[data-tone="light"] .hourly { background: linear-gradient(135deg,#ffffffed,#eff8ffd9); }
.anno-weather-ui .hourly__chart path:first-of-type { fill: var(--low); opacity: .12; }
.anno-weather-ui .hourly__chart path:last-of-type { stroke: var(--low); }
.anno-weather-ui .hourly__chart circle { fill: var(--low); }
.anno-weather-ui .hourly__link { color: var(--accent); font-size: 15px; min-height: 40px; padding: 0 6px; cursor: pointer; background: none; border: 0; }
.anno-weather-ui .details { flex-basis: 248px; }
.anno-weather-ui .details__grid { left: 12px; right: 12px; width: auto; gap: 12px; grid-auto-rows: 85px; }
.anno-weather-ui .detail-tile__icon { transform: scale(.82); }
.anno-weather-ui .detail-tile__body { transform: none; }
.anno-weather-ui .detail-tile {
  padding: 0 12px;
  gap: 9px;
  background: rgba(255, 255, 255, 0.52);
  border: 1px solid rgba(255, 255, 255, 0.62);
  border-radius: 13px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.6);
}
.anno-weather-ui .detail-tile__chev { display: none; }
.anno-weather-ui .detail-tile__title { color: #243a60; font-size: 18px; font-weight: 600; }
.anno-weather-ui .detail-tile__sub { color: #36516f; font-size: 16px; }
.anno-weather-ui .weather-ui[data-tone="dark"] .hourly__title,
.anno-weather-ui .weather-ui[data-tone="dark"] .details__title,
.anno-weather-ui .weather-ui[data-tone="dark"] .detail-tile__title { color: #eef4ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .detail-tile__sub { color: rgba(206, 222, 248, 0.86); }
.anno-weather-ui .weather-ui[data-tone="dark"] .detail-tile {
  background: rgba(255, 255, 255, 0.08); border-color: rgba(255, 255, 255, 0.12); box-shadow: none;
}
.anno-weather-ui .weather-ui[data-tone="dark"] .hourly__link { color: #8cc4ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .hourly__clock { color: #bfe0ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .hour__label,
.anno-weather-ui .weather-ui[data-tone="dark"] .hour__temp { color: #eef4ff; }

.anno-weather-ui .weather-ui[data-tone="dark"] .details__icon { color: #bfe0ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .hourly__chart g line { stroke: rgba(255, 255, 255, 0.12); }

/* 今日客观指标条 */
.anno-weather-ui .awu-facts { margin: 12px 18px 14px; gap: 10px; }
.anno-weather-ui .awu-fact { padding: 14px 20px; }
.anno-weather-ui .awu-fact__label, .anno-weather-ui .awu-fact__sub { color: var(--muted); font-size: 15px; }
.anno-weather-ui .awu-fact__value { color: var(--ink); font-size: 24px; font-weight: 600; }

/* 底部来源条：浮空玻璃条 */
.anno-weather-ui .weather-ui > .footer-cap { flex: 0 0 6px; background: transparent; position: relative; z-index: 5; }
.anno-weather-ui .weather-ui > .footer {
  position: relative; z-index: 5;
  flex: 0 0 38px; height: 38px;
  margin: 0 18px 10px; padding: 0 16px;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.58);
  background: rgba(250,253,255,.73);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  backdrop-filter: blur(16px) saturate(160%);
  box-shadow: 0 4px 14px rgba(22, 54, 112, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.7);
  font-size: 12px;
}
.anno-weather-ui .footer__item { font-size: 14px; color: var(--muted); }
.anno-weather-ui .footer__info { color: var(--muted); }
.anno-weather-ui .weather-ui[data-tone="dark"] .footer {
  border-color: rgba(255, 255, 255, 0.13);
  background: rgba(20, 36, 64, 0.42);
}
.anno-weather-ui .weather-ui[data-tone="dark"] .footer__item,
.anno-weather-ui .weather-ui[data-tone="dark"] .footer__info { color: rgba(212, 226, 248, 0.84); }

/* ==========================================================================
   其余 4 个分页（未来 / 趋势 / 空气 / 设置）：统一玻璃皮肤 + 完整暗色主题文字适配
   ========================================================================== */
.anno-weather-ui .awu-card {
  flex: 0 0 auto;
  border-radius: 20px;
  border: 1px solid rgba(255, 255, 255, 0.82);
  background: rgba(253, 254, 254, 0.88);
  box-shadow: 0 8px 22px rgba(22, 54, 112, 0.07), inset 0 1px 0 rgba(255, 255, 255, 0.85);
}
.anno-weather-ui .awu-page { background: transparent; }
.anno-weather-ui .awu-page { margin-bottom: 14px; }
.anno-weather-ui .awu-page[data-page="setting"] { flex: none; min-height: 736px; }
.anno-weather-ui .awu-setting .awu-card { flex: none; }
.anno-weather-ui .awu-setting .awu-setting__value { white-space: normal; overflow-wrap: anywhere; text-align: right; }
.anno-weather-ui .awu-setting .awu-setting__row { flex: none; }
.anno-weather-ui .awu-setting .awu-setting__row--plain { min-height: 56px; }
.anno-weather-ui .awu-setting .awu-seg { width: 280px; }
.anno-weather-ui .awu-setting .awu-seg__btn { flex: 1 1 0; padding: 0; }
.anno-weather-ui .awu-future > .awu-card { flex: 1 1 auto; }
.anno-weather-ui .awu-trend > .awu-card { flex: 1 1 0; }
.anno-weather-ui .awu-air { flex: 1 1 auto; }
.anno-weather-ui .awu-air__hero { flex: 0 0 212px; }
.anno-weather-ui .awu-air__pollutants { flex: 1 1 auto; }
.anno-weather-ui .awu-day { flex: 1 1 0; border-top-color: #eef2fa; }
.anno-weather-ui .awu-day--today { background: rgba(227, 240, 255, 0.7); }

.anno-weather-ui .weather-ui[data-tone="dark"] .awu-card {
  border-color: rgba(255, 255, 255, 0.13);
  background: rgba(24, 42, 74, 0.58);
  box-shadow: 0 10px 26px rgba(4, 12, 28, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.1);
}
/* 卡片标题 / 副标题 / 正文 */
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-card__title,
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-empty__title { color: #eef4ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-card__bi,
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-card__svg,
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-card__meta,
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-empty__desc,
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-chart-empty,
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-legend,
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-setting__note,
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-air__note { color: rgba(204, 220, 246, 0.85); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-card__bi--grad {
  -webkit-text-fill-color: #7ee089;
  color: #7ee089;
  background-image: none;
}

/* 未来页暗色 */
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day { border-top-color: rgba(255, 255, 255, 0.1); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day:first-child { border-top-color: transparent; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day--today {
  background: rgba(80, 150, 255, 0.16);
}
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day__tag {
  background: transparent; color: rgba(220, 235, 255, 0.92);
}
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day--today .awu-day__tag {
  background: #105ecb; color: #fff;
}
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day__md { color: #dce9ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day--today .awu-day__md { color: #8cc4ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day__desc { color: #eef4ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day__rain,
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day__min { color: rgba(204, 220, 246, 0.85); }

.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day__max { color: #fff; }

/* 趋势页暗色（SVG 内联 fill/stroke 属性由 CSS 覆盖） */
.anno-weather-ui .awu-chart__svg line { stroke: rgba(80,113,152,.19); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-chart__svg line { stroke: rgba(255,255,255,.15); }
.anno-weather-ui .awu-chart__svg text { fill: var(--muted); font-variant-numeric: tabular-nums; }
.anno-weather-ui .awu-chart__svg .awu-bar-labels text,
.anno-weather-ui .awu-chart__svg .awu-line-labels text { fill: var(--ink); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-chart__svg circle { stroke: #1a2f52; }

/* 空气页暗色 */
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-air__label { color: rgba(204, 220, 246, 0.88); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-air__value { color: #fff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-air__primary-label { color: rgba(204, 220, 246, 0.8); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-air__primary-value { color: #fff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-air__ticks { color: rgba(204, 220, 246, 0.75); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-air__marker { background: #fff; box-shadow: 0 0 0 2.5px #1a2f52; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-pollutant {
  background: transparent;
  border-color: rgba(255, 255, 255, 0.12);
  box-shadow: none;
}
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-pollutant__name { color: rgba(204, 220, 246, 0.86); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-pollutant__value { color: #fff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-pollutant__value--none { color: rgba(204, 220, 246, 0.55); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-pollutant__caption { color: rgba(204, 220, 246, 0.7); }

/* 设置页暗色 + 来源区 */
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-setting__name,
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-setting__value { color: #eef4ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-setting__desc { color: rgba(204, 220, 246, 0.8); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-setting__row { border-top-color: rgba(255, 255, 255, 0.1); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-setting__row:first-child { border-top-color: transparent; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-seg { background: rgba(255, 255, 255, 0.08); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-seg__btn { color: rgba(214, 228, 250, 0.88); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-seg__btn--active { color: #fff; }

.anno-weather-ui .awu-setting__attribution {
  margin: 0;
  padding: 0 24px;
  color: var(--muted);
  font-size: 14px;
  line-height: 21px;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.anno-weather-ui .awu-setting__attribution:empty { display: none; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-setting__attribution { color: rgba(204, 220, 246, 0.72); }
.anno-weather-ui .awu-attribution-src { color: inherit; }
`;
