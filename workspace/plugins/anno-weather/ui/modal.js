"use strict";
/**
 * 天气详情 Modal：用 SDK 的 `anno.createModal()` 宿主 Modal + 受控内容容器承载
 * 项目负责人提供的天气 UI（ui/index.html + ui/styles.css）。
 * ---------------------------------------------------------------------------
 * 为什么不直接把 HTML 塞进 container.html()：
 *   1) container.html() 的清洗白名单会**整棵移除 <svg>**，而负责人 UI 的全部天气
 *      图形（太阳/云/雨滴/折线图）都是内联 SVG；还会移除 <link>，但样式表也必须注入；
 *   2) 负责人的 HTML 就是完整静态页面，应该原样保留，不做插件侧的“二次设计”。
 *   因此采用 SDK 提供的等价合法路径：
 *        container.createElement("style") + setTextContent(CSS) + appendChild
 *        container.createElement("div")   + setInnerHTML(负责人 HTML) + appendChild
 *   两者内容都是本插件自带的可信静态资源（不是公告正文等外部输入），不涉及注入面。
 *
 * 数据绑定：DOM 建好后用 container.querySelector/All（受控容器范围查询）拿句柄并缓存，
 * 之后状态变化只对已缓存的句柄 setTextContent / setAttribute，不再重复查询与重建。
 * 页面 reload / 导航后旧句柄全部失效：sessionId 变化即触发重建（见 ensureContent）。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MODAL_HEIGHT = exports.MODAL_WIDTH = exports.MODAL_TITLE = void 0;
exports.createWeatherModal = createWeatherModal;
const generated_1 = require("./generated");
const icons_1 = require("./icons");
const view_1 = require("./view");
/** Modal 外壳（宿主渲染标题栏与关闭按钮）标题：取自负责人 HTML 的 <title> */
exports.MODAL_TITLE = "天气 · 今日";
/**
 * Modal 外壳尺寸：内容画布 749×854（负责人当前 CSS 的实际排版高度）
 * + 宿主内容区上下/左右 16px padding + 宿主标题栏 53px。
 * 宿主会用 max-width/max-height: calc(100vw/vh - 32px) 夹紧；小窗口下画布由 CSS zoom 缩放
 * （见 scripts/build-ui-assets.js 追加的 @media 规则），因此这里取「刚好装下未缩放画布」的值。
 */
exports.MODAL_WIDTH = 781;
exports.MODAL_HEIGHT = 940;
const HOUR_COUNT = 6;
/** 折线图 6 个点的横坐标（与负责人 HTML 的 svg 坐标一致） */
const CHART_X = [66.25, 182.75, 299.25, 415.75, 532.25, 648.75];
const CHART_BOTTOM = 193.5;
const CHART_TOP_Y = 148;
const CHART_BOTTOM_Y = 172;
const CHART_FLAT_Y = 160;
function errorText(error) {
    if (error && typeof error === "object" && "message" in error) {
        return String(error.message);
    }
    return String(error);
}
function currentSessionId(anno) {
    try {
        return anno.mainwindow.webview.readyState.sessionId;
    }
    catch {
        return null;
    }
}
/** 额外天气符号：作为隐藏 svg 放在内容容器里（id 全局唯一，供 <use> 引用） */
const EXTRA_SYMBOLS_SVG = '<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" ' +
    'style="position:absolute;width:0;height:0;overflow:hidden">' +
    icons_1.EXTRA_SYMBOLS_HTML +
    "</svg>";
