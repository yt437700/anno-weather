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
  `<div class="awc-warnbar" data-show="0" data-level="blue" role="status">` +
  `<span class="awc-warnbar__badge">官方预警</span>` +
  `<div class="awc-warnbar__body">` +
  `<span class="awc-warnbar__title">—</span>` +
  `<span class="awc-warnbar__meta">—</span>` +
  `</div>` +
  `</div>`;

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
  `<span class="awc-main__sum awc-main__sum--precip">预计降水量 —</span>` +
  `</div>` +
  `<div class="awc-main__body">` +
  `<div class="awc-main__row">` +
  `<div class="awc-main__big awc-main__big--prob" aria-label="未来 6 小时降水概率最高 —">—</div>` +
  `<div class="awc-main__sub"><b>最高降水概率</b><span class="awc-main__window awc-main__window--precip">—</span></div>` +
  `</div>` +
  pbarMarkup() +
  `</div>` +
  `<p class="awc-main__note awc-main__note--state"></p>` +
  `</section>`;

/** 四项核心指标（四张独立玻璃小卡；图标仅用内置 Bootstrap Icons 字体里确实存在的字形） */
export const QUADS_MARKUP: string =
  `<section class="awc-quads" aria-label="核心天气指标">` +
  `<div class="awc-quad"><div class="awc-quad__head"><i class="bi bi-thermometer-half awc-quad__ic" aria-hidden="true"></i><span class="k">体感温度</span></div><span class="v awc-main__v--feels">—</span><span class="s awc-main__s--feels">实际 —</span></div>` +
  `<div class="awc-quad"><div class="awc-quad__head"><i class="bi bi-wind awc-quad__ic" aria-hidden="true"></i><span class="k">风力</span></div><span class="v awc-main__v--wind">—</span><span class="s awc-main__s--wind">—</span></div>` +
  `<div class="awc-quad"><div class="awc-quad__head"><i class="bi bi-leaf-fill awc-quad__ic" aria-hidden="true"></i><span class="k">空气质量</span></div><span class="v awc-main__v--air">—</span><span class="s awc-main__s--air">—</span></div>` +
  `<div class="awc-quad"><div class="awc-quad__head"><i class="bi bi-moisture awc-quad__ic" aria-hidden="true"></i><span class="k">湿度</span></div><span class="v awc-main__v--humidity">—</span><span class="s awc-main__s--humidity">相对湿度</span></div>` +
  `</section>`;

/** 极简下滑提示（半透小胶囊） */
export const DOCK_MARKUP: string =
  `<div class="awc-dock" aria-hidden="true"><span class="awc-dock__hint">⌄ 下滑查看更多</span></div>`;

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
        `<p class="awc-alert-detail"></p>` +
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
  margin: 12px 16px 6px;
  padding: 0 5px;
  border-radius: 25px;
  border: 1px solid rgba(255, 255, 255, 0.66);
  background: linear-gradient(160deg, rgba(255, 255, 255, 0.6), rgba(255, 255, 255, 0.46));
  -webkit-backdrop-filter: blur(18px) saturate(165%);
  backdrop-filter: blur(18px) saturate(165%);
  box-shadow: 0 8px 24px rgba(20, 52, 108, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.8);
  position: relative;
  z-index: 5;
}
.anno-weather-ui .tabs { height: 40px; }
.anno-weather-ui .tab,
.anno-weather-ui .tab--active,
.anno-weather-ui .tab--future,
.anno-weather-ui .tab--trend,
.anno-weather-ui .tab--air,
.anno-weather-ui .tab--setting {
  flex: 1 1 0;
  width: auto;
  height: 40px;
  padding-left: 0;
  font-size: 15px;
  font-weight: 500;
  gap: 6px;
  border-radius: 20px;
  color: #243f6c;
}
.anno-weather-ui .tab .bi { font-size: 15px; }
.anno-weather-ui .tab:not(.tab--active):not(:last-child)::after { display: none; }
.anno-weather-ui .tab--active {
  font-size: 15px;
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.92);
  color: #1665d8;
  font-weight: 600;
  box-shadow: 0 3px 10px rgba(22, 74, 152, 0.14), inset 0 1px 0 rgba(255, 255, 255, 1);
}
.anno-weather-ui .tab--active .bi { font-size: 16px; }

