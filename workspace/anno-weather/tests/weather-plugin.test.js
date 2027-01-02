/**
 * 插件生命周期 / 浮窗 / Modal 的单元测试。
 * ---------------------------------------------------------------------------
 * 用假 AnnoAPI（tests/helpers/fake-anno.js）模拟宿主；网络用 node:https 的
 * mock 顶替（插件通过 Node https 取数，与真实运行同一条代码路径）。
 * 真实 Electron + 真实 DOM 的验证见 scripts/devkit-e2e.js。
 */

"use strict";
// 测试隔离铁律：绝不在单元测试中读取宿主机真实的风 API Key，防止误发真实计费请求。
delete process.env.QWEATHER_API_KEY;
delete process.env.QW_API_KEY;
delete process.env.QWEATHER_API_HOST;
delete process.env.QW_API_HOST;
delete process.env.QWEATHER_LOCAL_CONFIG;


const assert = require("node:assert/strict");
const path = require("node:path");
const { createFakeAnno, mockHttps, waitFor, flutter } = require("./helpers/fake-anno.js");

/**
 * 被测对象是 tsc 编译产物（CommonJS），位于 DevKit 加载目录（独立产物目录，不在源码工程内）：
 *   workspace/plugins/anno-weather/  （可用 ANNO_WEATHER_PLUGIN_DIR 覆盖）
 */
const ARTIFACT_DIR = process.env.ANNO_WEATHER_PLUGIN_DIR
  ? path.resolve(process.env.ANNO_WEATHER_PLUGIN_DIR)
  : path.resolve(__dirname, "..", "..", "plugins", "anno-weather");

/** 每次取一个干净的模块实例（清 require 缓存，等价于宿主重新加载一次插件） */
function loadPlugin() {
  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(ARTIFACT_DIR)) delete require.cache[key];
  }
  const moduleExports = require(path.join(ARTIFACT_DIR, "main.js"));
  return moduleExports.default;
}

function forecastBody() {
  return JSON.stringify({
    current: {
      time: "2026-12-27T02:30",
      temperature_2m: 14.8,
      relative_humidity_2m: 60,
      apparent_temperature: 10.9,
      weather_code: 2,
      wind_speed_10m: 21.5,
      wind_direction_10m: 43,
      wind_gusts_10m: 43.6,
    },
    hourly: {
      time: [
        "2026-12-27T02:00",
        "2026-12-27T03:00",
        "2026-12-27T04:00",
        "2026-12-27T05:00",
        "2026-12-27T06:00",
        "2026-12-27T07:00",
      ],
      temperature_2m: [15.0, 14.6, 14.2, 14.0, 13.8, 14.5],
      weather_code: [2, 3, 61, 61, 3, 2],
      precipitation_probability: [5, 10, 55, 70, 30, 10],
      precipitation: [0, 0, 0.4, 0.8, 0.1, 0],
    },
    daily: {
      time: ["2026-12-27"],
      weather_code: [2],
      temperature_2m_max: [15.3],
      temperature_2m_min: [13.2],
      precipitation_sum: [1.3],
      precipitation_probability_max: [70],
    },
  });
}

const AIR_BODY = JSON.stringify({ current: { pm2_5: 30.7, pm10: 34.6 } });

function okHttp() {
  return (url) =>
    url.includes("air-quality")
      ? { status: 200, body: AIR_BODY }
      : url.includes("Weather_warning")
        ? { status: 200, body: JSON.stringify({ metadata: { zeroResult: true, attributions: [] }, alerts: [] }) }
        : { status: 200, body: forecastBody() };
}

function widgetsOf(env) {
  return env.root.children.filter(
    (child) => child.attrs && child.attrs.get("id") === "anno-weather-widget",
  );
}

function currentWidget(env) {
  const list = widgetsOf(env);
  return list.length > 0 ? list[list.length - 1] : null;
}

/** 跟踪 setInterval / clearInterval，用来断言浮窗轮播定时器数量（不叠加、可清理） */
function trackIntervals() {
  const originalSetInterval = global.setInterval;
  const originalClearInterval = global.clearInterval;
  const active = new Map();
  global.setInterval = (handler, timeout, ...args) => {
    const handle = originalSetInterval(handler, timeout, ...args);
    active.set(handle, { ms: Number(timeout), handler, args });
    return handle;
  };
  global.clearInterval = (handle) => {
    active.delete(handle);
    return originalClearInterval(handle);
  };
  return {
    active(ms) {
      return [...active.values()].filter((item) => item.ms === ms);
    },
    restore() {
      for (const handle of [...active.keys()]) originalClearInterval(handle);
      active.clear();
      global.setInterval = originalSetInterval;
      global.clearInterval = originalClearInterval;
    },
  };
}

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

// ---------------------------------------------------------------------------
// 1. 初始化 / 挂载
// ---------------------------------------------------------------------------

test("未就绪时不挂载；两层就绪事件到达后挂载浮窗并渲染真实数据", async () => {
  const env = createFakeAnno();
  const restore = mockHttps(okHttp());
  const plugin = loadPlugin();
  try {
    await plugin.initialize(env.anno);
    await flutter(30);

    // 还没就绪：不调用 DOM，不挂载浮窗
    assert.equal(widgetsOf(env).length, 0);
    assert.ok(env.logs.some((l) => l.message.includes("weather 插件初始化")));

    env.makeReady();
    await waitFor(() => widgetsOf(env).length === 1, 2000, "浮窗挂载");
    assert.ok(env.findWidgetStyle());

    const widget = currentWidget(env);
    await waitFor(() => widget.innerHTML.includes("15°"), 2000, "浮窗温度更新");
    assert.ok(widget.innerHTML.includes("多云"));
    assert.equal(widget.listenerEvents.length, 1, "浮窗应只绑定一次 click");
    assert.equal(env.anno.events.listenerCount("webview:page-ready"), 1);
    assert.equal(env.anno.events.listenerCount("announcement-shell-ready"), 1);
    assert.equal(env.anno.events.listenerCount("webview:reloaded"), 1);
    assert.ok(env.logs.some((l) => l.message.includes("weather 数据获取成功")));
  } finally {
    await plugin.destroy();
    restore();
  }
});