function createWeatherModal(deps) {
    const { anno } = deps;
    let modal = null;
    let refs = null;
    let openFlag = false;
    function ensureModal() {
        if (modal && !modal.destroyed)
            return modal;
        try {
            modal = anno.createModal({
                title: exports.MODAL_TITLE,
                width: exports.MODAL_WIDTH,
                height: exports.MODAL_HEIGHT,
                onClose: () => {
                    openFlag = false;
                    try {
                        deps.onClose?.();
                    }
                    catch {
                        // 回调异常不影响宿主
                    }
                },
            });
            return modal;
        }
        catch (error) {
            // 例如上一实例未销毁（modal-already-exists）或参数非法
            anno.logger.warn("weather 创建天气详情 Modal 失败", errorText(error));
            modal = null;
            return null;
        }
    }
    async function collectRefs(container, sessionId) {
        return {
            sessionId,
            revision: -1,
            heroArtUse: await container.querySelector(".hero__art use"),
            heroTemp: await container.querySelector(".hero__temp"),
            heroPill: await container.querySelector(".hero__pill"),
            heroMeta: await container.querySelector(".hero__meta"),
            heroSummary: await container.querySelector(".hero__summary"),
            alertCount: await container.querySelector(".alert__count"),
            alertText: await container.querySelector(".alert__text"),
            alertUse: await container.querySelector(".alert__rain use"),
            hourLabels: await container.querySelectorAll(".hour__label"),
            hourTemps: await container.querySelectorAll(".hour__temp"),
            hourIcons: await container.querySelectorAll(".hour__icon"),
            hourUses: await container.querySelectorAll(".hour__icon use"),
            hourSvgs: await container.querySelectorAll(".hour__icon svg"),
            chartPaths: await container.querySelectorAll(".hourly__chart path"),
            chartDots: await container.querySelectorAll(".hourly__chart circle"),
            detailSubs: await container.querySelectorAll(".detail-tile__sub"),
            sourceText: (await container.querySelectorAll(".footer__item--source span"))[0] ?? null,
            updatedText: (await container.querySelectorAll(".footer__item--updated span"))[1] ?? null,
        };
    }
    /** 重建内容：清空容器 → 注入负责人 CSS → 注入负责人 HTML（+ 扩展符号）→ 缓存句柄 */
    async function buildContent(sessionId) {
        const m = ensureModal();
        if (!m)
            return null;
        const container = m.container;
        await container.clear();
        const styleEl = await container.createElement("style");
        await styleEl.setTextContent(generated_1.WEATHER_UI_CSS);
        await container.appendChild(styleEl);
        const hostEl = await container.createElement("div");
        await hostEl.setAttribute("id", "anno-weather-ui-host");
        await hostEl.setInnerHTML(generated_1.WEATHER_UI_HTML + EXTRA_SYMBOLS_SVG);
        await container.appendChild(hostEl);
        const collected = await collectRefs(container, sessionId);
        refs = collected;
        return collected;
    }
    async function setHourIconClass(el, tall) {
        const current = (await el.getAttribute("class")) ?? "hour__icon";
        const base = current
            .replace(/\bhour__icon--(cloud|rain)\b/g, "")
            .replace(/\s+/g, " ")
            .trim();
        const next = `${base || "hour__icon"} ${tall ? "hour__icon--rain" : "hour__icon--cloud"}`;
        if (next !== current)
            await el.setAttribute("class", next);
    }
    async function setHourTempClass(el, tall) {
        const current = (await el.getAttribute("class")) ?? "hour__temp";
        const base = current
            .replace(/\bhour__temp--rain\b/g, "")
            .replace(/\s+/g, " ")
            .trim();
        const next = tall ? `${base || "hour__temp"} hour__temp--rain` : base || "hour__temp";
        if (next !== current)
            await el.setAttribute("class", next);
    }
    /** 用真实温度重画 6 小时折线图（沿用负责人 svg 的坐标与配色，只改 d / cx / cy） */
    async function applyChart(r, hours) {
        if (r.chartPaths.length < 2 || r.chartDots.length < HOUR_COUNT)
            return;
        const temps = hours.map((h) => h.temperature);
        const valid = temps.filter((t) => typeof t === "number" && Number.isFinite(t));
        const ys = new Array(HOUR_COUNT).fill(CHART_FLAT_Y);
        if (valid.length > 0) {
            const max = Math.max(...valid);
            const min = Math.min(...valid);
            const span = max - min;
            for (let i = 0; i < HOUR_COUNT; i += 1) {
                const t = temps[i];
                if (typeof t === "number" && Number.isFinite(t)) {
                    ys[i] =
                        span <= 0.01
                            ? CHART_FLAT_Y
                            : CHART_TOP_Y + ((max - t) / span) * (CHART_BOTTOM_Y - CHART_TOP_Y);
                }
            }
            // 缺失点借用最近的有效点高度，只用于保持曲线连续（不会写成界面数值）
            for (let i = 0; i < HOUR_COUNT; i += 1) {
                if (temps[i] !== null)
                    continue;
                let left = i - 1;
                while (left >= 0 && temps[left] === null)
                    left -= 1;
                let right = i + 1;
                while (right < HOUR_COUNT && temps[right] === null)
                    right += 1;
                if (left >= 0)
                    ys[i] = ys[left];
                else if (right < HOUR_COUNT)
                    ys[i] = ys[right];
            }
        }
        let line = `M 5 ${ys[0].toFixed(2)} L ${CHART_X[0]} ${ys[0].toFixed(2)}`;
        for (let i = 1; i < HOUR_COUNT; i += 1) {
            const x0 = CHART_X[i - 1];
            const x1 = CHART_X[i];
            const cx1 = x0 + (x1 - x0) / 3;
            const cx2 = x1 - (x1 - x0) / 3;
            line += ` C ${cx1} ${ys[i - 1].toFixed(2)} ${cx2} ${ys[i].toFixed(2)} ${x1} ${ys[i].toFixed(2)}`;
        }
        line += ` L 711 ${ys[HOUR_COUNT - 1].toFixed(2)}`;
        const area = `${line} L 711 ${CHART_BOTTOM} L 5 ${CHART_BOTTOM} Z`;
        await r.chartPaths[0].setAttribute("d", area);
        await r.chartPaths[1].setAttribute("d", line);
        for (let i = 0; i < HOUR_COUNT; i += 1) {
            const dot = r.chartDots[i];
            await dot.setAttribute("cx", String(CHART_X[i]));
            await dot.setAttribute("cy", ys[i].toFixed(2));
            // 没有温度数据的小时不画点（不伪造数据点）
            await dot.setAttribute("r", temps[i] === null ? "0" : "4.7");
        }
    }
    async function applyData(r, view) {
        // ---- 主天气卡 ----
        if (r.heroTemp) {
            if (view.heroTempText === "—") {
                await r.heroTemp.setTextContent("—");
            }
            else {
                await r.heroTemp.setInnerHTML(`${(0, view_1.escapeHtml)(view.heroTempText)}<span class="degree" aria-hidden="true"></span>`);
            }
            await r.heroTemp.setAttribute("aria-label", `当前气温 ${view.heroTempText} 度`);
        }
        if (r.heroPill)
            await r.heroPill.setTextContent(view.heroPill);
        if (r.heroMeta)
            await r.heroMeta.setTextContent(view.heroMeta);
        if (r.heroSummary)
            await r.heroSummary.setInnerHTML(view.heroSummaryHtml);
        if (r.heroArtUse)
            await r.heroArtUse.setAttribute("href", (0, icons_1.heroSymbol)(view.heroIcon).href);
        // ---- 提醒卡 ----
        if (r.alertCount)
            await r.alertCount.setTextContent(view.alertCountText);
        if (r.alertText)
            await r.alertText.setTextContent(view.alertText);
        if (r.alertUse)
            await r.alertUse.setAttribute("href", (0, icons_1.alertSymbol)(view.alertKind).href);
        // ---- 未来 6 小时 ----
        for (let i = 0; i < HOUR_COUNT; i += 1) {
            const hour = view.hours[i];
            const sym = (0, icons_1.hourSymbol)(hour.icon);
            const tall = sym.tall === true;
            if (r.hourLabels[i])
                await r.hourLabels[i].setTextContent(hour.label);
            if (r.hourTemps[i]) {
                await r.hourTemps[i].setTextContent(hour.tempText);
                await setHourTempClass(r.hourTemps[i], tall);
            }
            if (r.hourIcons[i])
                await setHourIconClass(r.hourIcons[i], tall);
            if (r.hourSvgs[i])
                await r.hourSvgs[i].setAttribute("viewBox", sym.viewBox);
            if (r.hourUses[i])
                await r.hourUses[i].setAttribute("href", sym.href);
        }
        await applyChart(r, view.hours);
        // ---- 更多详情（固定顺序：降水 / 温度 / 风力 / 空气质量）----
        const details = [view.detailRain, view.detailTemp, view.detailWind, view.detailAir];
        for (let i = 0; i < details.length; i += 1) {
            if (r.detailSubs[i])
                await r.detailSubs[i].setTextContent(details[i]);
        }
        // ---- 底部来源与更新时间 ----
        if (r.sourceText)
            await r.sourceText.setTextContent(view.sourceText);
        if (r.updatedText)
            await r.updatedText.setTextContent(view.updatedText);
        r.revision = view.revision;
    }
    async function render(view) {
        const sessionId = currentSessionId(anno);
        if (!refs || refs.sessionId !== sessionId) {
            await buildContent(sessionId);
        }
        if (!refs)
            return;
        await applyData(refs, view);
    }
    return {
        get isOpen() {
            return openFlag;
        },
        async open(view) {
            const m = ensureModal();
            if (!m)
                return false;
            try {
                await render(view);
                await m.show();
                openFlag = true;
                anno.logger.info("weather 详情 Modal 已打开");
                return true;
            }
            catch (error) {
                anno.logger.warn("weather 打开详情 Modal 失败", errorText(error));
                return false;
            }
        },
        async update(view) {
            if (!openFlag)
                return;
            if (!modal || modal.destroyed)
                return;
            if (!refs || refs.sessionId !== currentSessionId(anno))
                return;
            if (refs.revision === view.revision)
                return;
            try {
                await applyData(refs, view);
            }
            catch (error) {
                anno.logger.warn("weather 更新详情 Modal 失败", errorText(error));
            }
        },
        handlePageReload() {
            // 旧文档里的宿主外壳与容器内容已经随页面销毁，句柄全部作废
            refs = null;
            openFlag = false;
        },
        async destroy() {
            const current = modal;
            modal = null;
            refs = null;
            openFlag = false;
            if (!current)
                return;
            try {
                await current.destroy();
            }
            catch (error) {
                anno.logger.warn("weather 销毁详情 Modal 失败", errorText(error));
            }
        },
    };
}
