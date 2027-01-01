/**
 * 今日页首屏 v2（Liquid Glass 亮系蓝白）· 插件侧扩展，不改负责人 ui/ 源文件。
 * ---------------------------------------------------------------------------
 * 首屏只有三样（docs/17 用户裁决）：
 *   1) 校园情景（.awc-scene，含左上大字报——见 scene.ts）；
 *   2) 一张主卡（Liquid Glass）：降水概率最高 + 预计降水量，下排四格 =
 *      体感温度 / 风力 / 空气质量 / 湿度；
 *   3) 底边 Liquid Glass 玻璃条：只放「↓ 下滑查看更多」。
 * 其余卡片（预警 / 未来 6 小时 / 更多详情 / 今日客观指标 / 页脚）保持负责人原样，
 * 排在首屏之下交给使用者下滑（不合并、不删除、不新增分页）。
 *
 * 实现方式（与 pages.ts / facts.ts 相同的注入期字符串手术 + `.awc-*` 作用域 CSS）：
 *   - 负责人 HTML 里的 `<section class="hero">` 原地替换为 `.hero.awc-main` 主卡，
 *     保留 `.hero` 类名以继续参与「今日页 section 的显隐切换」；
 *   - 在它后面插入 `.awc-dock` 底边玻璃条；
 *   - 所有字段只陈述客观事实（数值 / 等级 / 国标名），不出现任何行动结论。
 */

import { withWeatherScene } from "./scene";

/** 首屏主卡（Liquid Glass）：唯一一张主卡，承载降水与四项核心客观指标 */
export const MAIN_CARD_MARKUP: string =
  `<section class="hero awc-main" aria-label="主要天气">` +
  `<div class="awc-main__head">` +
  `<i class="bi bi-droplet-fill awc-main__ic" aria-hidden="true"></i>` +
  `<span class="awc-main__title">降水</span>` +
  `<span class="awc-main__sum awc-main__sum--precip">预计降水量 —</span>` +
  `</div>` +
  `<div class="awc-main__row">` +
  `<div class="awc-main__big awc-main__big--prob" aria-label="未来 6 小时降水概率最高 —">—</div>` +
  `<div class="awc-main__sub"><b>降水概率最高</b><span>未来 6 小时内最高</span></div>` +
  `</div>` +
  `<div class="awc-main__rule" aria-hidden="true"></div>` +
  `<div class="awc-main__facts">` +
  `<div class="awc-main__fact"><span class="k">体感温度</span><span class="v awc-main__v--feels">—</span><span class="s awc-main__s--feels">实际 —</span></div>` +
  `<div class="awc-main__fact"><span class="k">风力</span><span class="v awc-main__v--wind">—</span><span class="s awc-main__s--wind">—</span></div>` +
  `<div class="awc-main__fact"><span class="k">空气质量</span><span class="v awc-main__v--air">—</span><span class="s awc-main__s--air">国标 HJ 633</span></div>` +
  `<div class="awc-main__fact"><span class="k">湿度</span><span class="v awc-main__v--humidity">—</span><span class="s awc-main__s--humidity">相对湿度</span></div>` +
  `</div>` +
  `<p class="awc-main__note awc-main__note--state"></p>` +
  `</section>`;

/** 底边 Liquid Glass 玻璃条：只放「下滑查看更多」 */
export const DOCK_MARKUP: string =
  `<div class="awc-dock" aria-hidden="true"><span class="awc-dock__hint">↓ 下滑查看更多</span></div>`;

/** 找到 ownerHtml 中第一个 `<section class="hero"` 的整段（按 <section> 配对，不含嵌套时等价于第一个 </section>） */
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
 * 今日页首屏手术：插入天气情景（含大字报）→ 把负责人 `.hero` 卡替换为 Liquid Glass 主卡 →
 * 在其后插入底边玻璃条。找不到 `.hero` 锚点时原样返回（不破坏负责人 HTML）。
 */
export function withFirstScreen(ownerHtml: string): string {
  let out = withWeatherScene(ownerHtml);
  const hero = findHeroSection(out);
  if (!hero) return out;
  out = out.slice(0, hero.start) + MAIN_CARD_MARKUP + DOCK_MARKUP + out.slice(hero.end);
  return out;
}