test("重复 initialize 不叠加订阅 / 不重复挂载浮窗", async () => {
  const env = createFakeAnno();
  const restore = mockHttps(okHttp());
  const plugin = loadPlugin();
  try {
    await plugin.initialize(env.anno);
    env.makeReady();
    await waitFor(() => widgetsOf(env).length === 1, 2000, "首次挂载");

    await plugin.initialize(env.anno); // 宿主重载插件
    await waitFor(() => widgetsOf(env).filter((w) => !w.removed).length === 1, 2000, "重新挂载");

    assert.equal(env.anno.events.listenerCount("webview:page-ready"), 1);
    assert.equal(env.anno.events.listenerCount("announcement-shell-ready"), 1);
    assert.equal(env.anno.events.listenerCount("webview:reloaded"), 1);
    assert.equal(widgetsOf(env).filter((w) => !w.removed).length, 1, "始终只有一个浮窗");
  } finally {
    await plugin.destroy();
    restore();
  }
});

// ---------------------------------------------------------------------------
// 2. 点击浮窗 → 打开详情 Modal
// ---------------------------------------------------------------------------

test("点击浮窗打开宿主 Modal，内容使用负责人 HTML，重复点击不重复创建", async () => {
  const env = createFakeAnno();
  const restore = mockHttps(okHttp());
  const plugin = loadPlugin();
  try {
    await plugin.initialize(env.anno);
    env.makeReady();
    await waitFor(() => widgetsOf(env).length === 1, 2000, "浮窗挂载");
    const widget = currentWidget(env);
    await waitFor(() => widget.innerHTML.includes("15°"), 2000, "数据就绪");

    const click = widget.listenerEvents[0].callback;
    click({ type: "click" });

    await waitFor(() => env.modals.created.length === 1 && env.modals.created[0].visible, 2000, "Modal 创建并显示");
    const modal = env.modals.created[0];
    assert.equal(modal.options.title, "天气 · 今日");
    assert.equal(modal.options.width, 781);
    assert.equal(modal.options.height, 984);
    assert.equal(modal.visible, true, "click 之后 Modal 应该可见");
    assert.equal(modal.container.clearCalls, 1);

    // 1) 注入负责人 CSS 的 <style>；2) 注入负责人 HTML 的 div
    const styleEl = modal.container.created.find((el) => el.tag === "style");
    assert.ok(styleEl, "应创建 <style> 元素承载负责人 CSS");
    assert.ok(styleEl.textContent.includes(".anno-weather-ui .weather-ui"));
    assert.ok(styleEl.textContent.includes("AnnoWeather Noto Sans SC"));
    assert.ok(styleEl.textContent.includes(".awu-scroll"), "应注入滚动布局 CSS");
    const hostDiv = modal.container.created.find((el) => el.tag === "div");
    assert.ok(hostDiv.innerHTML.includes('class="weather-ui"'));
    assert.ok(hostDiv.innerHTML.includes("hero__temp"));
    // 页面主体在独立滚动容器内；导航与底部信息条留在滚动区外
    const scrollStart = hostDiv.innerHTML.indexOf('<div class="awu-scroll" tabindex="0" role="region" aria-label="天气详情"><div class="awu-scroll__inner">');
    const headerEnd = hostDiv.innerHTML.indexOf("</header>");
    const footerCap = hostDiv.innerHTML.indexOf('<div class="footer-cap"');
    assert.ok(scrollStart > headerEnd && headerEnd >= 0, "导航在滚动容器之外（上方）");
    assert.ok(footerCap > scrollStart, "底部信息条在滚动容器之外（下方）");
    const scrollHtml = hostDiv.innerHTML.slice(scrollStart, footerCap);
    assert.ok(scrollHtml.includes('class="hero awc-main"'), "今日页主体在滚动容器内");
    assert.ok(scrollHtml.includes('data-page="future"'), "分页在滚动容器内");
    assert.ok(scrollHtml.includes('data-page="setting"'), "设置页在滚动容器内");
    assert.ok(scrollHtml.endsWith("</div></div>"), "滚动容器在 footer-cap 之前闭合");
    assert.ok(hostDiv.innerHTML.includes("wx-hero-clear"), "应追加扩展天气符号");
    assert.equal(modal.container.appended.length, 2);

    // 数据写入：主温度保留 degree 环；小时/详情按真实数据写
    assert.ok(modal.container.stub(".awc-hero__temp").innerHTML.includes("15"));
    assert.ok(modal.container.stub(".awc-hero__temp").innerHTML.includes("deg"));
    assert.equal(modal.container.stub(".awc-hero__pill").textContent, "多云");
    assert.equal(modal.container.stubs(".detail-tile__sub")[0].textContent, "6 小时最高 70%，累计 1.3 mm");
    assert.equal(modal.container.stubs(".detail-tile__sub")[2].textContent, "东北风 4级，阵风 6级");
    assert.equal(modal.container.stubs(".hour__label")[0].textContent, "现在");
    assert.equal(modal.container.stubs(".hour__temp")[0].textContent, "15°");
    assert.equal(modal.container.stubs(".hourly__chart circle")[0].attrs.get("r"), "4.7");
    assert.equal(modal.container.stubs(".footer__item--source span")[0].textContent, "数据来源：Open-Meteo");

    // 再点一次：复用同一个 Modal（show 再次调用），不重复 createModal
    click({ type: "click" });
    await waitFor(() => modal.showCalls >= 2, 2000, "第二次 show");
    assert.equal(env.modals.created.length, 1, "同一插件只应有一个 Modal");
    assert.equal(modal.container.created.length, 2, "同一会话下不重复构建内容");
  } finally {
    await plugin.destroy();
    restore();
  }
});

test("宿主页未就绪与重载期间的旧浮窗点击不能打开弹窗", async () => {
  const env = createFakeAnno();
  const restore = mockHttps(okHttp());
  const plugin = loadPlugin();
  try {
    await plugin.initialize(env.anno);
    env.makeReady();
    await waitFor(() => currentWidget(env)?.listenerEvents.length, 2000, "浮窗绑定");
    const click = currentWidget(env).listenerEvents[0].callback;
    env.makeNotReady();
    click({ type: "click" });
    await flutter(20);
    assert.equal(env.modals.created.length, 0);
  } finally {
    await plugin.destroy();
    restore();
  }
});

