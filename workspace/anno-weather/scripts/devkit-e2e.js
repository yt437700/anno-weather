#!/usr/bin/env node
/**
 * Weather Plugin 真实运行验证（真实 Electron + 真实公告页 + 纯 JS X server）
 * ---------------------------------------------------------------------------
 * 本脚本回答的是「在 DevKit 环境里到底能不能跑起来」：
 *   0. 先执行 scripts/build-plugin.js（tsc → 独立产物目录 <kit>/workspace/plugins/anno-weather/）；
 *      构建失败立即退出，绝不使用旧产物继续验证；
 *   1. 用当前 SDK 仓库构建出的运行时（dist/main.js）搭一个隔离的 DevKit 沙箱：
 *      plugin-config.json（dev + externalPlugins）、devkit-config.json（独立 data 与
 *      plugins 目录指向 <kit>/workspace/plugins —— 也就是 DevKit 实际加载的产物目录）；
 *   2. 起纯 JS X server（node_modules/x11），启动真实 Electron 主程序；
 *   3. 通过短连接 CDP 观察真实 DOM：浮窗挂载 → 真实鼠标点击 → 详情 Modal 打开 →
 *      负责人 HTML 真的渲染出来（字体 / SVG / 数据）→ 关闭 → 再次打开 → 页面 reload
 *      后重新挂载；
 *   4. 退出（SIGTERM）并检查插件卸载日志；
 *   5. 保存主页面浮窗与详情 Modal 的截图到 docs/screenshots/。
 *
 * 依赖（都来自本机已有的 SDK 仓库，只读使用，不改 SDK 仓库任何文件）：
 *   - <SDK>/dist/main.js          当前 SDK 源码构建出的运行时（含 createModal）
 *   - <SDK>/node_modules/electron  Electron 可执行文件
 *   - <SDK>/node_modules/x11       纯 JS X server
 *
 * 用法：node scripts/devkit-e2e.js
 * 环境变量：ANNO_SDK_REPO（默认 /data/projects/annoapp-electron/anno-elec）
 */

"use strict";

const fs = require("fs");
const path = require("path");
const net = require("net");
const http = require("http");
const crypto = require("crypto");
const { spawn, spawnSync } = require("child_process");
const { createRequire } = require("node:module");

/** 插件工程根：workspace/anno-weather */
const ROOT = path.resolve(__dirname, "..");
/** Weather Plugin 工作区根（同时也是 DevKit 根：data/、workspace/plugins/、scripts/ 都在这） */
const REPO_ROOT = path.resolve(ROOT, "..", "..");
const SDK_REPO = process.env.ANNO_SDK_REPO || "/data/projects/annoapp-electron/anno-elec";
const SDK_MAIN_JS = path.join(SDK_REPO, "dist", "main.js");
const SDK_NODE_MODULES = path.join(SDK_REPO, "node_modules");
const ELECTRON_BIN = path.join(SDK_NODE_MODULES, "electron", "dist", "electron");

/**
 * 隔离沙箱（运行时副本 / 报告；gitignore）。
 * 放在工作区根（DevKit 根）而不是插件源码工程里，避免源码目录出现构建/运行临时文件。
 */
const PLUGIN_ID = "anno-weather";
const SANDBOX = path.join(REPO_ROOT, ".devkit");
const RUNTIME_DIR = path.join(SANDBOX, "dist");
const ARTIFACTS_DIR = path.join(SANDBOX, "artifacts");
const DEVKIT_CONFIG_PATH = path.join(SANDBOX, "devkit-config.json");
/** DevKit 的真实数据目录与插件工作区（工作区根下） */
const DATA_DIR = path.join(REPO_ROOT, "data");
const PLUGINS_DIR = path.join(REPO_ROOT, "workspace", "plugins");
/** 本插件的独立产物目录 = DevKit 实际加载的插件目录（scripts/build-plugin.js 的输出） */
const ARTIFACT_DIR = path.join(PLUGINS_DIR, PLUGIN_ID);
/** 验证截图（工作区根 docs/screenshots） */
const SCREENSHOT_DIR = path.join(REPO_ROOT, "docs", "screenshots");
const CDP_PORT = Number(process.env.ANNO_WEATHER_E2E_CDP_PORT || 9455);
const X_DISPLAY = ":99";
const X_WIDTH = 2200;
const X_HEIGHT = 1080;
const T0 = Date.now();

const requireFromSdk = createRequire(path.join(SDK_NODE_MODULES, "_resolve.js"));

const results = [];
const log = (message) =>
  process.stdout.write(`[weather-e2e ${((Date.now() - T0) / 1000).toFixed(1)}s] ${message}\n`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function record(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail || "" });
  log((ok ? "  ok   " : "  FAIL ") + name + (detail ? "： " + detail : ""));
}

function fatal(code, message) {
  log("ERROR " + message);
  process.exit(code);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function readText(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/** 只读 offset 之后的新内容（app.log 追加写；历史运行的事件不能当作本次结果） */
function readTextSince(file, offset) {
  try {
    const buffer = fs.readFileSync(file);
    return buffer.subarray(Math.min(offset, buffer.length)).toString("utf8");
  } catch {
    return "";
  }
}

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(abs));
    else out.push(abs);
  }
  return out;
}

