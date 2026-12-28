/**
 * 测试用的假 AnnoAPI / 假 DOM / 假 Modal。
 * ---------------------------------------------------------------------------
 * 只实现本插件实际用到的那一小面 SDK 行为（方法名与语义按 SDK 类型）：
 *   - logger / storage / events / mainwindow.webview.{readyState,dom} / createModal
 * 真正的 DOM 行为（样式、SVG、字体、鼠标点击）由真实 Electron 运行验证覆盖，
 * 见 scripts/devkit-e2e.js 与 docs/screenshots/。
 */

"use strict";

const { EventEmitter } = require("node:events");

/** 各选择器在负责人 HTML 里的元素个数（container.querySelectorAll 用） */
const SELECTOR_COUNTS = {
  ".tab": 5,
  ".hour__label": 6,
  ".hour__temp": 6,
  ".hour__icon": 6,
  ".hour__icon use": 6,
  ".hour__icon svg": 6,
  ".hourly__chart path": 2,
  ".hourly__chart circle": 6,
  ".detail-tile__sub": 4,
  ".footer__item--source span": 1,
  ".footer__item--updated span": 2,
};

function createFakeElement(tag) {
  const classes = new Set();
  const el = {
    tag,
    attrs: new Map(),
    classes,
    textContent: "",
    innerHTML: "",
    children: [],
    listenerEvents: [],
    unsubscribeCalls: 0,
    removed: false,
    async setAttribute(name, value) {
      el.attrs.set(String(name), String(value));
    },
    async getAttribute(name) {
      return el.attrs.has(name) ? el.attrs.get(name) : null;
    },
    async removeAttribute(name) {
      el.attrs.delete(String(name));
    },
    async setTextContent(value) {
      el.textContent = String(value);
    },
    async getTextContent() {
      return el.textContent;
    },
    async setInnerHTML(value) {
      el.innerHTML = String(value);
    },
    async getInnerHTML() {
      return el.innerHTML;
    },
    async appendChild(child) {
      el.children.push(child);
      child.parent = el;
    },
    async remove() {
      el.removed = true;
    },
    async addClass(name) {
      classes.add(String(name));
    },
    async removeClass(name) {
      classes.delete(String(name));
    },
    async hasClass(name) {
      return classes.has(String(name));
    },
    async setStyle() {},
    async addEventListener(event, callback) {
      const record = { event, callback, off: false };
      el.listenerEvents.push(record);
      return async () => {
        record.off = true;
        el.unsubscribeCalls += 1;
      };
    },
  };
  return el;
}

function findById(node, id) {
  for (const child of node.children) {
    if (child.attrs && child.attrs.get("id") === id) return child;
    const nested = findById(child, id);
    if (nested) return nested;
  }
  return null;
}

/** 假公告页 DOM 宿主：只有 documentElement 与其直接子节点（浮窗与样式） */
function createFakeDom() {
  const root = createFakeElement("html");
  const dom = {
    async getRoot() {
      return root;
    },
    async createElement(tag) {
      return createFakeElement(tag);
    },
    async querySelector(selector) {
      if (selector.startsWith("#")) return findById(root, selector.slice(1));
      const attrMatch = /^\[([a-z-]+)="([^"]+)"\]$/.exec(selector);
      if (attrMatch) {
        for (const child of root.children) {
          if (child.attrs && child.attrs.get(attrMatch[1]) === attrMatch[2]) return child;
        }
      }
      return null;
    },
    async querySelectorAll() {
      return [];
    },
    async getBodyText() {
      return "";
    },
  };
  return { dom, root };
}

/** 假 Modal 受控容器：querySelector/All 返回按选择器预置数量的桩元素 */
function createFakeContainer() {
  const single = new Map();
  const many = new Map();
  const container = {
    created: [],
    appended: [],
    clearCalls: 0,
    htmlCalls: [],
    async clear() {
      container.clearCalls += 1;
      container.appended.length = 0;
    },
    async text() {},
    async html(value) {
      container.htmlCalls.push(value);
    },
    async getHTML() {
      return "";
    },
    async createElement(tag) {
      const el = createFakeElement(tag);
      container.created.push(el);
      return el;
    },
    async appendChild(child) {
      container.appended.push(child);
    },
    async querySelector(selector) {
      if (!single.has(selector)) single.set(selector, createFakeElement("div"));
      return single.get(selector);
    },
    async querySelectorAll(selector) {
      if (!many.has(selector)) {
        const count = SELECTOR_COUNTS[selector] ?? 0;
        many.set(
          selector,
          Array.from({ length: count }, () => createFakeElement("div")),
        );
      }
      return many.get(selector);
    },
    stub(selector) {
      return single.get(selector) ?? null;
    },
    stubs(selector) {
      return many.get(selector) ?? [];
    },
  };
  return container;
}

/** 假 anno.createModal：遵守 SDK 的「每插件最多一个未销毁 Modal」规则 */
function createModalFactory() {
  const state = { active: null, created: [] };
  function create(options) {
    if (state.active && !state.active.destroyed) {
      const error = new Error("modal already exists for this plugin; call destroy() first");
      error.name = "AnnoModalError";
      error.code = "modal-already-exists";
      throw error;
    }
    const modal = {
      options,
      destroyed: false,
      visible: false,
      showCalls: 0,
      hideCalls: 0,
      destroyCalls: 0,
      container: createFakeContainer(),
      async show() {
        modal.visible = true;
        modal.showCalls += 1;
      },
      async hide() {
        modal.visible = false;
        modal.hideCalls += 1;
      },
      async toggle() {
        modal.visible = !modal.visible;
      },
      async isVisible() {
        return modal.visible;
      },
      titles: [],
      async setTitle(title) {
        modal.titles.push(String(title));
      },
      async setSize() {},
      async destroy() {
        modal.destroyed = true;
        modal.destroyCalls += 1;
        if (state.active === modal) state.active = null;
      },
    };
    state.active = modal;
    state.created.push(modal);
    return modal;
  }
  return { create, state };
}