test("连续打开、切页和更改设置时只有一份界面，最终选择生效", async () => {
  const env = createFakeAnno();
  const restore = mockHttps(okHttp());
  const plugin = loadPlugin();
  try {
    await plugin.initialize(env.anno);
    env.makeReady();
    await waitFor(() => currentWidget(env)?.innerHTML.includes("15°"), 2000, "数据就绪");
    const click = currentWidget(env).listenerEvents[0].callback;
    click({ type: "click" });
    click({ type: "click" });
    await waitFor(() => env.modals.created[0]?.showCalls === 2, 2000, "连续打开");
    const { container } = env.modals.created[0];
    assert.equal(container.clearCalls, 1);
    const tabs = container.stubs(".tab");
    for (const index of [1, 2, 3, 1, 4]) tabs[index].listenerEvents[0].callback({ type: "click" });
    await waitFor(() => container.stub('[data-page="setting"]').hasClass("awu-page--visible"), 2000, "最后一次选中设置");
    for (const name of ["future", "trend", "air", "about"]) {
      assert.equal(await container.stub('[data-page="' + name + '"]').hasClass("awu-page--visible"), false);
    }
    container.stub('[data-setting="refresh"][data-value="30"]').listenerEvents[0].callback({ type: "click" });
    container.stub('[data-setting="reminders"][data-value="off"]').listenerEvents[0].callback({ type: "click" });
    await waitFor(() => env.storageData.get("weather.settings.v1")?.widgetReminders === false, 2000, "第二项已保存");
    assert.equal(env.storageData.get("weather.settings.v1").refreshMinutes, 30);
  } finally {
    await plugin.destroy();
    restore();
  }
});

test("数据状态变化会热更新已打开的 Modal（不重建内容）", async () => {
  const env = createFakeAnno();
  let temperature = 14.8;
  const restore = mockHttps((url) => {
    if (url.includes("air-quality")) return { status: 200, body: AIR_BODY };
    const payload = JSON.parse(forecastBody());
    payload.current.temperature_2m = temperature;
    return { status: 200, body: JSON.stringify(payload) };
  });
  const plugin = loadPlugin();
  const mainModule = require(path.join(ARTIFACT_DIR, "main.js"));
  try {
    await plugin.initialize(env.anno);
    env.makeReady();
    await waitFor(() => widgetsOf(env).length === 1, 2000, "浮窗挂载");
    const widget = currentWidget(env);
    await waitFor(() => widget.innerHTML.includes("15°"), 2000, "数据就绪");

    widget.listenerEvents[0].callback({ type: "click" });
    await waitFor(() => env.modals.created.length === 1 && env.modals.created[0].visible, 2000, "Modal 打开");
    const modal = env.modals.created[0];
    const builtBefore = modal.container.created.length;
    assert.ok(modal.container.stub(".awc-hero__temp").innerHTML.includes("15"));

    // 数据变化后再刷新一次：已打开的 Modal 不应重建内容，只更新文字
    temperature = 22.4;
    await mainModule.__internals.refresh("test");
    await waitFor(
      () => modal.container.stub(".awc-hero__temp").innerHTML.includes("22"),
      2000,
      "Modal 热更新",
    );
    assert.ok(widget.innerHTML.includes("22°"), "浮窗也应跟随数据更新");
    assert.equal(modal.container.created.length, builtBefore, "热更新不应重建 DOM");

    await plugin.destroy();
    assert.equal(modal.destroyed, true);
  } finally {
    restore();
  }
});

// ---------------------------------------------------------------------------
// 3. 失败 / 缓存 / 数据不完整
// ---------------------------------------------------------------------------

test("取数失败且无缓存 → 浮窗显示天气暂不可用", async () => {
  const env = createFakeAnno();
  const restore = mockHttps(() => null); // 网络挂
  const plugin = loadPlugin();
  try {
    await plugin.initialize(env.anno);
    env.makeReady();
    await waitFor(() => widgetsOf(env).length === 1, 2000, "浮窗挂载");
    const widget = currentWidget(env);

    await waitFor(() => widget.innerHTML.includes("天气暂不可用"), 3000, "失败态");
    assert.equal(env.storageData.has("weather.snapshot.v1"), false);
    assert.ok(env.logs.some((l) => l.level === "warn" && l.message.includes("当前无可用数据")));

    widget.listenerEvents[0].callback({ type: "click" });
    await waitFor(() => env.modals.created.length === 1 && env.modals.created[0].visible, 2000, "Modal 打开");
    const modal = env.modals.created[0];
    assert.equal(modal.container.stub(".awc-hero__pill").textContent, "暂不可用");
    assert.ok(modal.container.stub(".alert__text").textContent.includes("暂不可用"));
    assert.equal(modal.container.stubs(".footer__item--updated span")[1].textContent, "更新时间：—");
  } finally {
    await plugin.destroy();
    restore();
  }
});

test("取数失败但有缓存 → 降级展示缓存并明确标注（不冒充实时）", async () => {
  const env = createFakeAnno();
  // 预置一份 2026-12-27T02:00Z 的缓存快照
  env.storageData.set("weather.snapshot.v1", {
    location: { city: "海口美兰区", latitude: 20.0288, longitude: 110.3666, timezone: "Asia/Shanghai" },
    fetchedAt: new Date().toISOString(),
    observedAt: "2026-12-27T02:30",
    temperature: 18.2,
    apparentTemperature: 17.1,
    humidity: 60,
    code: 3,
    text: "阴",
    icon: "overcast",
    windKmh: 12,
    windDirectionDeg: 180,
    windGustKmh: 20,
    hourly: [],
    daily: [],
    air: null,
    missing: ["逐小时预报", "每日预报", "空气质量"],
  });
  const restore = mockHttps(() => null);
  const plugin = loadPlugin();
  try {
    await plugin.initialize(env.anno);
    env.makeReady();
    await waitFor(() => widgetsOf(env).length === 1, 2000, "浮窗挂载");
    const widget = currentWidget(env);
    await waitFor(() => widget.innerHTML.includes("18°"), 2000, "缓存数据展示");
    assert.ok(widget.innerHTML.includes("缓存"));

    await flutter(50);
    // 失败后 source=cache，依旧是缓存展示（不是实时）
    assert.ok(widget.innerHTML.includes("阴"));

    widget.listenerEvents[0].callback({ type: "click" });
    await waitFor(() => env.modals.created.length === 1 && env.modals.created[0].visible, 2000, "Modal 打开");
    const modal = env.modals.created[0];
    assert.ok(modal.container.stub(".awc-main__note--state").textContent.includes("显示缓存数据"));
    assert.ok(
      modal.container.stubs(".footer__item--updated span")[1].textContent.includes("（缓存）"),
    );
  } finally {
    await plugin.destroy();
    restore();
  }
});

