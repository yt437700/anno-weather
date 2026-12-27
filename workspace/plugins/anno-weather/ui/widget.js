"use strict";
/**
 * 主页面天气浮窗（公告页右上角的轻量入口）。
 * ---------------------------------------------------------------------------
 * 职责只有两个：
 *   1. 展示必要的基础天气信息（图标 + 温度 + 天气现象）；
 *   2. 接收用户点击，由上层打开天气详情 Modal。
 *
 * 为什么不依赖宿主 Modal / 不自己造第二层 UI：SDK 没有「常驻浮窗」API，
 * 公告页上的常驻 UI 只能通过 `mainwindow.webview.dom` 的 DOM 句柄挂载
 * （class-rain 等既有插件也是这么做的）。浮窗刻意做得很小：一个固定定位的
 * 圆角条，没有展开/动画/多层交互。
 *
 * 生命周期：挂载在页面就绪后由上层调用；卸载时先退订事件、再移除节点与样式。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.WIDGET_CSS = exports.WIDGET_STYLE_ID = exports.WIDGET_ID = void 0;
exports.widgetHtml = widgetHtml;
exports.mountWidget = mountWidget;
exports.updateWidget = updateWidget;
exports.unmountWidget = unmountWidget;
const view_1 = require("./view");
const icons_1 = require("./icons");
exports.WIDGET_ID = "anno-weather-widget";
exports.WIDGET_STYLE_ID = "anno-weather-widget-style";
/** 浮窗样式（全部以 #anno-weather-widget 为前缀，不污染公告页其它元素） */
exports.WIDGET_CSS = `
#${exports.WIDGET_ID} {
  position: fixed;
  top: 12px;
  left: 12px;
  z-index: 10001;
  display: flex;
  align-items: center;
  gap: 7px;
  max-width: 260px;
  padding: 5px 11px 5px 8px;
  border: 1px solid #dbe6fb;
  border-radius: 11px;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 4px 14px rgba(30, 60, 120, 0.18);
  color: #1c2b4d;
  font-family: "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
  line-height: 1.2;
  cursor: pointer;
  user-select: none;
}
#${exports.WIDGET_ID}:hover {
  background: #ffffff;
  box-shadow: 0 6px 18px rgba(30, 60, 120, 0.26);
}
#${exports.WIDGET_ID} .aw-icon {
  display: inline-flex;
  flex: 0 0 auto;
  width: 22px;
  height: 22px;
  color: #256fef;
}
#${exports.WIDGET_ID} .aw-icon svg { display: block; }
#${exports.WIDGET_ID} .aw-temp {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.4px;
  white-space: nowrap;
}
#${exports.WIDGET_ID} .aw-desc {
  overflow: hidden;
  max-width: 150px;
  color: #4b5f85;
  font-size: 12px;
  white-space: nowrap;
  text-overflow: ellipsis;
}
`;
/** 浮窗内部 HTML（每次状态变化整体重绘，结构很小，没有性能顾虑） */
function widgetHtml(view) {
    return (`<span class="aw-icon">${(0, icons_1.widgetIconSvg)(view.widgetIcon)}</span>` +
        `<span class="aw-temp">${(0, view_1.escapeHtml)(view.widgetTemp)}</span>` +
        `<span class="aw-desc">${(0, view_1.escapeHtml)(view.widgetDesc)}</span>`);
}
/**
 * 挂载浮窗。调用前上层必须已确认 `readyState.mountAllowed === true`。
 * 任何一步失败都会抛出，由上层决定重试/记录；已创建的节点由上层 unmount 清理。
 */
async function mountWidget(options) {
    const { dom, pluginId, view, onClick } = options;
    const root = await dom.getRoot();
    // 样式只注入一次（同一文档里重复挂载时先复用已有 style）
    let style = null;
    const existingStyle = await dom.querySelector(`#${exports.WIDGET_STYLE_ID}`);
    if (existingStyle) {
        style = existingStyle;
        await style.setTextContent(exports.WIDGET_CSS);
    }
    else {
        style = await dom.createElement("style");
        await style.setAttribute("id", exports.WIDGET_STYLE_ID);
        await style.setAttribute("data-anno-plugin", pluginId);
        await style.setTextContent(exports.WIDGET_CSS);
        await root.appendChild(style);
    }
    // 旧节点（页面 reload 前的残留 / 上一次挂载）先移除，保证始终只有一个浮窗
    const existing = await dom.querySelector(`#${exports.WIDGET_ID}`);
    if (existing) {
        try {
            await existing.remove();
        }
        catch {
            // 旧句柄可能已失效：忽略
        }
    }
    const element = await dom.createElement("div");
    await element.setAttribute("id", exports.WIDGET_ID);
    await element.setAttribute("data-anno-plugin", pluginId);
    await element.setAttribute("role", "button");
    await element.setAttribute("title", "点击查看天气详情");
    await element.setAttribute("aria-label", `天气：${view.widgetTemp} ${view.widgetDesc}`);
    await element.setInnerHTML(widgetHtml(view));
    await root.appendChild(element);
    const unsubscribe = await element.addEventListener("click", () => {
        try {
            onClick();
        }
        catch {
            // 点击回调里的异常不应该冒到宿主事件循环
        }
    });
    return { root: element, style, unsubscribe };
}
/** 更新浮窗内容（只改 innerHTML，不重建节点、不重新绑定点击） */
async function updateWidget(handles, view) {
    await handles.root.setInnerHTML(widgetHtml(view));
    await handles.root.setAttribute("aria-label", `天气：${view.widgetTemp} ${view.widgetDesc}`);
}
/** 卸载浮窗：先退订事件，再移除节点与样式（顺序固定，避免残留订阅） */
async function unmountWidget(handles, removeStyle) {
    try {
        await handles.unsubscribe();
    }
    catch {
        // 取消订阅是幂等的，失败不影响后续清理
    }
    try {
        await handles.root.remove();
    }
    catch {
        // 页面已切换/句柄失效：节点随文档消失
    }
    if (removeStyle) {
        try {
            await handles.style.remove();
        }
        catch {
            // 同上
        }
    }
}