export const FIRST_SCREEN_CSS: string = `
/* ==========================================================================
   今日页首屏 v2：主卡（Liquid Glass 亮系蓝白）+ 底边玻璃条
   ========================================================================== */
.anno-weather-ui .hero.awc-main {
  display: flex;
  flex-direction: column;
  flex: 0 0 auto;
  min-height: 250px;
  margin: 12px 18px 0;
  padding: 16px 20px 14px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.78);
  border-radius: 18px;
  background: linear-gradient(145deg, rgba(255, 255, 255, 0.80), rgba(255, 255, 255, 0.54));
  -webkit-backdrop-filter: blur(18px) saturate(155%);
  backdrop-filter: blur(18px) saturate(155%);
  box-shadow: 0 8px 24px rgba(65, 94, 145, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.92);
}
.anno-weather-ui .awc-main__head {
  display: flex; align-items: center; gap: 7px;
  color: #5b6f93; font-size: 14px; line-height: 20px;
}
.anno-weather-ui .awc-main__ic { color: #2f7bf0; font-size: 15px; }
.anno-weather-ui .awc-main__title { white-space: nowrap; }
.anno-weather-ui .awc-main__sum { margin-left: auto; white-space: nowrap; }
.anno-weather-ui .awc-main__row { display: flex; align-items: flex-end; gap: 14px; margin-top: 6px; }
.anno-weather-ui .awc-main__big {
  color: #16233f; font-size: 46px; font-weight: 600; letter-spacing: -1.4px; line-height: 1;
  font-variant-numeric: tabular-nums; white-space: nowrap;
}
.anno-weather-ui .awc-main__sub { padding-bottom: 3px; }
.anno-weather-ui .awc-main__sub b { display: block; color: #1c2b4d; font-size: 16px; font-weight: 600; line-height: 22px; white-space: nowrap; }
.anno-weather-ui .awc-main__sub span { display: block; color: #5b6f93; font-size: 14px; line-height: 19px; white-space: nowrap; }
.anno-weather-ui .awc-main__rule {
  height: 1px; margin: 12px 0 10px;
  background: linear-gradient(90deg, rgba(120, 146, 190, 0.28), rgba(120, 146, 190, 0.06));
}
.anno-weather-ui .awc-main__facts {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px;
  margin-top: auto;
}
.anno-weather-ui .awc-main__fact { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.anno-weather-ui .awc-main__fact .k { color: #5b6f93; font-size: 12.5px; line-height: 17px; white-space: nowrap; }
.anno-weather-ui .awc-main__fact .v {
  color: #16233f; font-size: 19px; font-weight: 600; letter-spacing: -0.2px; line-height: 25px;
  white-space: nowrap;
}
.anno-weather-ui .awc-main__fact .s {
  overflow: hidden; color: #5b6f93; font-size: 12px; line-height: 16px;
  text-overflow: ellipsis; white-space: nowrap;
}
.anno-weather-ui .awc-main__note { margin: 8px 0 0; color: #7a5b1e; font-size: 12.5px; line-height: 17px; }
.anno-weather-ui .awc-main__note:empty { display: none; }

/* 底边 Liquid Glass 玻璃条（与主卡同材质） */
.anno-weather-ui .awc-dock {
  display: flex; align-items: center; justify-content: center;
  flex: 0 0 52px; height: 52px;
  margin: 12px 18px 0; padding: 0 16px;
  border: 1px solid rgba(255, 255, 255, 0.82);
  border-radius: 16px;
  background: linear-gradient(145deg, rgba(255, 255, 255, 0.78), rgba(255, 255, 255, 0.52));
  -webkit-backdrop-filter: blur(18px) saturate(155%);
  backdrop-filter: blur(18px) saturate(155%);
  box-shadow: 0 8px 24px rgba(65, 94, 145, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.94);
}
.anno-weather-ui .awc-dock__hint { color: #256fef; font-size: 14px; font-weight: 600; letter-spacing: 0.3px; }
`;