// ---------------------------------------------------------------------------
// 4. 页面 reload 与卸载清理
// ---------------------------------------------------------------------------

test("webview:reloaded 丢弃旧引用，下一轮就绪后重新挂载（不重复绑定）", async () => {
  const env = createFakeAnno();
  const restore = mockHttps(okHttp());
  const plugin = loadPlugin();
  try {
    await plugin.initialize(env.anno);
    env.makeReady();
    await waitFor(() => widgetsOf(env).length === 1, 2000, "首次挂载");
    const first = currentWidget(env);

    env.emit("webview:reloaded", { url: "http://localhost/anno?reload=1" });
    env.makeNotReady();
    env.readyState.sessionId = "session-2";
    await flutter(30);
    assert.equal(widgetsOf(env).length, 1, "未就绪前不应创建新的浮窗");
    assert.ok(env.logs.some((l) => l.message.includes("已清理旧页面引用")));

    env.makeReady({ sessionId: "session-2" });
    await waitFor(
      () => widgetsOf(env).filter((w) => !w.removed).length === 1 && currentWidget(env) !== first,
      2000,
      "reload 后重新挂载",
    );
    const second = currentWidget(env);
    assert.notEqual(second, first);
    assert.equal(second.listenerEvents.length, 1);
    assert.equal(first.removed, true, "旧节点会被新挂载流程清掉");
  } finally {
    await plugin.destroy();
    restore();
  }
});

test("destroy 清理订阅 / 节点 / Modal / 定时器", async () => {
  const env = createFakeAnno();
  const restore = mockHttps(okHttp());
  const plugin = loadPlugin();
  try {
    await plugin.initialize(env.anno);
    env.makeReady();
    await waitFor(() => widgetsOf(env).length === 1, 2000, "浮窗挂载");
    const widget = currentWidget(env);
    widget.listenerEvents[0].callback({ type: "click" });
    await waitFor(() => env.modals.created.length === 1 && env.modals.created[0].visible, 2000, "Modal 打开");
    const modal = env.modals.created[0];

    await plugin.destroy();

    assert.equal(env.anno.events.listenerCount("webview:page-ready"), 0);
    assert.equal(env.anno.events.listenerCount("announcement-shell-ready"), 0);
    assert.equal(env.anno.events.listenerCount("webview:reloaded"), 0);
    assert.equal(widget.unsubscribeCalls, 1, "click 订阅应被取消");
    assert.equal(widget.removed, true, "浮窗节点应被移除");
    assert.equal(env.findWidgetStyle().removed, true, "浮窗样式应被移除");
    assert.equal(modal.destroyed, true, "Modal 应被销毁");
    assert.ok(env.logs.some((l) => l.message.includes("weather 插件已卸载")));

    // 卸载后再来的就绪事件不应再挂载
    env.makeReady({ sessionId: "session-3" });
    await flutter(50);
    assert.equal(widgetsOf(env).filter((w) => !w.removed).length, 0);
  } finally {
    restore();
  }
});

// ---------------------------------------------------------------------------
// 5. 浮窗内容轮播（同一内容区：天气主体 ↔ 提醒；fade；不重复定时器；reload/destroy 清理）
// ---------------------------------------------------------------------------