function createFakeAnno() {
  const logs = [];
  const pushLog = (level) => (...args) => {
    logs.push({ level, message: args.map((a) => String(a)).join(" ") });
  };
  const storageData = new Map();
  const eventListeners = new Map();
  const { dom, root } = createFakeDom();
  const modalFactory = createModalFactory();

  const readyState = {
    pageGeneration: 1,
    navigationId: "nav-1",
    sessionId: "session-1",
    domSessionReady: true,
    businessReady: false,
    mountAllowed: false,
    reason: "business-not-ready",
    businessReadyAt: null,
  };

  const anno = {
    pluginId: "anno-weather",
    logger: {
      debug: pushLog("debug"),
      info: pushLog("info"),
      warn: pushLog("warn"),
      error: pushLog("error"),
    },
    config: {},
    text: { current: "", refresh: async () => "" },
    mainwindow: {
      async show() {},
      async hide() {},
      async isVisible() {
        return true;
      },
      webview: {
        async reload() {},
        url: "http://localhost/anno",
        readyState,
        dom,
      },
    },
    createModal: modalFactory.create,
    storage: {
      async get(key) {
        return storageData.has(key) ? storageData.get(key) : undefined;
      },
      async set(key, value) {
        storageData.set(key, JSON.parse(JSON.stringify(value)));
      },
      async delete(key) {
        storageData.delete(key);
      },
      async clear() {
        storageData.clear();
      },
      async keys() {
        return [...storageData.keys()];
      },
    },
    events: {
      on(event, callback) {
        if (!eventListeners.has(event)) eventListeners.set(event, []);
        eventListeners.get(event).push(callback);
        return () => {
          const list = eventListeners.get(event) || [];
          const index = list.indexOf(callback);
          if (index >= 0) list.splice(index, 1);
        };
      },
      off(event, callback) {
        const list = eventListeners.get(event) || [];
        const index = list.indexOf(callback);
        if (index >= 0) list.splice(index, 1);
      },
      listenerCount(event) {
        return (eventListeners.get(event) || []).length;
      },
    },
    app: {
      version: "1.5.10041",
      buildTime: "2026-12-22T07:25:00.000+08:00",
      platform: "linux",
      isPluginDev: true,
      channel: "dev",
      packaged: false,
    },
  };

  function emit(event, payload) {
    for (const callback of (eventListeners.get(event) || []).slice()) callback(payload);
  }

  /** 让页面进入「两层就绪」并按事件通知（可指定新的 sessionId） */
  function makeReady(options = {}) {
    if (options.sessionId) readyState.sessionId = options.sessionId;
    if (options.pageGeneration) readyState.pageGeneration = options.pageGeneration;
    readyState.domSessionReady = true;
    readyState.businessReady = true;
    readyState.mountAllowed = true;
    readyState.reason = "ok";
    emit("webview:page-ready", { sessionId: readyState.sessionId, pageGeneration: readyState.pageGeneration, navigationId: readyState.navigationId });
    emit("announcement-shell-ready", { pageGeneration: readyState.pageGeneration, navigationId: readyState.navigationId, sessionId: readyState.sessionId, url: "http://localhost/anno", reason: "test", businessReadyAt: Date.now(), repeated: false });
  }

  function makeNotReady() {
    readyState.domSessionReady = false;
    readyState.businessReady = false;
    readyState.mountAllowed = false;
    readyState.reason = "no-dom-session";
  }

  return {
    anno,
    logs,
    root,
    readyState,
    storageData,
    emit,
    makeReady,
    makeNotReady,
    modals: modalFactory.state,
    findWidget() {
      return findById(root, "anno-weather-widget");
    },
    findWidgetStyle() {
      return findById(root, "anno-weather-widget-style");
    },
  };
}

/** 把 node:https 的 get 换成按 url 返回固定 body 的 mock；返回还原函数 */
function mockHttps(handler) {
  const https = require("node:https");
  const original = https.get;
  https.get = (url, _options, callback) => {
    const request = new EventEmitter();
    request.destroy = () => {};
    request.end = () => {
      const responseSpec = handler(String(url));
      setImmediate(() => {
        if (!responseSpec) {
          request.emit("error", new Error("mock: network down"));
          return;
        }
        const response = new EventEmitter();
        response.statusCode = responseSpec.status ?? 200;
        response.destroy = () => {};
        callback(response);
        setImmediate(() => {
          response.emit("data", {
            length: responseSpec.body.length,
            toString: () => responseSpec.body,
          });
          response.emit("end");
        });
      });
    };
    return request;
  };
  return () => {
    https.get = original;
  };
}

async function waitFor(condition, timeoutMs = 2000, label = "condition") {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await condition()) return true;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`等待超时：${label}`);
}

function flutter(ms = 20) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = {
  createFakeAnno,
  createFakeElement,
  mockHttps,
  waitFor,
  flutter,
};
