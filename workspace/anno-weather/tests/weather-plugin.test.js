/**
 * 插件生命周期 / 浮窗 / Modal 的单元测试。
 * ---------------------------------------------------------------------------
 * 用假 AnnoAPI（tests/helpers/fake-anno.js）模拟宿主；网络用 node:https 的
 * mock 顶替（插件通过 Node https 取数，与真实运行同一条代码路径）。
 * 真实 Electron + 真实 DOM 的验证见 scripts/devkit-e2e.js。
 */

"use strict";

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
    assert.equal(modal.options.height, 940);
    assert.equal(modal.visible, true, "click 之后 Modal 应该可见");
    assert.equal(modal.container.clearCalls, 1);

    // 1) 注入负责人 CSS 的 <style>；2) 注入负责人 HTML 的 div
    const styleEl = modal.container.created.find((el) => el.tag === "style");
    assert.ok(styleEl, "应创建 <style> 元素承载负责人 CSS");
    assert.ok(styleEl.textContent.includes(".anno-weather-ui .weather-ui"));
    assert.ok(styleEl.textContent.includes("AnnoWeather Noto Sans SC"));
    const hostDiv = modal.container.created.find((el) => el.tag === "div");
    assert.ok(hostDiv.innerHTML.includes('class="weather-ui"'));
    assert.ok(hostDiv.innerHTML.includes("hero__temp"));
    assert.ok(hostDiv.innerHTML.includes("wx-hero-clear"), "应追加扩展天气符号");
    assert.equal(modal.container.appended.length, 2);

    // 数据写入：主温度保留 degree 环；小时/详情按真实数据写
    assert.ok(modal.container.stub(".hero__temp").innerHTML.includes("15"));
    assert.ok(modal.container.stub(".hero__temp").innerHTML.includes("degree"));
    assert.equal(modal.container.stub(".hero__pill").textContent, "多云");
    assert.equal(modal.container.stubs(".detail-tile__sub")[0].textContent, "04:00 后有雨，预计 1.3 mm");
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
    assert.ok(modal.container.stub(".hero__temp").innerHTML.includes("15"));

    // 数据变化后再刷新一次：已打开的 Modal 不应重建内容，只更新文字
    temperature = 22.4;
    await mainModule.__internals.refresh("test");
    await waitFor(
      () => modal.container.stub(".hero__temp").innerHTML.includes("22"),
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
    assert.equal(modal.container.stub(".hero__pill").textContent, "暂不可用");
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
    assert.ok(modal.container.stub(".hero__summary").innerHTML.includes("显示缓存数据"));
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