test("浮窗轮播：天气主体与提醒同一位置交替、默认恢复、提示变化时重启/停止", async () => {
  const env = createFakeAnno();
  const payload = JSON.parse(forecastBody());
  const restore = mockHttps((url) =>
    url.includes("air-quality")
      ? { status: 200, body: AIR_BODY }
      : { status: 200, body: JSON.stringify(payload) },
  );
  const timers = trackIntervals();
  const plugin = loadPlugin();
  const mainModule = require(path.join(ARTIFACT_DIR, "main.js"));
  const { WIDGET_CAROUSEL_INTERVAL_MS } = require(path.join(ARTIFACT_DIR, "ui", "widget.js"));
  try {
    await plugin.initialize(env.anno);
    env.makeReady();
    await waitFor(() => widgetsOf(env).length === 1, 2000, "浮窗挂载");
    const widget = currentWidget(env);
    await waitFor(() => widget.innerHTML.includes("15°C"), 2000, "数据就绪");

    // 默认数据：体感 10.9（今天较冷）+ 当天有雨 → 天气主体 + 两条提醒
    assert.ok(widget.innerHTML.includes("aw-slide--weather aw-slide--visible"));
    assert.ok(widget.innerHTML.includes("aw-desc"));
    assert.ok(widget.innerHTML.includes("15°C"));
    assert.ok(widget.innerHTML.includes("多云"));
    assert.equal(
      widget.innerHTML.includes("aw-slide--reminder aw-slide--visible"),
      false,
      "初始只显示天气主体",
    );
    assert.equal(widget.attrs.get("aria-haspopup"), "dialog");
    assert.equal(widget.attrs.get("type"), "button");
    assert.ok((widget.attrs.get("aria-label") || "").includes("今天有雨"));
    assert.equal(timers.active(WIDGET_CAROUSEL_INTERVAL_MS).length, 1, "提醒存在时应启动一个轮播定时器");

    // tick 1：天气主体 → 今天较冷（同一内容区 fade 双层）；根节点和 click 监听不变
    timers.active(WIDGET_CAROUSEL_INTERVAL_MS)[0].handler();
    await waitFor(
      () =>
        widget.innerHTML.includes("aw-slide--reminder aw-slide--enter") &&
        widget.innerHTML.includes("今天较冷"),
      2000,
      "天气主体 → 提醒 1",
    );
    assert.ok(widget.innerHTML.includes("aw-slide--weather aw-slide--leave"));
    assert.ok(widget.innerHTML.includes("aw-reminder--cold"));
    assert.ok(widget.innerHTML.includes("aw-reminder-icon"));
    assert.ok(widget.innerHTML.includes("aw-reminder-text"));
    assert.equal(widget.listenerEvents.length, 1, "轮播不重建根节点、不重复绑定 click");

    // 提醒集合不变的数据刷新：不叠加定时器，并保留当前轮播位置（仍在提醒 1）
    payload.current.temperature_2m = 21.4;
    await mainModule.__internals.refresh("test");
    await flutter(50);
    assert.equal(timers.active(WIDGET_CAROUSEL_INTERVAL_MS).length, 1, "轮播定时器不应叠加");
    assert.ok(widget.innerHTML.includes("今天较冷"), "提醒集合不变时保留当前轮播位置");
    assert.equal(widget.innerHTML.includes("aw-slide--enter"), false, "普通刷新不播放切换动画");
    assert.equal(
      widget.innerHTML.includes("aw-slide--weather aw-slide--visible"),
      false,
      "当前不在天气主体，不显示温度",
    );

    // tick 2：今天较冷 → 今天有雨
    timers.active(WIDGET_CAROUSEL_INTERVAL_MS)[0].handler();
    await waitFor(
      () =>
        widget.innerHTML.includes("aw-slide--reminder aw-slide--enter") &&
        widget.innerHTML.includes("今天有雨"),
      2000,
      "提醒 1 → 提醒 2",
    );
    assert.ok(widget.innerHTML.includes("aw-reminder--rain"));

    // tick 3：今天有雨 → 恢复天气主体（并且拿到刷新后的温度）
    timers.active(WIDGET_CAROUSEL_INTERVAL_MS)[0].handler();
    await waitFor(
      () =>
        widget.innerHTML.includes("aw-slide--weather aw-slide--enter") &&
        widget.innerHTML.includes("21°C") &&
        widget.innerHTML.includes("多云"),
      2000,
      "恢复天气主体",
    );

    // 提醒变成只有一条（较热、无雨）：仍应在天气主体与该提醒之间交替
    payload.current.apparent_temperature = 30.2;
    payload.hourly.precipitation_probability = [0, 0, 0, 0, 0, 0, 0, 0];
    payload.hourly.precipitation = [0, 0, 0, 0, 0, 0, 0, 0];
    payload.daily.precipitation_sum = [0, 0, 0];
    payload.daily.precipitation_probability_max = [0, 0, 0];
    await mainModule.__internals.refresh("test");
    await waitFor(
      () => widget.innerHTML.includes("aw-slide--weather aw-slide--visible"),
      2000,
      "提醒集合变化后回到天气主体",
    );
    assert.equal(timers.active(WIDGET_CAROUSEL_INTERVAL_MS).length, 1, "单条提醒也轮播");
    timers.active(WIDGET_CAROUSEL_INTERVAL_MS)[0].handler();
    await waitFor(
      () =>
        widget.innerHTML.includes("aw-slide--reminder aw-slide--enter") &&
        widget.innerHTML.includes("今天较热"),
      2000,
      "单条提醒轮播",
    );
    assert.ok(widget.innerHTML.includes("aw-reminder--hot"));

    // 普通天气（无提醒）：停止轮播，固定显示天气主体
    payload.current.apparent_temperature = 18.5;
    await mainModule.__internals.refresh("test");
    await waitFor(
      () => widget.innerHTML.includes("aw-slide--weather aw-slide--visible"),
      2000,
      "无提醒静态天气主体",
    );
    assert.equal(timers.active(WIDGET_CAROUSEL_INTERVAL_MS).length, 0, "无提醒时停止轮播");
    assert.equal(widget.innerHTML.includes("今天较热"), false);

    await plugin.destroy();
    assert.equal(timers.active(WIDGET_CAROUSEL_INTERVAL_MS).length, 0);
  } finally {
    await plugin.destroy();
    restore();
    timers.restore();
  }
});

test("浮窗轮播：单条提醒在天气主体与提醒间交替；无提醒不启动定时器", async () => {
  const env = createFakeAnno();
  const payload = JSON.parse(forecastBody());
  payload.current.apparent_temperature = 9.5; // 单条「今天较冷」
  payload.hourly.precipitation_probability = [0, 0, 0, 0, 0, 0, 0, 0];
  payload.hourly.precipitation = [0, 0, 0, 0, 0, 0, 0, 0];
  payload.daily.precipitation_sum = [0, 0, 0];
  payload.daily.precipitation_probability_max = [0, 0, 0];
  const restore = mockHttps((url) =>
    url.includes("air-quality")
      ? { status: 200, body: AIR_BODY }
      : { status: 200, body: JSON.stringify(payload) },
  );
  const timers = trackIntervals();
  const plugin = loadPlugin();
  const mainModule = require(path.join(ARTIFACT_DIR, "main.js"));
  const { WIDGET_CAROUSEL_INTERVAL_MS } = require(path.join(ARTIFACT_DIR, "ui", "widget.js"));
  try {
    await plugin.initialize(env.anno);
    env.makeReady();
    await waitFor(() => widgetsOf(env).length === 1, 2000, "浮窗挂载");
    const widget = currentWidget(env);
    await waitFor(() => widget.innerHTML.includes("15°C"), 2000, "数据就绪");
    assert.ok(widget.innerHTML.includes("aw-slide--weather aw-slide--visible"));
    assert.equal(timers.active(WIDGET_CAROUSEL_INTERVAL_MS).length, 1, "单条提醒也应轮播");

    // tick 1：天气主体 → 今天较冷
    timers.active(WIDGET_CAROUSEL_INTERVAL_MS)[0].handler();
    await waitFor(
      () =>
        widget.innerHTML.includes("aw-slide--reminder aw-slide--enter") &&
        widget.innerHTML.includes("今天较冷"),
      2000,
      "单条提醒显示",
    );

    // tick 2：今天较冷 → 默认天气主体必须周期性恢复
    timers.active(WIDGET_CAROUSEL_INTERVAL_MS)[0].handler();
    await waitFor(
      () => widget.innerHTML.includes("aw-slide--weather aw-slide--enter"),
      2000,
      "单条提醒后恢复天气主体",
    );

    // 变成普通天气（不冷/不热/无雨）→ 只显示天气主体，不再轮播
    payload.current.apparent_temperature = 18.5;
    await mainModule.__internals.refresh("test");
    await waitFor(
      () => widget.innerHTML.includes("aw-slide--weather aw-slide--visible"),
      2000,
      "普通天气静态展示",
    );
    assert.ok(widget.innerHTML.includes("aw-desc"));
    assert.ok(widget.innerHTML.includes("aw-temp"));
    assert.equal(widget.innerHTML.includes("今天较冷"), false);
    assert.equal(timers.active(WIDGET_CAROUSEL_INTERVAL_MS).length, 0);
  } finally {
    await plugin.destroy();
    restore();
    timers.restore();
  }
});