async function waitUntil(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
      last = "false";
    } catch (error) {
      last = String(error && error.message ? error.message : error);
    }
    await sleep(250);
  }
  throw new Error(`等待超时（${timeoutMs}ms）：${label}；最后=${last}`);
}

// ---------------------------------------------------------------------------
// 纯 JS X server
// ---------------------------------------------------------------------------

async function startDisplay() {
  const sock = `/tmp/.X11-unix/X99`;
  ensureDir("/tmp/.X11-unix");
  try {
    fs.rmSync(sock, { force: true });
  } catch {}
  const xserver = requireFromSdk("x11/lib/xserver");
  const server = new xserver.XServer({ width: X_WIDTH, height: X_HEIGHT });
  const tcp = net.createServer((socket) => {
    socket.on("error", () => {});
    try {
      server.addClientStream(socket);
    } catch {}
  });
  tcp.on("error", () => {});
  await new Promise((resolve, reject) => {
    tcp.once("listening", resolve);
    tcp.once("error", reject);
    tcp.listen(sock);
  });
  return {
    display: X_DISPLAY,
    stop() {
      try {
        tcp.close();
      } catch {}
      try {
        fs.rmSync(sock, { force: true });
      } catch {}
    },
  };
}

// ---------------------------------------------------------------------------
// 隔离 DevKit 沙箱
// ---------------------------------------------------------------------------

function prepareSandbox() {
  fs.rmSync(SANDBOX, { recursive: true, force: true });
  ensureDir(RUNTIME_DIR);
  ensureDir(ARTIFACTS_DIR);
  ensureDir(SCREENSHOT_DIR);
  ensureDir(DATA_DIR);
  ensureDir(PLUGINS_DIR);

  // 0) 运行时的第三方依赖（x11 被主程序直接 require）：用符号链接指向 SDK 的 node_modules
  //    （只读使用，不复制、不修改 SDK 仓库）
  try {
    fs.symlinkSync(SDK_NODE_MODULES, path.join(SANDBOX, "node_modules"), "dir");
  } catch {
    // 已存在（重复运行时）
  }

  // 1) 运行时（SDK 当前源码构建出的单文件运行时；只读复制，不修改 SDK 仓库）
  fs.copyFileSync(SDK_MAIN_JS, path.join(RUNTIME_DIR, "main.js"));

  // 2) plugin-config.json：dev 渠道 + 外部插件开关（DevKit 的同款判据）
  const version = require(path.join(SDK_REPO, "package.json")).version || "0.0.0";
  fs.writeFileSync(
    path.join(RUNTIME_DIR, "plugin-config.json"),
    JSON.stringify(
      {
        pluginSystem: true,
        externalPlugins: true,
        channel: "dev",
        edition: "enhanced",
        version,
        generatedAt: new Date().toISOString(),
        generator: "anno-weather/scripts/devkit-e2e.js",
      },
      null,
      2,
    ) + "\n",
  );
  // 运行时的 package.json（appPath 兜底身份；渠道以 plugin-config.json 为准）
  fs.writeFileSync(
    path.join(RUNTIME_DIR, "package.json"),
    JSON.stringify(
      { name: "anno-elec", version, main: "main.js", annoElec: { edition: "enhanced", channel: "dev" } },
      null,
      2,
    ) + "\n",
  );

  // 3) devkit-config.json：把数据目录与外部插件目录指到 DevKit 的真实目录（与 DevKit 的
  //    scripts/write-runtime-config.sh 写入的内容等价；工作区内的 DevKit 缺 runtime，改用
  //    E2E 配置入口 ANNO_ELEC_E2E_DEVKIT_CONFIG 传入）
  fs.writeFileSync(
    DEVKIT_CONFIG_PATH,
    JSON.stringify(
      {
        enabled: true,
        channel: "dev",
        version,
        dataDir: DATA_DIR,
        externalPluginsDir: PLUGINS_DIR,
        generatedAt: new Date().toISOString(),
        generator: "anno-weather/scripts/devkit-e2e.js",
      },
      null,
      2,
    ) + "\n",
  );

  // 4) 本插件的编译产物由 scripts/build-plugin.js 直接输出到 DevKit 加载目录：
  //    <plugins>/<插件ID>/{main.js, weather/*.js, ui/*.js}
  //    这里只校验它存在（不复制、不修改），保证 DevKit 加载的就是刚刚编译的产物。
  if (!fs.existsSync(path.join(ARTIFACT_DIR, "main.js"))) {
    throw new Error("缺少插件编译产物：" + path.join(ARTIFACT_DIR, "main.js") + "（先 npm run build）");
  }

  // 4.1) 清掉本插件的存储（anno.storage 落盘文件），让本次验证从冷启动开始（避免旧缓存干扰）
  try {
    fs.rmSync(path.join(DATA_DIR, "plugin-data", `${PLUGIN_ID}.json`), { force: true });
  } catch {
    // 不存在也无所谓
  }

  // 5) 预置 zone（真实教室已配置过区间；否则公告页自己的 zoneModal 会全屏遮罩）。
  //    已存在的 app-config.json 不覆盖（保留用户配置）。
  const appConfigPath = path.join(DATA_DIR, "app-config.json");
  if (!fs.existsSync(appConfigPath)) {
    fs.writeFileSync(
      appConfigPath,
      JSON.stringify({ zone: "zone1", schoolCode: "weather-e2e" }, null, 2) + "\n",
    );
  }

  return { logFile: path.join(DATA_DIR, "logs", "app.log") };
}