/* 液态玻璃主卡与小卡（亮） */
.anno-weather-ui .hero.awc-main,
.anno-weather-ui .awc-quad {
  border: 1px solid rgba(255, 255, 255, 0.68);
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.58) 0%, rgba(255, 255, 255, 0.34) 100%);
  -webkit-backdrop-filter: blur(20px) saturate(170%);
  backdrop-filter: blur(20px) saturate(170%);
  box-shadow: 0 12px 30px rgba(22, 54, 112, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.88);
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
.anno-weather-ui .weather-ui[data-tone="dark"] .hero.awc-main,
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-quad {
  border-color: rgba(255, 255, 255, 0.16);
  background: linear-gradient(150deg, rgba(34, 56, 94, 0.5) 0%, rgba(18, 32, 58, 0.36) 100%);
  -webkit-backdrop-filter: blur(20px) saturate(155%);
  backdrop-filter: blur(20px) saturate(155%);
  box-shadow: 0 14px 34px rgba(5, 14, 32, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.2);
}

/* ==========================================================================
   今日页首屏容器与排版（方案 A：大字报在滚动流里，卡片跟在其下方）
   ========================================================================== */
.anno-weather-ui .awc-today {
  display: flex;
  flex-direction: column;
  flex: 0 0 auto;
  margin: 0 18px;
}