test("浮窗轮播：页面 reload 停掉旧定时器，新挂载只启动一个新的；destroy 后归零", async () => {
  const env = createFakeAnno();
  const restore = mockHttps(okHttp());
  const timers = trackIntervals();
  const plugin = loadPlugin();
  const { WIDGET_CAROUSEL_INTERVAL_MS } = require(path.join(ARTIFACT_DIR, "ui", "widget.js"));
  try {
    await plugin.initialize(env.anno);
    env.makeReady();
    await waitFor(() => widgetsOf(env).length === 1, 2000, "首次挂载");
    const first = currentWidget(env);
    await waitFor(() => first.innerHTML.includes("15°C"), 2000, "数据就绪");
    assert.equal(timers.active(WIDGET_CAROUSEL_INTERVAL_MS).length, 1);

    env.emit("webview:reloaded", { url: "http://localhost/anno?reload=1" });
    env.makeNotReady();
    env.readyState.sessionId = "session-2";
    await flutter(30);
    assert.equal(timers.active(WIDGET_CAROUSEL_INTERVAL_MS).length, 0, "reload 应停止旧轮播定时器");

    env.makeReady({ sessionId: "session-2" });
    await waitFor(
      () =>
        widgetsOf(env).filter((w) => !w.removed).length === 1 &&
        currentWidget(env) !== first &&
        currentWidget(env).innerHTML.includes("15°C"),
      2000,
      "reload 后重新挂载",
    );
    assert.equal(timers.active(WIDGET_CAROUSEL_INTERVAL_MS).length, 1, "新挂载只有一个轮播定时器");

    await plugin.destroy();
    assert.equal(timers.active(WIDGET_CAROUSEL_INTERVAL_MS).length, 0, "destroy 清空轮播定时器");
  } finally {
    await plugin.destroy();
    restore();
    timers.restore();
  }
});

test("浮窗提醒图标映射与配色（冷 / 热 / 雨 / 风）", () => {
  const widgetModule = require(path.join(ARTIFACT_DIR, "ui", "widget.js"));
  const base = {
    revision: 0,
    widgetIcon: "unknown",
    widgetTemp: "11°C",
    widgetDesc: "阴",
    widgetHints: [],
    widgetBadge: "",
  };
  const cases = [
    { text: "今天较冷", kind: "cold", color: "#3b82f6" },
    { text: "今天较热", kind: "hot", color: "#f97316" },
    { text: "今天有雨", kind: "rain", color: "#3b82f6" },
    { text: "今天风大", kind: "wind", color: "#64748b" },
  ];
  for (const item of cases) {
    const html = widgetModule.widgetHtml(
      { ...base, widgetHints: [item.text] },
      { slideIndex: 1 },
    );
    assert.ok(html.includes(`aw-reminder--${item.kind}`), `${item.text} 图标类型`);
    assert.ok(html.includes("aw-reminder-icon"));
    assert.ok(html.includes("aw-reminder-text"));
    assert.ok(html.includes(item.text));
    assert.ok(widgetModule.WIDGET_CSS.includes(item.color), `${item.text} 图标颜色`);
  }
  // 紧凑高度 + 天气描述蓝色 / 温度深色区分
  assert.ok(widgetModule.WIDGET_CSS.includes("height: 64px"));
  assert.ok(widgetModule.WIDGET_CSS.includes("color: #3b82f6"));
  assert.ok(widgetModule.WIDGET_CSS.includes("color: #202124"));
  // 尺寸规范：定值 240×64（不再随内容伸缩），窄屏用 max-width 夹紧
  assert.equal(widgetModule.WIDGET_WIDTH, 240);
  assert.equal(widgetModule.WIDGET_HEIGHT, 64);
  assert.ok(widgetModule.WIDGET_CSS.includes("width: 240px"));
  assert.ok(widgetModule.WIDGET_CSS.includes("height: 64px"));
  assert.ok(widgetModule.WIDGET_CSS.includes("max-width: min(240px, calc(100vw - 28px))"));
  assert.ok(!widgetModule.WIDGET_CSS.includes("max-content"));
  assert.ok(!widgetModule.WIDGET_CSS.includes("aw-slide--sizer"));
  // 右上角定位
  assert.ok(widgetModule.WIDGET_CSS.includes("right: 14px"));
  assert.ok(widgetModule.WIDGET_CSS.includes("left: auto"));
  assert.ok(widgetModule.WIDGET_CSS.includes("top: 12px"));
  assert.ok(widgetModule.WIDGET_CSS.includes("top: 110px"));
  assert.ok(widgetModule.WIDGET_CSS.includes("top: 88px"));
});

// ---------------------------------------------------------------------------
// 6. 详情 Modal 分页：导航切换 / 页面内容 / 标题同步
// ---------------------------------------------------------------------------