// ---------------------------------------------------------------------------
// 启动 Electron
// ---------------------------------------------------------------------------

function startElectron(display) {
  ensureDir(ARTIFACTS_DIR);
  const outFile = path.join(ARTIFACTS_DIR, "electron-stdout.log");
  const errFile = path.join(ARTIFACTS_DIR, "electron-stderr.log");
  const outFd = fs.openSync(outFile, "w");
  const errFd = fs.openSync(errFile, "w");
  const child = spawn(
    ELECTRON_BIN,
    [
      path.join(RUNTIME_DIR, "main.js"),
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--disable-software-rasterizer",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=" + CDP_PORT,
    ],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        DISPLAY: display,
        ELECTRON_DISABLE_SECURITY_WARNINGS: "1",
        ANNO_APP_LOG_LEVEL: "info",
        ANNO_ELEC_E2E_DEVKIT_CONFIG: DEVKIT_CONFIG_PATH,
      },
      stdio: ["ignore", outFd, errFd],
    },
  );
  child.on("exit", () => {
    try {
      fs.closeSync(outFd);
    } catch {}
    try {
      fs.closeSync(errFd);
    } catch {}
  });
  return {
    child,
    outFile,
    errFile,
    terminate() {
      return new Promise((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) {
          resolve({ exitCode: child.exitCode, signal: child.signalCode });
          return;
        }
        let settled = false;
        const done = (info) => {
          if (settled) return;
          settled = true;
          resolve(info);
        };
        child.once("exit", (code, signal) => done({ exitCode: code, signal }));
        try {
          child.kill("SIGTERM");
        } catch {}
        setTimeout(() => {
          if (child.exitCode !== null || child.signalCode !== null) return;
          try {
            child.kill("SIGKILL");
          } catch {}
          setTimeout(() => done({ exitCode: null, signal: "SIGKILL" }), 1000);
        }, 8000).unref();
      });
    },
  };
}

// ---------------------------------------------------------------------------
// CDP（短连接：每次用完立刻断开，避免长期挂调试器影响渲染进程）
// ---------------------------------------------------------------------------

function httpGetJson(pathname) {
  return new Promise((resolve, reject) => {
    const req = http.get(
      { host: "127.0.0.1", port: CDP_PORT, path: pathname, timeout: 3000 },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => {
          try {
            resolve(JSON.parse(body));
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("CDP HTTP 超时")));
    req.on("error", reject);
  });
}

async function findPageTarget() {
  const targets = await httpGetJson("/json/list");
  const pages = (targets || []).filter(
    (item) => item.type === "page" && /^https?:/.test(String(item.url || "")),
  );
  if (pages.length === 0) return null;
  const announcement = pages.find((item) => /公告/.test(String(item.title || "")));
  return announcement || pages[0];
}

async function withCdp(task) {
  const target = await findPageTarget();
  if (!target) throw new Error("找不到公告页 CDP target");
  const WebSocket = globalThis.WebSocket;
  if (typeof WebSocket !== "function") throw new Error("当前 Node 没有全局 WebSocket（需要 Node 22+）");
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("CDP WebSocket 连接超时")), 15000);
    socket.addEventListener("open", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.addEventListener("error", (event) => {
      clearTimeout(timer);
      reject(new Error("CDP WebSocket 错误：" + (event && event.message ? event.message : "unknown")));
    });
  });
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    let message;
    try {
      message = JSON.parse(String(event.data));
    } catch {
      return;
    }
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    }
  });
  const send = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("CDP " + method + " 超时"));
      }, 20000);
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      socket.send(JSON.stringify({ id, method, params: params || {} }));
    });
  try {
    await send("Runtime.enable");
    return await task(send);
  } finally {
    try {
      socket.close();
    } catch {}
  }
}

async function cdpEval(expression) {
  return withCdp(async (send) => {
    const res = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
    });
    if (res && res.exceptionDetails) {
      throw new Error("页面求值异常：" + JSON.stringify(res.exceptionDetails).slice(0, 300));
    }
    return res && res.result ? res.result.value : undefined;
  });
}

async function cdpClick(x, y) {
  await withCdp(async (send) => {
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x,
      y,
      button: "none",
      clickCount: 0,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
  });
}

async function cdpScreenshot(file, clip) {
  await withCdp(async (send) => {
    await send("Page.enable");
    const params = { format: "png", captureBeyondViewport: false };
    if (clip) params.clip = { ...clip, scale: 1 };
    const res = await send("Page.captureScreenshot", params);
    if (!res || !res.data) throw new Error("Page.captureScreenshot 没有返回数据");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(res.data, "base64"));
  });
}