/* ---- 首屏官方预警玻璃条 ---- */
.anno-weather-ui .awc-warnbar {
  display: flex; align-items: center; gap: 10px;
  flex: 0 0 auto;
  margin: 0 0 10px;
  padding: 9px 13px;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.7);
  background: linear-gradient(135deg, rgba(255, 252, 246, 0.86), rgba(255, 244, 228, 0.7));
  -webkit-backdrop-filter: blur(18px) saturate(165%);
  backdrop-filter: blur(18px) saturate(165%);
  box-shadow: 0 8px 22px rgba(120, 62, 14, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.92);
}
.anno-weather-ui .awc-warnbar[data-show="0"] { display: none; }
.anno-weather-ui .awc-warnbar__badge {
  flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center;
  height: 24px; padding: 0 9px; border-radius: 8px;
  color: #fff; font-size: 12px; font-weight: 700; letter-spacing: 0.3px;
  background: #2f6fe4;
}
.anno-weather-ui .awc-warnbar[data-level="red"] .awc-warnbar__badge { background: #dc3038; }
.anno-weather-ui .awc-warnbar[data-level="orange"] .awc-warnbar__badge { background: #ee7a18; }
.anno-weather-ui .awc-warnbar[data-level="yellow"] .awc-warnbar__badge { background: #d99b08; color: #fff; }
.anno-weather-ui .awc-warnbar__body { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1 1 auto; }
.anno-weather-ui .awc-warnbar__title {
  overflow: hidden; color: #2b2118; font-size: 14px; font-weight: 600; line-height: 19px;
  text-overflow: ellipsis; white-space: nowrap;
}
.anno-weather-ui .awc-warnbar__meta { color: #7a634c; font-size: 11.5px; line-height: 15px; }
.anno-weather-ui .awc-warnbar__meta:empty { display: none; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-warnbar {
  background: linear-gradient(135deg, rgba(66, 48, 34, 0.68), rgba(46, 36, 30, 0.56));
  border-color: rgba(255, 214, 160, 0.28);
}
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-warnbar__title { color: #fff5e8; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-warnbar__meta { color: rgba(255, 228, 196, 0.78); }

/* ---- 降水主卡内部 ---- */
.anno-weather-ui .hero.awc-main {
  display: flex; flex-direction: column;
  margin: 0; padding: 15px 18px 13px;
  border-radius: 22px;
  min-height: 0;
}
.anno-weather-ui .awc-main__head { display: flex; align-items: center; gap: 7px; color: #4a5f82; font-size: 13px; line-height: 20px; }
.anno-weather-ui .awc-main__ic { color: #2380ee; font-size: 14px; }
.anno-weather-ui .awc-main__title { font-weight: 600; color: #263b60; }
.anno-weather-ui .awc-main__tag {
  display: inline-flex; align-items: center; height: 20px; padding: 0 8px; margin-left: 2px;
  border-radius: 999px; background: rgba(40, 120, 235, 0.1); color: #2465c4; font-size: 11px; font-weight: 600;
}
.anno-weather-ui .awc-main__sum {
  margin-left: auto; white-space: nowrap; color: #3d5378; font-size: 12.5px; font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.anno-weather-ui .awc-main__body { display: flex; align-items: center; justify-content: space-between; gap: 18px; margin-top: 8px; }
.anno-weather-ui .awc-main__row { display: flex; align-items: center; gap: 14px; flex: 0 0 auto; }
.anno-weather-ui .awc-main__big {
  color: #132242; font-size: 44px; font-weight: 650; letter-spacing: -1.5px; line-height: 1;
  font-variant-numeric: tabular-nums; white-space: nowrap;
}
.anno-weather-ui .awc-main__sub { display: flex; flex-direction: column; gap: 2px; }
.anno-weather-ui .awc-main__sub b { color: #1f3358; font-size: 13px; font-weight: 600; line-height: 18px; white-space: nowrap; }
.anno-weather-ui .awc-main__sub span { color: #576d92; font-size: 11.5px; line-height: 16px; white-space: nowrap; }
.anno-weather-ui .awc-pbars {
  display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px;
  flex: 1 1 auto; max-width: 420px;
}
.anno-weather-ui .awc-pbar { display: flex; flex-direction: column; align-items: center; gap: 3px; min-width: 0; }
.anno-weather-ui .awc-pbar__pct { color: #3e5f92; font-size: 10.5px; font-weight: 600; line-height: 13px; font-variant-numeric: tabular-nums; }
.anno-weather-ui .awc-pbar__track {
  display: flex; align-items: flex-end; width: 100%; max-width: 26px; height: 36px;
  border-radius: 6px; background: rgba(255, 255, 255, 0.46); overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.5);
}
.anno-weather-ui .awc-pbar__fill {
  display: block; width: 100%; height: 0%;
  border-radius: 5px;
  background: linear-gradient(180deg, #58b4ff 0%, #1e7cf2 100%);
}
.anno-weather-ui .awc-pbar__h { color: #5b6f93; font-size: 11px; line-height: 14px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.anno-weather-ui .awc-main__note { margin: 6px 0 0; color: #8a5b1e; font-size: 12px; line-height: 16px; }
.anno-weather-ui .awc-main__note:empty { display: none; }

.anno-weather-ui .weather-ui[data-tone="dark"] .awc-main__head { color: rgba(214, 228, 250, 0.85); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-main__title { color: #eef4ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-main__ic { color: #7cc2ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-main__tag { background: rgba(110, 180, 255, 0.2); color: #bfe0ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-main__sum { color: rgba(222, 234, 252, 0.88); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-main__big { color: #fff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-main__sub b { color: #f0f5ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-main__sub span,
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-pbar__h { color: rgba(204, 220, 246, 0.8); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-pbar__pct { color: rgba(226, 238, 255, 0.9); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-pbar__track { background: rgba(255, 255, 255, 0.1); border-color: rgba(255, 255, 255, 0.14); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-main__note { color: #ffd28a; }

/* ---- 四指标小卡 ---- */
.anno-weather-ui .awc-quads {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  flex: 0 0 auto;
  margin-top: 12px;
}
.anno-weather-ui .awc-quad {
  display: flex; flex-direction: column; gap: 4px;
  padding: 12px 14px 11px; border-radius: 20px; min-width: 0;
}
.anno-weather-ui .awc-quad__head { display: flex; align-items: center; gap: 5px; }
.anno-weather-ui .awc-quad__ic { color: #2b7ce6; font-size: 13px; }
.anno-weather-ui .awc-quad .k { color: #52688d; font-size: 12px; font-weight: 500; line-height: 17px; white-space: nowrap; }
.anno-weather-ui .awc-quad .v {
  color: #132242; font-size: 25px; font-weight: 650; letter-spacing: -0.5px; line-height: 30px;
  white-space: nowrap; font-variant-numeric: tabular-nums;
}
.anno-weather-ui .awc-quad .s {
  overflow: hidden; color: #5b6f93; font-size: 11.5px; line-height: 16px;
  text-overflow: ellipsis; white-space: nowrap;
}
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-quad .k,
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-quad .s { color: rgba(204, 220, 246, 0.82); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-quad .v { color: #fff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-quad__ic { color: #7cc2ff; }

/* ---- 下滑提示 ---- */
.anno-weather-ui .awc-dock {
  display: flex; align-items: center; justify-content: center;
  flex: 0 0 28px; height: 28px; margin: 2px 0 4px; padding: 0;
  background: none; border: 0; box-shadow: none; border-radius: 0;
  -webkit-backdrop-filter: none; backdrop-filter: none;
}
.anno-weather-ui .awc-dock__hint {
  display: inline-flex; align-items: center; height: 24px; padding: 0 12px; border-radius: 999px;
  color: #265287; font-size: 12px; font-weight: 600; letter-spacing: 0.4px;
  background: rgba(255, 255, 255, 0.42); border: 1px solid rgba(255, 255, 255, 0.58);
}
.anno-weather-ui .weather-ui[data-tone="dark"] .awc-dock__hint {
  color: rgba(230, 240, 255, 0.92); background: rgba(18, 36, 66, 0.36); border-color: rgba(255, 255, 255, 0.16);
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
.anno-weather-ui .alert[data-expandable="0"] .alert__chevron { display: none; }
.anno-weather-ui .alert--expanded .alert__chevron { transform: rotate(90deg); }
.anno-weather-ui .alert__rain { top: 53px; left: 18px; width: 28px; height: 26px; }
.anno-weather-ui .alert__text {
  top: 53px; left: 54px; right: 100px; font-size: 15px; line-height: 23px; letter-spacing: 0;
  color: #2a2c3c; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.anno-weather-ui .awc-alert-src {
  position: absolute; top: 59px; right: 46px; color: #93724d; font-size: 11px; line-height: 14px; pointer-events: none;
}
.anno-weather-ui .awc-alert-src:empty { display: none; }

/* 展开正文：静态文档流排在卡片底部，不再靠 padding-top 硬顶（彻底避免压住标题/来源小字） */
.anno-weather-ui .awc-alert-detail {
  display: none;
  position: static;
  margin: 0 42px 0 54px;
  padding: 0 0 14px;
  color: #4a3d2c;
  font-size: 13.5px;
  line-height: 21px;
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
.anno-weather-ui .hourly,
.anno-weather-ui .details {
  border-radius: 20px;
  border: 1px solid rgba(255, 255, 255, 0.66);
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.54) 0%, rgba(255, 255, 255, 0.34) 100%);
  -webkit-backdrop-filter: blur(18px) saturate(165%);
  backdrop-filter: blur(18px) saturate(165%);
  box-shadow: 0 10px 26px rgba(22, 54, 112, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.84);
}
.anno-weather-ui .weather-ui[data-tone="dark"] .hourly,
.anno-weather-ui .weather-ui[data-tone="dark"] .details {
  border-color: rgba(255, 255, 255, 0.14);
  background: linear-gradient(150deg, rgba(34, 56, 94, 0.48) 0%, rgba(18, 32, 58, 0.34) 100%);
  box-shadow: 0 12px 28px rgba(5, 14, 32, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.16);
}
.anno-weather-ui .hourly__title,
.anno-weather-ui .details__title { font-size: 17px; font-weight: 600; color: #1f3358; }
.anno-weather-ui .hourly__link { color: #2b6fd6; font-size: 13px; cursor: pointer; background: none; border: 0; }
.anno-weather-ui .detail-tile {
  background: rgba(255, 255, 255, 0.42);
  border: 1px solid rgba(255, 255, 255, 0.62);
  border-radius: 13px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.6);
}
.anno-weather-ui .detail-tile__chev { display: none; }
.anno-weather-ui .detail-tile__title { color: #243a60; }
.anno-weather-ui .detail-tile__sub { color: #4f6386; }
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
.anno-weather-ui .weather-ui[data-tone="dark"] .hour__temp--rain { color: #8cc8ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .details__icon { color: #bfe0ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .hourly__chart g line { stroke: rgba(255, 255, 255, 0.12); }

/* 今日客观指标条 */
.anno-weather-ui .awu-facts { margin: 12px 18px 14px; gap: 10px; }
.anno-weather-ui .awu-fact {
  border-radius: 18px;
  border: 1px solid rgba(255, 255, 255, 0.62);
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.52), rgba(255, 255, 255, 0.34));
  -webkit-backdrop-filter: blur(18px) saturate(165%);
  backdrop-filter: blur(18px) saturate(165%);
  box-shadow: 0 8px 22px rgba(22, 54, 112, 0.09), inset 0 1px 0 rgba(255, 255, 255, 0.8);
}
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-fact {
  border-color: rgba(255, 255, 255, 0.14);
  background: rgba(26, 44, 76, 0.44);
}
.anno-weather-ui .awu-fact__label { color: #52688d; font-size: 13px; }
.anno-weather-ui .awu-fact__value { color: #132242; font-size: 21px; font-weight: 650; }
.anno-weather-ui .awu-fact__sub { color: #5b6f93; font-size: 12px; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-fact__label,
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-fact__sub { color: rgba(204, 220, 246, 0.82); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-fact__value { color: #fff; }

/* 底部来源条：浮空玻璃条 */
.anno-weather-ui .weather-ui > .footer-cap { flex: 0 0 6px; background: transparent; position: relative; z-index: 5; }
.anno-weather-ui .weather-ui > .footer {
  position: relative; z-index: 5;
  flex: 0 0 38px; height: 38px;
  margin: 0 18px 10px; padding: 0 16px;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.58);
  background: rgba(255, 255, 255, 0.36);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  backdrop-filter: blur(16px) saturate(160%);
  box-shadow: 0 4px 14px rgba(22, 54, 112, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.7);
  font-size: 12px;
}
.anno-weather-ui .footer__item { font-size: 12px; color: #4f6488; }
.anno-weather-ui .footer__info { color: #617294; }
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
  background: rgba(120, 170, 255, 0.16); color: rgba(220, 235, 255, 0.92);
}
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day--today .awu-day__tag {
  background: #2c7af5; color: #fff;
}
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day__md { color: #dce9ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day--today .awu-day__md { color: #8cc4ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day__desc { color: #eef4ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day__rain,
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day__min { color: rgba(204, 220, 246, 0.85); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day__slash { color: rgba(204, 220, 246, 0.4); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-day__max { color: #fff; }

/* 趋势页暗色（SVG 内联 fill/stroke 属性由 CSS 覆盖） */
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-chart__svg line { stroke: rgba(255, 255, 255, 0.14); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-chart__svg text[fill="#1c2b4d"] { fill: #eef4ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-chart__svg text[fill="#6b7b9a"],
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-chart__svg .awu-axis-ticks text { fill: rgba(204, 220, 246, 0.82); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-chart__svg .awu-bar-labels text,
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-chart__svg .awu-line-labels text { fill: #eef4ff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-chart__svg circle { stroke: #1a2f52; }

/* 空气页暗色 */
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-air__label { color: rgba(204, 220, 246, 0.88); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-air__value { color: #fff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-air__primary-label { color: rgba(204, 220, 246, 0.8); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-air__primary-value { color: #fff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-air__ticks { color: rgba(204, 220, 246, 0.75); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-air__marker { background: #fff; box-shadow: 0 0 0 2.5px #1a2f52; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-pollutant {
  background: rgba(255, 255, 255, 0.07);
  border-color: rgba(255, 255, 255, 0.12);
  box-shadow: none;
}
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-pollutant__name { color: rgba(204, 220, 246, 0.86); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-pollutant__value { color: #fff; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-pollutant__value--none { color: rgba(204, 220, 246, 0.55); }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-pollutant__unit { color: rgba(204, 220, 246, 0.7); }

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
  padding: 0 8px;
  color: #64748b;
  font-size: 11.5px;
  line-height: 17px;
  word-break: break-all;
  white-space: pre-wrap;
}
.anno-weather-ui .awu-setting__attribution:empty { display: none; }
.anno-weather-ui .weather-ui[data-tone="dark"] .awu-setting__attribution { color: rgba(204, 220, 246, 0.72); }
.anno-weather-ui .awu-attribution-src { color: inherit; }
`;