test("Modal 分页：导航文案「空气」、切换只切 class（仅换滚动容器实例）、标题同步", async () => {
  const env = createFakeAnno();
  const restore = mockHttps(okHttp());
  const plugin = loadPlugin();
  try {
    await plugin.initialize(env.anno);
    env.makeReady();
    await waitFor(() => widgetsOf(env).length === 1, 2000, "浮窗挂载");
    const widget = currentWidget(env);
    await waitFor(() => widget.innerHTML.includes("15°"), 2000, "数据就绪");
    widget.listenerEvents[0].callback({ type: "click" });
    await waitFor(
      () => env.modals.created.length === 1 && env.modals.created[0].visible,
      2000,
      "Modal 打开",
    );
    const modal = env.modals.created[0];
    const container = modal.container;
    const tabs = container.stubs(".tab");
    assert.equal(tabs.length, 5, "应有 5 个导航标签");
    assert.equal(container.stub(".tab--air span").textContent, "空气", "导航文案统一为 空气");

    // 初始：今日页激活，四个分页隐藏
    assert.equal(await tabs[0].hasClass("tab--active"), true);
    assert.equal(modal.titles[modal.titles.length - 1], "天气 · 今日");
    assert.equal(await container.stub(".awc-today").hasClass("awu-hidden"), false);
    assert.equal(await container.stub('[data-page="future"]').hasClass("awu-page--visible"), false);

    // 分页内容已按真实数据渲染（今日页句柄之外的分页用 innerHTML）
    assert.ok(container.stub('[data-page="future"]').innerHTML.includes("awu-day"));
    assert.ok(container.stub('[data-page="future"]').innerHTML.includes("未来"));
    assert.ok(container.stub('[data-page="trend"]').innerHTML.includes("awu-chart__svg"));
    assert.ok(container.stub('[data-page="air"]').innerHTML.includes("awu-pollutant"));
    const hostDiv = container.created.find((el) => el.tag === "div");
    assert.ok(hostDiv.innerHTML.includes('data-page="future"'), "分页标记已插入负责人 HTML");
    assert.ok(hostDiv.innerHTML.includes('data-page="setting"'));
    assert.ok(hostDiv.innerHTML.includes('data-setting="refresh"'), "设置页静态控件已渲染");
    assert.ok(hostDiv.innerHTML.includes('data-setting="reminders"'));
    assert.ok(hostDiv.innerHTML.includes('data-value="10"'));

    const createdBefore = container.created.length;
    const clearCallsBefore = container.clearCalls;
    const htmlCallsBefore = container.htmlCalls.length;
    const textsBefore = container.stub(".awc-hero__temp").innerHTML;

    // 点击「未来」标签
    tabs[1].listenerEvents[0].callback({ type: "click" });
    await waitFor(
      async () => (await container.stub('[data-page="future"]').hasClass("awu-page--visible")) === true,
      2000,
      "切到未来页",
    );
    assert.equal(await tabs[1].hasClass("tab--active"), true);
    assert.equal(await tabs[0].hasClass("tab--active"), false);
    assert.equal(await container.stub(".awc-today").hasClass("awu-hidden"), true);
    assert.equal(await container.stub(".details").hasClass("awu-hidden"), true);
    assert.equal(modal.titles[modal.titles.length - 1], "天气 · 未来");

    // 再点「空气」：只切 class / 标题，不重建页面内容；
    // 每次切换只新建一个 .awu-scroll 包裹层（把同一内容搬进新实例 → scrollTop 恒为 0）
    tabs[3].listenerEvents[0].callback({ type: "click" });
    await waitFor(
      async () => (await container.stub('[data-page="air"]').hasClass("awu-page--visible")) === true,
      2000,
      "切到空气页",
    );
    assert.equal(await container.stub('[data-page="future"]').hasClass("awu-page--visible"), false);
    assert.equal(modal.titles[modal.titles.length - 1], "天气 · 空气");
    assert.equal(container.clearCalls, clearCallsBefore, "分页切换不应清空/重建内容");
    assert.equal(container.htmlCalls.length, htmlCallsBefore, "分页切换不应重写内容 HTML");
    assert.equal(container.stub(".awc-hero__temp").innerHTML, textsBefore, "页面内容句柄保持有效");
    const newWrappers = container.created.slice(createdBefore);
    assert.equal(newWrappers.length, 2, "两次分页切换各新建一个滚动容器实例");
    assert.ok(
      newWrappers.every((el) => el.classes.has("awu-scroll") && el.attrs.get("tabindex") === "0"),
      "新建的只能是 .awu-scroll 滚动容器（不重建页面节点）",
    );

    // 切回今日：今日页四个 section 恢复显示，分页隐藏
    tabs[0].listenerEvents[0].callback({ type: "click" });
    await waitFor(
      async () => (await container.stub(".awc-today").hasClass("awu-hidden")) === false,
      2000,
      "切回今日页",
    );
    assert.equal(await container.stub('[data-page="air"]').hasClass("awu-page--visible"), false);
    assert.equal(modal.titles[modal.titles.length - 1], "天气 · 今日");
  } finally {
    await plugin.destroy();
    restore();
  }
});

// ---------------------------------------------------------------------------
// 7. 设置页：保存 / 生效 / 回显
// ---------------------------------------------------------------------------

test("设置页：点击按钮 → 立即保存 anno.storage、刷新间隔生效、浮窗提醒关闭", async () => {
  const env = createFakeAnno();
  const restore = mockHttps(okHttp());
  const plugin = loadPlugin();
  const timers = trackIntervals();
  try {
    await plugin.initialize(env.anno);
    env.makeReady();
    await waitFor(() => widgetsOf(env).length === 1, 2000, "浮窗挂载");
    const widget = currentWidget(env);
    await waitFor(() => widget.innerHTML.includes("15°"), 2000, "数据就绪");
    // 提醒默认开启：aria-label 列出天气主体 + 全部本地提示（轮播按 4.5s 依次显示，默认帧只画天气主体）
    assert.ok(
      String(widget.attrs.get("aria-label") || "").includes("今天较冷"),
      "默认开启浮窗提醒（体感 10.9 → 今天较冷）",
    );
    assert.equal(timers.active(10 * 60 * 1000).length, 1, "默认 10 分钟刷新定时器");

    widget.listenerEvents[0].callback({ type: "click" });
    await waitFor(
      () => env.modals.created.length === 1 && env.modals.created[0].visible,
      2000,
      "Modal 打开",
    );
    const container = env.modals.created[0].container;
    // 默认回显：10 分钟 + 开启
    assert.equal(
      await container.stub('[data-setting="refresh"][data-value="10"]').hasClass("awu-seg__btn--active"),
      true,
    );
    assert.equal(
      await container.stub('[data-setting="reminders"][data-value="on"]').hasClass("awu-seg__btn--active"),
      true,
    );
    assert.equal(container.stub(".awu-setting__location").textContent, "海口美兰区");
    assert.equal(container.stub(".awu-setting__state").textContent, "实时数据");

    // 改刷新间隔：30 分钟
    const refresh30 = container.stub('[data-setting="refresh"][data-value="30"]');
    assert.equal(refresh30.listenerEvents.length, 1);
    refresh30.listenerEvents[0].callback({ type: "click" });
    await waitFor(
      () => env.storageData.get("weather.settings.v1")?.refreshMinutes === 30,
      2000,
      "保存 30 分钟",
    );
    await waitFor(
      async () => (await refresh30.hasClass("awu-seg__btn--active")) === true,
      2000,
      "设置页回显 30 分钟",
    );
    assert.equal(
      await container.stub('[data-setting="refresh"][data-value="10"]').hasClass("awu-seg__btn--active"),
      false,
    );
    assert.equal(timers.active(30 * 60 * 1000).length, 1, "刷新定时器改为 30 分钟");
    assert.equal(timers.active(10 * 60 * 1000).length, 0, "旧 10 分钟定时器已清理");
    assert.ok(env.logs.some((l) => l.message.includes("天气更新间隔已调整为 30 分钟")));

    // 关闭浮窗提醒：立即写入存储，浮窗立即只剩天气主体
    const remindersOff = container.stub('[data-setting="reminders"][data-value="off"]');
    remindersOff.listenerEvents[0].callback({ type: "click" });
    await waitFor(
      () => env.storageData.get("weather.settings.v1")?.widgetReminders === false,
      2000,
      "保存关闭提醒",
    );
    await waitFor(
      async () => (await remindersOff.hasClass("awu-seg__btn--active")) === true,
      2000,
      "设置页回显关闭提醒",
    );
    await waitFor(() => !widget.innerHTML.includes("今天较冷"), 2000, "浮窗移除提醒内容");
    assert.equal(widget.innerHTML.includes("aw-reminder"), false);
    assert.equal(
      (widget.attrs.get("aria-label") || "").includes("今天"),
      false,
      "浮窗无障碍标签同步去掉提醒",
    );
    assert.ok(env.logs.some((l) => l.message.includes("浮窗天气提醒已关闭")));
    assert.deepEqual(env.storageData.get("weather.settings.v1"), {
      refreshMinutes: 30,
      widgetReminders: false,
    });
  } finally {
    timers.restore();
    await plugin.destroy();
    restore();
  }
});