async function main() {
  if (!fs.existsSync(SDK_MAIN_JS)) fatal(2, "找不到 SDK 运行时：" + SDK_MAIN_JS);
  if (!fs.existsSync(ELECTRON_BIN)) fatal(2, "找不到 Electron 可执行文件：" + ELECTRON_BIN);
  log(`SDK 仓库：${SDK_REPO}`);

  // 0) 先构建（tsc → 独立产物目录）。构建失败立即退出：绝不使用旧产物继续验证。
  log("构建插件（scripts/build-plugin.js → 独立产物目录）…");
  const build = spawnSync(process.execPath, [path.join(ROOT, "scripts", "build-plugin.js")], {
    cwd: ROOT,
    encoding: "utf8",
  });
  if (build.stdout) process.stdout.write(build.stdout);
  if (build.stderr) process.stderr.write(build.stderr);
  if (build.error) fatal(2, "无法启动构建脚本：" + build.error.message);
  if (build.status !== 0) {
    fatal(2, "插件构建失败（exit=" + build.status + "）：已停止验证，不会加载旧产物");
  }
  const buildFinishedAt = Date.now();
  record("插件构建成功（tsc → 独立产物目录）", true, path.relative(REPO_ROOT, ARTIFACT_DIR));

  // 0.1) 源码语言 / 产物隔离检查
  const srcDir = path.join(ROOT, "src");
  const strayJs = listFiles(srcDir).filter((file) => file.endsWith(".js"));
  const legacyDist = fs.existsSync(path.join(ROOT, "dist"));
  const legacySandbox = fs.existsSync(path.join(ROOT, ".devkit"));
  record(
    "源码工程无 JS 业务源码 / 无工程内构建产物（src/*.js、dist/、.devkit/）",
    strayJs.length === 0 && !legacyDist && !legacySandbox,
    JSON.stringify({
      srcJs: strayJs.map((file) => path.relative(ROOT, file)),
      dist: legacyDist,
      devkit: legacySandbox,
    }),
  );
  const artifactRel = path.relative(ROOT, ARTIFACT_DIR);
  record(
    "产物目录在源码工程之外（独立产物目录，DevKit 加载目录）",
    artifactRel.startsWith("..") || path.isAbsolute(artifactRel),
    path.relative(REPO_ROOT, ARTIFACT_DIR),
  );

  // 0.2) 产物完整性：入口 + 每个业务 .ts 对应的 .js + 内联静态资源
  const expectedModules = listFiles(srcDir)
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".d.ts"))
    .map((file) => path.relative(srcDir, file).replace(/\.ts$/, ".js"));
  const missingModules = expectedModules.filter(
    (rel) => !fs.existsSync(path.join(ARTIFACT_DIR, rel)),
  );
  const artifactFiles = listFiles(ARTIFACT_DIR);
  const mainJsPath = path.join(ARTIFACT_DIR, "main.js");
  const mainSha256 = crypto.createHash("sha256").update(fs.readFileSync(mainJsPath)).digest("hex");
  record(
    "编译产物完整（入口 main.js + 全部模块；无 .ts 源码）",
    missingModules.length === 0 && artifactFiles.every((file) => !file.endsWith(".ts")),
    JSON.stringify({
      files: artifactFiles.map((file) => path.relative(ARTIFACT_DIR, file)),
      missing: missingModules,
    }),
  );
  log(`插件产物：${path.relative(REPO_ROOT, ARTIFACT_DIR)}（main.js sha256=${mainSha256.slice(0, 12)}…）`);

  const display = await startDisplay();
  log(`纯 JS X server 就绪 DISPLAY=${X_DISPLAY} ${X_WIDTH}x${X_HEIGHT}`);
  const { logFile } = prepareSandbox();
  log("隔离 DevKit 沙箱已准备：" + path.relative(REPO_ROOT, SANDBOX));
  // 只认本次启动之后新写入的日志（app.log 是追加写的，上一次运行的事件不算）
  const logOffset = fs.existsSync(logFile) ? fs.statSync(logFile).size : 0;
  const readRunLog = () => readTextSince(logFile, logOffset);

  const app = startElectron(display.display);
  let fatalError = null;
  try {
    await waitUntil(() => httpGetJson("/json/version").then(() => true), 60000, "CDP 就绪");
    record("主程序启动 + CDP 端口就绪", true);

    // 插件加载 / 初始化（主程序日志）
    await waitUntil(
      () => /"event":"plugin\.init".*"pluginId":"anno-weather"/.test(readRunLog()),
      90000,
      "anno-weather plugin.init",
    );
    record("DevKit 运行时加载并初始化插件（plugin.init）", true);

    // 确认 DevKit 实际加载的是本次构建产物目录里的入口（宿主日志 modulePath = <id>/main.js，
    // 且初始化发生在本次构建之后）
    const initLine = readRunLog()
      .split("\n")
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter((item) => item && item.event === "plugin.init" && item.pluginId === PLUGIN_ID)
      .pop();
    record(
      "DevKit 实际加载的是独立产物目录的新编译产物（modulePath=anno-weather/main.js，构建后初始化）",
      !!initLine &&
        initLine.modulePath === PLUGIN_ID + "/main.js" &&
        Date.parse(initLine.timestamp) >= buildFinishedAt,
      JSON.stringify({
        modulePath: initLine && initLine.modulePath,
        initializedAt: initLine && initLine.timestamp,
        artifactDir: path.relative(REPO_ROOT, ARTIFACT_DIR),
      }),
    );

    // 等浮窗挂载到真实公告页（就绪事件 + readyState.mountAllowed）
    const widgetInfo = await waitUntil(
      () =>
        cdpEval(`(() => {
          const el = document.querySelector('#anno-weather-widget');
          if (!el) return null;
          const rect = el.getBoundingClientRect();
          return {
            html: el.innerHTML,
            text: el.textContent,
            x: rect.x, y: rect.y, width: rect.width, height: rect.height,
            count: document.querySelectorAll('#anno-weather-widget').length,
            style: getComputedStyle(el).position,
          };
        })()`),
      120000,
      "主页面浮窗挂载",
    );
    record(
      "主页面浮窗已挂载到公告页（position:fixed，唯一一个）",
      widgetInfo && widgetInfo.style === "fixed" && widgetInfo.count === 1,
      JSON.stringify({ position: widgetInfo.style, count: widgetInfo.count, size: [widgetInfo.width, widgetInfo.height] }),
    );

    // 等真实天气数据回来（Open-Meteo）
    const widgetData = await waitUntil(
      () =>
        cdpEval(`(() => {
          const el = document.querySelector('#anno-weather-widget');
          if (!el) return null;
          const text = el.textContent || '';
          // 冷启动先读缓存；等的是「本次实时获取成功」后的实时态（不带“缓存”字样）
          if (text.includes('--°') || !text.includes('°') || text.includes('缓存')) return null;
          return { text, html: el.innerHTML };
        })()`),
      90000,
      "浮窗显示实时天气数据（Open-Meteo 取数成功）",
    );
    record("浮窗展示实时天气数据（温度 + 天气现象，非缓存）", !!widgetData, widgetData.text);
    record("浮窗 HTML 是轻量结构（图标 + 温度 + 描述）", /aw-icon/.test(widgetData.html) && /aw-temp/.test(widgetData.html) && /aw-desc/.test(widgetData.html));

    // 归档/宿主页面没有被 CSS 污染
    const pageHealth = await cdpEval(`(() => {
      const body = getComputedStyle(document.body);
      return {
        bodyMinWidth: body.minWidth,
        bodyBackgroundColor: body.backgroundColor,
        announcementText: !!document.querySelector('#announcementText'),
        bodyTextLength: document.body.textContent.length,
      };
    })()`);
    record(
      "未污染公告页样式（body min-width / background 未被负责人 CSS 改写）",
      pageHealth.bodyMinWidth !== "749px" && pageHealth.bodyBackgroundColor !== "rgb(232, 237, 245)",
      JSON.stringify(pageHealth),
    );

    // 截图 1：主页面 + 浮窗
    const viewport = await cdpEval(`({ w: window.innerWidth, h: window.innerHeight })`);
    log(`页面视口：${viewport.w}x${viewport.h}`);
    // 等公告页把正文加载完再截图（公告服务在沙箱里可能没有正文，等不到就照常截）
    try {
      await waitUntil(
        () => cdpEval(`!document.body.textContent.includes('正在加载公告')`),
        25000,
        "公告页正文加载完成",
      );
    } catch {
      log("公告页正文未在 25s 内加载完（沙箱 schoolCode 为测试值），照常截图");
    }
    await sleep(400);
    await cdpScreenshot(path.join(SCREENSHOT_DIR, "01-main-page-widget.png"));
    await cdpScreenshot(path.join(SCREENSHOT_DIR, "01-main-page-widget-closeup.png"), {
      x: 0,
      y: 0,
      width: Math.min(360, viewport.w),
      height: 90,
    });
    record("已保存主页面浮窗截图", true, "docs/screenshots/01-main-page-widget*.png");

    // 真实鼠标点击浮窗中心
    const centerX = widgetInfo.x + widgetInfo.width / 2;
    const centerY = widgetInfo.y + widgetInfo.height / 2;
    await cdpClick(centerX, centerY);
    log(`已用真实鼠标事件点击浮窗中心（${Math.round(centerX)}, ${Math.round(centerY)}）`);

    const modalInfo = await waitUntil(
      () =>
        cdpEval(`(() => {
          const overlay = document.querySelector('[data-anno-modal][data-anno-plugin="anno-weather"]');
          if (!overlay) return null;
          const display = getComputedStyle(overlay).display;
          if (display === 'none') return null;
          const panel = overlay.querySelector('[data-anno-modal-panel]');
          const title = overlay.querySelector('[data-anno-modal-title]');
          const content = overlay.querySelector('[data-anno-modal-content]');
          const ui = content ? content.querySelector('.weather-ui') : null;
          const heroTemp = content ? content.querySelector('.hero__temp') : null;
          if (!ui || !heroTemp) return null;
          const rect = panel.getBoundingClientRect();
          return {
            display,
            title: title ? title.textContent : null,
            width: rect.width, height: rect.height,
            heroTemp: heroTemp.textContent,
            heroPill: (content.querySelector('.hero__pill') || {}).textContent || '',
            modalCount: document.querySelectorAll('[data-anno-modal]').length,
          };
        })()`),
      30000,
      "详情 Modal 打开并渲染负责人 HTML",
    );
    const expectedWidth = Math.min(781, viewport.w - 32);
    const expectedHeight = Math.min(940, viewport.h - 32);
    record(
      `点击浮窗打开宿主 Modal（遮罩可见、标题正确、面板受视口夹紧后为 ${expectedWidth}×${expectedHeight}）`,
      modalInfo.display === "flex" &&
        modalInfo.title === "天气 · 今日" &&
        Math.abs(modalInfo.width - expectedWidth) <= 2 &&
        Math.abs(modalInfo.height - expectedHeight) <= 2,
      JSON.stringify({ display: modalInfo.display, title: modalInfo.title, size: [Math.round(modalInfo.width), Math.round(modalInfo.height)] }),
    );
    record(
      "Modal 内是负责人提供的 HTML（.weather-ui 已渲染、数值已填）",
      !!modalInfo.heroTemp && !modalInfo.heroTemp.includes("—") && !!modalInfo.heroPill,
      `hero__temp=${modalInfo.heroTemp} hero__pill=${modalInfo.heroPill}`,
    );

    // 等数据绑定完成（小时 / 详情 / 图表）
    const modalData = await waitUntil(
      () =>
        cdpEval(`(() => {
          const content = document.querySelector('[data-anno-modal][data-anno-plugin="anno-weather"] [data-anno-modal-content]');
          if (!content) return null;
          const labels = Array.from(content.querySelectorAll('.hour__label')).map(e => e.textContent);
          const temps = Array.from(content.querySelectorAll('.hour__temp')).map(e => e.textContent);
          const details = Array.from(content.querySelectorAll('.detail-tile__sub')).map(e => e.textContent);
          const source = content.querySelector('.footer__item--source span');
          const updatedSpans = content.querySelectorAll('.footer__item--updated span');
          const updated = updatedSpans[1] ? updatedSpans[1].textContent : '';
          const hourUses = Array.from(content.querySelectorAll('.hour__icon use')).map(u => u.getAttribute('href'));
          const heroUse = content.querySelector('.hero__art use');
          const chartPaths = Array.from(content.querySelectorAll('.hourly__chart path')).map(p => p.getAttribute('d') || '');
          const chartDots = Array.from(content.querySelectorAll('.hourly__chart circle')).map(c => ({ cx: c.getAttribute('cx'), cy: c.getAttribute('cy'), r: c.getAttribute('r') }));
          if (labels.length !== 6 || temps.length !== 6 || !temps[0] || temps[0].includes('—')) return null;
          return {
            labels, temps, details,
            source: source ? source.textContent : '',
            updated,
            hourUses,
            heroUse: heroUse ? heroUse.getAttribute('href') : '',
            chartPaths,
            chartDots,
            alertText: (content.querySelector('.alert__text') || {}).textContent || '',
            alertCount: (content.querySelector('.alert__count') || {}).textContent || '',
            summary: (content.querySelector('.hero__summary') || {}).innerHTML || '',
            meta: (content.querySelector('.hero__meta') || {}).textContent || '',
          };
        })()`),
      20000,
      "Modal 内数据绑定完成",
    );
    record(
      "未来 6 小时数据绑定（6 列：标签/温度/图标）",
      modalData.labels.length === 6 &&
        modalData.labels[0] === "现在" &&
        modalData.temps.every((t) => t.includes("°") || t === "—") &&
        modalData.hourUses.every((h) => /^#w-|^#wx-/.test(String(h))),
      JSON.stringify({ labels: modalData.labels, temps: modalData.temps, icons: modalData.hourUses }),
    );
    record(
      "更多详情 4 项已绑定真实数据",
      modalData.details.length === 4 && modalData.details.every((d) => !!d && d !== "—"),
      JSON.stringify(modalData.details),
    );
    record(
      "主卡结论 / 提醒 / 体感-高低温已绑定",
      !!modalData.summary && !!modalData.meta && !!modalData.alertText && /项$/.test(modalData.alertCount),
      JSON.stringify({ summary: modalData.summary.replace(/<br>/g, " / "), meta: modalData.meta, alertCount: modalData.alertCount }),
    );
    record(
      "底部数据来源与更新时间是真实信息（Open-Meteo，实时态不带“缓存”）",
      modalData.source === "数据来源：Open-Meteo" &&
        /^更新时间：\d+月\d+日 \d{2}:\d{2}/.test(modalData.updated) &&
        !modalData.updated.includes("缓存"),
      JSON.stringify({ source: modalData.source, updated: modalData.updated }),
    );
    record(
      "折线图按真实温度重算（path d / 圆点坐标已更新）",
      modalData.chartPaths.length === 2 &&
        modalData.chartPaths.every((d) => d.includes("C") || d.includes("L")) &&
        modalData.chartDots.length === 6 &&
        modalData.chartDots.every((dot) => Number.isFinite(Number(dot.cy))),
      JSON.stringify(modalData.chartDots.map((d) => d.cy)),
    );

    // 负责人的字体与 SVG 是否真的生效
    const assets = await cdpEval(`(async () => {
      try { await document.fonts.ready; } catch (e) {}
      const overlay = document.querySelector('[data-anno-modal][data-anno-plugin="anno-weather"]');
      const heroUse = overlay.querySelector('.hero__art use');
      const heroSym = heroUse ? heroUse.getAttribute('href') : '';
      const symbol = heroSym ? document.querySelector(heroSym) : null;
      const ui = overlay.querySelector('.weather-ui');
      const content = overlay.querySelector('[data-anno-modal-content]');
      const host = document.querySelector('#anno-weather-ui-host');
      const tempEl = overlay.querySelector('.hero__temp');
      const degree = tempEl ? tempEl.querySelector('.degree') : null;
      const bi = overlay.querySelector('.bi');
      const uiRect = ui ? ui.getBoundingClientRect() : { width: 0, height: 0 };
      return {
        noto: document.fonts.check('16px "AnnoWeather Noto Sans SC"'),
        icons: document.fonts.check('16px "AnnoWeather Bootstrap Icons"'),
        fontStatus: document.fonts.status,
        heroSym,
        symbolExists: !!symbol,
        uiWidth: uiRect.width,
        uiHeight: uiRect.height,
        uiScrollWidth: ui ? ui.scrollWidth : 0,
        uiClientWidth: ui ? ui.clientWidth : 0,
        contentScrollWidth: content ? content.scrollWidth : 0,
        contentClientWidth: content ? content.clientWidth : 0,
        contentScrollHeight: content ? content.scrollHeight : 0,
        contentClientHeight: content ? content.clientHeight : 0,
        hostZoom: host ? getComputedStyle(host).zoom : '1',
        degreeExists: !!degree,
        biFont: bi ? getComputedStyle(bi, '::before').fontFamily : '',
        biContent: bi ? getComputedStyle(bi, '::before').content : '',
      };
    })()`);
    record(
      "负责人字体生效（Noto Sans SC / Bootstrap Icons 均 loaded）",
      assets.noto === true && assets.icons === true && assets.fontStatus === "loaded",
      JSON.stringify({ noto: assets.noto, icons: assets.icons, status: assets.fontStatus }),
    );
    record(
      "SVG 符号解析成功 + 画布在容器内不溢出（小窗口按断点 zoom 缩放）",
      assets.symbolExists &&
        assets.uiScrollWidth <= assets.uiClientWidth + 1 &&
        assets.contentScrollWidth <= assets.contentClientWidth + 1 &&
        assets.contentScrollHeight <= assets.contentClientHeight + 1 &&
        assets.degreeExists,
      JSON.stringify({
        heroSym: assets.heroSym,
        ui: [Math.round(assets.uiWidth), Math.round(assets.uiHeight)],
        zoom: assets.hostZoom,
        contentScroll: [assets.contentScrollWidth, assets.contentClientWidth, assets.contentScrollHeight, assets.contentClientHeight],
      }),
    );
    record(
      "Bootstrap Icons 字形由本插件字体渲染（::before 字体为 AnnoWeather 命名空间）",
      /AnnoWeather Bootstrap Icons/.test(assets.biFont) && assets.biContent && assets.biContent !== "none",
      JSON.stringify({ font: assets.biFont, content: assets.biContent }),
    );

    // 截图 2：天气详情 Modal（整窗 + 面板特写；clip 单位是设备像素，需要乘 devicePixelRatio）
    await cdpScreenshot(path.join(SCREENSHOT_DIR, "02-weather-modal.png"));
    const panelShot = await cdpEval(`(() => {
      const panel = document.querySelector('[data-anno-modal][data-anno-plugin="anno-weather"] [data-anno-modal-panel]');
      if (!panel) return null;
      const r = panel.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, dpr: window.devicePixelRatio || 1 };
    })()`);
    if (panelShot) {
      const dpr = panelShot.dpr || 1;
      await cdpScreenshot(path.join(SCREENSHOT_DIR, "02-weather-modal-panel.png"), {
        x: Math.max(0, Math.round(panelShot.x * dpr)),
        y: Math.max(0, Math.round(panelShot.y * dpr)),
        width: Math.round(panelShot.width * dpr),
        height: Math.round(panelShot.height * dpr),
      });
    }
    record("已保存天气详情 Modal 截图", true, "docs/screenshots/02-weather-modal*.png");

    // 关闭 Modal：真实点击宿主外壳的关闭按钮
    const closeInfo = await cdpEval(`(() => {
      const btn = document.querySelector('[data-anno-modal][data-anno-plugin="anno-weather"] [data-anno-modal-close]');
      if (!btn) return null;
      const r = btn.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (!closeInfo) throw new Error("找不到宿主 Modal 关闭按钮");
    await cdpClick(closeInfo.x, closeInfo.y);
    await waitUntil(
      () =>
        cdpEval(`(() => {
          const overlay = document.querySelector('[data-anno-modal][data-anno-plugin="anno-weather"]');
          return overlay ? getComputedStyle(overlay).display === 'none' : true;
        })()`),
      15000,
      "宿主 Modal 关闭",
    );
    record("点击宿主关闭按钮可关闭详情 Modal", true);

    // 再次点击浮窗：应复用同一 Modal（不重复创建）
    await cdpClick(centerX, centerY);
    await waitUntil(
      () =>
        cdpEval(`(() => {
          const overlays = document.querySelectorAll('[data-anno-modal][data-anno-plugin="anno-weather"]');
          const overlay = overlays[0];
          return overlays.length === 1 && overlay && getComputedStyle(overlay).display === 'flex';
        })()`),
      15000,
      "再次打开详情 Modal",
    );
    record("再次点击浮窗可重新打开同一个 Modal（不重复创建）", true);

    // 页面 reload：旧文档句柄失效 → 插件应在新的就绪周期重新挂载浮窗
    await cdpEval(`location.reload(); true`);
    log("已触发页面 reload，等待插件重新挂载浮窗（新 session）");
    // 先等旧 DOM 消失（reload 后文档替换），再等新浮窗出现
    await sleep(1500);
    const remounted = await waitUntil(
      () =>
        cdpEval(`(() => {
          const els = document.querySelectorAll('#anno-weather-widget');
          if (els.length !== 1) return null;
          const text = els[0].textContent || '';
          if (!text.includes('°')) return null;
          return { count: els.length, text };
        })()`),
      120000,
      "reload 后重新挂载浮窗",
    );
    record("公告页 reload 后正确重挂浮窗（旧引用清理 + 新会话）", !!remounted, remounted.text);
    const modalAfterReload = await cdpEval(
      `document.querySelectorAll('[data-anno-modal]').length`,
    );
    record(
      "reload 后旧 Modal 外壳不残留（宿主随文档销毁，插件不重建脏状态）",
      modalAfterReload === 0,
      "modal 外壳数=" + modalAfterReload,
    );

    // reload 后再次点击 → Modal 内容应在新会话里重建
    const widgetRect2 = await cdpEval(`(() => {
      const el = document.querySelector('#anno-weather-widget');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (!widgetRect2) throw new Error("reload 后找不到浮窗");
    await cdpClick(widgetRect2.x, widgetRect2.y);
    const reopened = await waitUntil(
      () =>
        cdpEval(`(() => {
          const content = document.querySelector('[data-anno-modal][data-anno-plugin="anno-weather"] [data-anno-modal-content]');
          if (!content) return null;
          const ui = content.querySelector('.weather-ui');
          const temp = content.querySelector('.hero__temp');
          if (!ui || !temp) return null;
          return { temp: temp.textContent, hasStyle: !!content.querySelector('style') };
        })()`),
      30000,
      "reload 后重新打开 Modal 并重建内容",
    );
    record(
      "reload 后再次点击浮窗，Modal 内容在新会话重建（含样式注入）",
      !!reopened && !reopened.temp.includes("—") && reopened.hasStyle,
      JSON.stringify(reopened),
    );

    // 退出并检查卸载清理
    const exitInfo = await app.terminate();
    await sleep(500);
    const logText = readRunLog();
    record(
      "退出时插件完成卸载清理（plugin.destroy / 已卸载日志）",
      /"event":"plugin\.destroy".*"pluginId":"anno-weather"/.test(logText) ||
        logText.includes("weather 插件已卸载"),
      "exitCode=" + exitInfo.exitCode,
    );
    record("主程序在宽限期内正常退出（SIGTERM）", exitInfo.exitCode === 0, JSON.stringify(exitInfo));

    const warnings = logText
      .split("\n")
      .filter(
        (line) =>
          /"level":"(warn|error)"/.test(line) &&
          /"event":"plugin\.log"/.test(line) &&
          /"pluginId":"anno-weather"/.test(line),
      )
      .map((line) => line.slice(0, 400));
    record(
      "运行期间没有未处理的插件异常（warn/error 仅允许数据/网络降级）",
      warnings.every((line) => /天气数据|缓存|获取|挂载失败|HTTP|网络|请求超时|失败/.test(line)),
      warnings.length === 0 ? "无 warn/error" : warnings.length + " 条 warn/error",
    );
    if (warnings.length > 0) log("warn/error 摘要：\n" + warnings.slice(0, 8).join("\n"));
  } catch (error) {
    fatalError = error;
    record("验证流程未中断", false, String(error && error.message ? error.message : error));
    try {
      await app.terminate();
    } catch {}
  } finally {
    display.stop();
  }

  const failed = results.filter((item) => !item.ok).length;
  const report = {
    generatedAt: new Date().toISOString(),
    sdkRepo: SDK_REPO,
    sandbox: path.relative(REPO_ROOT, SANDBOX),
    artifact: {
      dir: path.relative(REPO_ROOT, ARTIFACT_DIR),
      loadedEntry: PLUGIN_ID + "/main.js",
      files: artifactFiles.length,
      mainSha256,
    },
    total: results.length,
    failed,
    results,
  };
  const reportJson = JSON.stringify(report, null, 2) + "\n";
  fs.writeFileSync(path.join(ARTIFACTS_DIR, "report.json"), reportJson);
  fs.writeFileSync(path.join(REPO_ROOT, "docs", "verification-report.json"), reportJson);
  log(`\n结果：${results.length - failed} 通过，${failed} 失败`);
  log("日志：" + path.relative(REPO_ROOT, path.join(DATA_DIR, "logs", "app.log")));
  log("截图：docs/screenshots/");
  if (fatalError || failed > 0) process.exit(1);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
