/**
 * 今日客观指标条（插件侧新增，不改负责人 ui/ 源文件）。
 * ---------------------------------------------------------------------------
 * 只呈现客观事实：相对湿度、紫外线指数与档位（GB/T 36744-2018）、
 * 日出/日落时刻、云量。**不出现任何行动建议或主观结论**。
 *
 * 插入位置：今日页 `.details` 之后、`.footer-cap` 之前（宿主 Modal 内容区
 * `overflow:auto`，页面变长即原生下滑，不新增分页、不新增标签）。
 */

export const TODAY_FACTS_MARKUP = `<section class="awu-facts" aria-label="今日客观指标">
<div class="awu-fact"><span class="awu-fact__label">湿度</span><span class="awu-fact__value awu-fact__value--humidity">—</span><span class="awu-fact__sub">相对湿度</span></div>
<div class="awu-fact"><span class="awu-fact__label">紫外线</span><span class="awu-fact__value awu-fact__value--uv">—</span><span class="awu-fact__sub awu-fact__sub--uv">—</span></div>
<div class="awu-fact"><span class="awu-fact__label">日出 · 日落</span><span class="awu-fact__value awu-fact__value--sun">—</span><span class="awu-fact__sub">当地时间</span></div>
<div class="awu-fact"><span class="awu-fact__label">云量</span><span class="awu-fact__value awu-fact__value--cloud">—</span><span class="awu-fact__sub">天空遮盖比例</span></div>
</section>`;

/**
 * 把指标条插进负责人 HTML：放在 `.footer-cap` 之前（`.weather-ui` 纵向 flex 流里），
 * 与分页标记同位置；找不到锚点时退回 `</main>` 之前，再找不到就追加。
 */
export function withTodayFacts(ownerHtml: string): string {
  const marker = '<div class="footer-cap"';
  const index = ownerHtml.indexOf(marker);
  if (index >= 0) {
    // 页面主体已被 .awu-scroll 包裹时，指标条要插在滚动容器内部（闭合标签之前）
    const close = ownerHtml.lastIndexOf("</div></div>", index);
    const insertAt = close >= 0 ? close : index;
    return ownerHtml.slice(0, insertAt) + TODAY_FACTS_MARKUP + ownerHtml.slice(insertAt);
  }
  const mainEnd = ownerHtml.lastIndexOf("</main>");
  if (mainEnd >= 0) return ownerHtml.slice(0, mainEnd) + TODAY_FACTS_MARKUP + ownerHtml.slice(mainEnd);
  return ownerHtml + TODAY_FACTS_MARKUP;
}

export const FACTS_CSS: string = `
/* ==========================================================================
   今日客观指标（湿度 / 紫外线 / 日出日落 / 云量）
   ========================================================================== */
.anno-weather-ui .awu-facts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  flex: 0 0 auto;
  margin: 12px 18px 0;
}
.anno-weather-ui .awu-fact {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 9px 16px 11px;
  border: 1px solid #eaeefa;
  border-radius: 13px;
  background: #fdfefe;
  box-shadow: 0 4px 13px rgba(65, 95, 145, 0.07);
}
.anno-weather-ui .awu-fact__label {
  color: #6b7b9a;
  font-size: 14.5px;
  line-height: 20px;
}
.anno-weather-ui .awu-fact__value {
  color: #192747;
  font-size: 23px;
  font-weight: 700;
  letter-spacing: -0.2px;
  line-height: 29px;
  white-space: nowrap;
}
.anno-weather-ui .awu-fact__sub {
  overflow: hidden;
  color: #46587c;
  font-size: 14px;
  line-height: 19px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
`;