test("初始化时读取已保存设置：刷新间隔 30 分钟 + 浮窗提醒关闭（正确回显）", async () => {
  const env = createFakeAnno();
  env.storageData.set("weather.settings.v1", { refreshMinutes: 30, widgetReminders: false });
  const restore = mockHttps(okHttp());
  const plugin = loadPlugin();
  const timers = trackIntervals();
  try {
    await plugin.initialize(env.anno);
    env.makeReady();
    await waitFor(() => widgetsOf(env).length === 1, 2000, "浮窗挂载");
    const widget = currentWidget(env);
    await waitFor(() => widget.innerHTML.includes("15°"), 2000, "数据就绪");
    // 已保存设置立即生效：30 分钟定时器、浮窗不显示提醒
    assert.equal(timers.active(30 * 60 * 1000).length, 1, "按已保存间隔启动定时刷新");
    assert.equal(timers.active(10 * 60 * 1000).length, 0);
    assert.equal(widget.innerHTML.includes("今天较冷"), false, "浮窗提醒已关闭");
    assert.equal(widget.innerHTML.includes("aw-reminder"), false);

    widget.listenerEvents[0].callback({ type: "click" });
    await waitFor(
      () => env.modals.created.length === 1 && env.modals.created[0].visible,
      2000,
      "Modal 打开",
    );
    const container = env.modals.created[0].container;
    assert.equal(
      await container.stub('[data-setting="refresh"][data-value="30"]').hasClass("awu-seg__btn--active"),
      true,
      "设置页回显 30 分钟",
    );
    assert.equal(
      await container.stub('[data-setting="reminders"][data-value="off"]').hasClass("awu-seg__btn--active"),
      true,
      "设置页回显关闭提醒",
    );
  } finally {
    timers.restore();
    await plugin.destroy();
    restore();
  }
});

test("交互回归：查看完整预报跳未来页、提醒卡展开正文、设置页角落来源展示", async () => {
  const env = createFakeAnno();
  const restore = mockHttps(okHttp());
  const plugin = loadPlugin();
  try {
    await plugin.initialize(env.anno);
    env.makeReady();
    await waitFor(() => widgetsOf(env).length === 1, 2000, "浮窗挂载");
    await waitFor(() => currentWidget(env).innerHTML.includes("15°"), 2000, "数据就绪");
    currentWidget(env).listenerEvents[0].callback({ type: "click" });
    await waitFor(() => env.modals.created.length === 1 && env.modals.created[0].visible, 2000, "Modal 打开");
    const modal = env.modals.created[0];
    const container = modal.container;

    // 1) 查看完整预报 -> 跳未来页
    const link = container.stub(".hourly__link");
    assert.equal(link.listenerEvents.length, 1, "查看完整预报已绑定 click");
    link.listenerEvents[0].callback({ type: "click" });
    await waitFor(async () => (await container.stub('[data-page="future"]').hasClass("awu-page--visible")) === true, 2000, "切到未来页");
    assert.equal(modal.titles[modal.titles.length - 1], "天气 · 未来");

    // 2) 切回今日并触发提醒卡点击（未配 Key 时无官方正文，data-expandable=0，不应展开）
    container.stubs(".tab")[0].listenerEvents[0].callback({ type: "click" });
    await waitFor(async () => (await container.stub(".alert").hasClass("awu-hidden")) === false, 2000, "回今日页");
    const alertEl = container.stub(".alert");
    assert.equal(await alertEl.getAttribute("data-expandable"), "0");
    alertEl.listenerEvents[0].callback({ type: "click" });
    await flutter(30);
    assert.equal(await alertEl.hasClass("alert--expanded"), false, "无官方正文时不展开");
    assert.equal(container.stub(".awc-alert-src").textContent, "本地提示");

    // 3) 设置页角落来源标注已写入
    container.stubs(".tab")[4].listenerEvents[0].callback({ type: "click" });
    await waitFor(async () => (await container.stub('[data-page="setting"]').hasClass("awu-page--visible")) === true, 2000, "切到设置页");
    assert.ok(container.stub(".awu-setting__attribution").textContent.includes("和风天气"));
    assert.equal(container.stub(".awu-setting__alarm").textContent, "当前无生效预警");
    const about = container.stub('[data-page="about"]');
    const settings = container.stub('[data-page="setting"]');
    container.stub(".awu-about__open").listenerEvents[0].callback({ type: "click" });
    await waitFor(async () => (await about.hasClass("awu-page--visible")) && !(await settings.hasClass("awu-page--visible")), 2000, "进入关于");
    assert.ok(await container.stubs(".tab")[4].hasClass("tab--active"));
    container.stub(".awu-about__back").listenerEvents[0].callback({ type: "click" });
    await waitFor(async () => (await settings.hasClass("awu-page--visible")) && !(await about.hasClass("awu-page--visible")), 2000, "返回设置");
  } finally {
    await plugin.destroy();
    restore();
  }
});
// ---------------------------------------------------------------------------
// 执行
// ---------------------------------------------------------------------------

(async () => {
  let failed = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      console.log(`  ok  ${name}`);
    } catch (error) {
      failed += 1;
      console.error(`  FAIL ${name}`);
      console.error(`       ${error && error.stack ? error.stack : error}`);
    }
  }
  console.log(`\nweather-plugin：${tests.length - failed}/${tests.length} 通过`);
  process.exit(failed > 0 ? 1 : 0);
})();
