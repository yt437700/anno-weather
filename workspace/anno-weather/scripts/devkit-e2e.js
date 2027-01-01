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
  const runtimeMain = path.join(RUNTIME_DIR, "main.js");
  fs.copyFileSync(SDK_MAIN_JS, runtimeMain);
  // 1.1) 当前 SDK dist 内置了一份环境遗留的旧 anno-weather（src/plugins/anno-weather），
  //      加载器会按 duplicate-id 拒绝同 ID 的外部产物，导致验证加载的不是本次编译的
  //      workspace/plugins/anno-weather。这里只在**沙箱运行时副本**里清空内置插件注册表
  //      （不改 SDK 仓库任何文件），让外部插件扫描走 DevKit 的 externalPluginsDir。
  const runtimeSource = fs.readFileSync(runtimeMain, "utf8");
  const runtimePatched = runtimeSource.replace(
    /exports\.BUILTIN_PLUGIN_SOURCES = \[\s*\{ id: "anno-weather"[^\]]*\];/,
    "exports.BUILTIN_PLUGIN_SOURCES = [];",
  );
  if (runtimePatched === runtimeSource) {
    throw new Error("无法在沙箱运行时副本中清空内置插件注册表（SDK 运行时结构与预期不一致）");
  }
  fs.writeFileSync(runtimeMain, runtimePatched);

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

async function cdpSetViewport(width, height) {
  await withCdp(async (send) => {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  });
}

/** 真实鼠标滚轮（正 deltaY = 向下滚） */
async function cdpWheel(x, y, deltaY) {
  await withCdp(async (send) => {
    await send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x,
      y,
      deltaX: 0,
      deltaY,
    });
  });
}

/**
 * 真实触屏滑动（手指从 y 滑动到 y + distanceY；distanceY 为负 = 手指上滑 = 内容向下滚）。
 * 需要临时开启触摸模拟，结束后恢复，避免影响后续鼠标断言。
 */
async function cdpTouchScroll(x, y, distanceY) {
  await withCdp(async (send) => {
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    const steps = 8;
    for (let i = 1; i <= steps; i += 1) {
      await send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y: y + (distanceY * i) / steps }],
      });
      await sleep(25);
    }
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await send("Emulation.setTouchEmulationEnabled", { enabled: false });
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
    record("浮窗展示实时天气数据（天气主体：描述 + 温度，非缓存）", !!widgetData, widgetData.text);
    record(
      "浮窗 HTML 是统一内容区单卡片结构（.aw-stage + 单个 slide，无上下两行）",
      /aw-stage/.test(widgetData.html) &&
        /aw-slide/.test(widgetData.html) &&
        /aw-weather/.test(widgetData.html) &&
        /aw-temp/.test(widgetData.html) &&
        /aw-desc/.test(widgetData.html) &&
        !/aw-hint/.test(widgetData.html) &&
        !/aw-sub/.test(widgetData.html),
    );
    const widgetDetail = await waitUntil(
      () =>
        cdpEval(`(() => {
          const el = document.querySelector('#anno-weather-widget');
          if (!el) return null;
          const slide = el.querySelector('.aw-slide--visible');
          if (!slide) return null;
          const weather = slide.querySelector('.aw-weather');
          if (!weather) return null;
          const rect = el.getBoundingClientRect();
          const temp = weather.querySelector('.aw-temp');
          const desc = weather.querySelector('.aw-desc');
          if (!temp || !desc) return null;
          const rootStyle = getComputedStyle(el);
          const tempStyle = getComputedStyle(temp);
          const descStyle = getComputedStyle(desc);
          const dr = desc.getBoundingClientRect();
          const tr = temp.getBoundingClientRect();
          const badge = el.querySelector('.aw-badge');
          const stage = el.querySelector('.aw-stage');
          const sr = stage ? stage.getBoundingClientRect() : null;
          return {
            width: rect.width,
            height: rect.height,
            paddingTop: rootStyle.paddingTop,
            paddingBottom: rootStyle.paddingBottom,
            paddingLeft: rootStyle.paddingLeft,
            paddingRight: rootStyle.paddingRight,
            stageWidth: sr ? sr.width : 0,
            stageClientWidth: stage ? stage.clientWidth : 0,
            stageScrollWidth: stage ? stage.scrollWidth : 0,
            temp: temp.textContent,
            tempFontSize: tempStyle.fontSize,
            tempColor: tempStyle.color,
            desc: desc.textContent,
            descColor: descStyle.color,
            descFontSize: descStyle.fontSize,
            sameRow: Math.abs((dr.top + dr.height / 2) - (tr.top + tr.height / 2)) <= 2 && tr.left >= dr.right - 1,
            stageCount: el.querySelectorAll('.aw-stage').length,
            slideCount: el.querySelectorAll('.aw-slide:not(.aw-slide--sizer)').length,
            badge: badge ? badge.textContent : '',
            badgeVisible: badge ? getComputedStyle(badge).display !== 'none' : false,
            aria: el.getAttribute('aria-label') || '',
            rootCount: document.querySelectorAll('#anno-weather-widget').length,
          };
        })()`),
      10000,
      "浮窗天气主体可见",
    );
    record(
      "浮窗统一内容区显示天气主体：蓝色描述 + 深色温度水平排列，卡片紧凑 64 高、上下留白减少",
      !!widgetDetail &&
        widgetDetail.width >= 120 &&
        widgetDetail.width <= 240 &&
        widgetDetail.width < 224 &&
        Math.abs(widgetDetail.height - 64) <= 1 &&
        parseFloat(widgetDetail.paddingTop) <= 10 &&
        parseFloat(widgetDetail.paddingBottom) <= 10 &&
        /^-?\d+°C$/.test(widgetDetail.temp) &&
        parseFloat(widgetDetail.tempFontSize) >= 28 &&
        widgetDetail.tempColor === "rgb(32, 33, 36)" &&
        /^[\u4e00-\u9fa5]{1,2}$/.test(widgetDetail.desc) &&
        widgetDetail.descColor === "rgb(59, 130, 246)" &&
        parseFloat(widgetDetail.descFontSize) >= 28 &&
        widgetDetail.descColor !== widgetDetail.tempColor &&
        widgetDetail.sameRow === true &&
        widgetDetail.stageCount === 1 &&
        widgetDetail.slideCount === 1 &&
        widgetDetail.rootCount === 1,
      JSON.stringify(widgetDetail),
    );
    record(
      "卡片宽度按内容自适应（无多余左右空白，最大宽度 240，内容不裁切）",
      !!widgetDetail &&
        Math.abs(
          widgetDetail.width -
            (widgetDetail.stageWidth +
              parseFloat(widgetDetail.paddingLeft) +
              parseFloat(widgetDetail.paddingRight) +
              2),
        ) <= 2 &&
        widgetDetail.stageScrollWidth <= widgetDetail.stageClientWidth + 1,
      JSON.stringify({
        width: widgetDetail.width,
        stageWidth: widgetDetail.stageWidth,
        paddingX: [widgetDetail.paddingLeft, widgetDetail.paddingRight],
        scroll: [widgetDetail.stageScrollWidth, widgetDetail.stageClientWidth],
      }),
    );
    const positionInfo = await cdpEval(`(() => {
      const el = document.querySelector('#anno-weather-widget');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cr = document.querySelector('#cr-bar');
      const crRect = cr ? cr.getBoundingClientRect() : null;
      const crStyle = cr ? getComputedStyle(cr) : null;
      return {
        viewportW: window.innerWidth,
        viewportH: window.innerHeight,
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
        rightGap: window.innerWidth - r.right,
        cr: crRect
          ? {
              left: crRect.left, right: crRect.right, top: crRect.top, bottom: crRect.bottom,
              width: crRect.width, height: crRect.height,
              position: crStyle ? crStyle.position : '',
              zIndex: crStyle ? crStyle.zIndex : '',
            }
          : null,
        overlapCr: crRect
          ? !(r.right <= crRect.left || r.left >= crRect.right || r.bottom <= crRect.top || r.top >= crRect.bottom)
          : false,
      };
    })()`);
    record(
      "浮窗固定在页面右上角（right 14 安全间距，位于右半区）",
      !!positionInfo &&
        positionInfo.rightGap >= 8 &&
        positionInfo.rightGap <= 18 &&
        positionInfo.left > positionInfo.viewportW / 2 &&
        positionInfo.top < positionInfo.viewportH / 2,
      JSON.stringify(positionInfo),
    );
    record(
      "浮窗不遮挡右上角已有交互卡片（#cr-bar，顺延到其下方并保留间距）",
      !!positionInfo &&
        (positionInfo.cr === null ||
          (positionInfo.overlapCr === false &&
            positionInfo.cr.position === "fixed" &&
            positionInfo.top >= positionInfo.cr.bottom + 6)),
      positionInfo
        ? JSON.stringify({ widgetTop: positionInfo.top, cr: positionInfo.cr, overlap: positionInfo.overlapCr })
        : "positionInfo=null",
    );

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
    const viewport = await cdpEval(
      `({ w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 })`,
    );
    log(`页面视口：${viewport.w}x${viewport.h}`);
    const captureWidgetClip = async (file) => {
      const rect = await cdpEval(`(() => {
        const el = document.querySelector('#anno-weather-widget');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, dpr: window.devicePixelRatio || 1 };
      })()`);
      if (!rect) throw new Error("找不到浮窗（截图）");
      const dpr = rect.dpr || 1;
      const pad = 12;
      await cdpScreenshot(file, {
        x: Math.max(0, Math.round((rect.x - pad) * dpr)),
        y: Math.max(0, Math.round((rect.y - pad) * dpr)),
        width: Math.round((rect.width + pad * 2) * dpr),
        height: Math.round((rect.height + pad * 2) * dpr),
      });
    };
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
    // 截图前等浮窗回到天气主体（轮播可能正在显示提醒）
    await waitUntil(
      () =>
        cdpEval(`(() => {
          const el = document.querySelector('#anno-weather-widget');
          const slide = el ? el.querySelector('.aw-slide--visible') : null;
          return !!(slide && slide.querySelector('.aw-weather'));
        })()`),
      12000,
      "截图前浮窗天气主体",
    );
    await sleep(100);
    await cdpScreenshot(path.join(SCREENSHOT_DIR, "01-main-page-widget.png"));
    await captureWidgetClip(path.join(SCREENSHOT_DIR, "01-main-page-widget-closeup.png"));
    record("已保存主页面浮窗截图", true, "docs/screenshots/01-main-page-widget*.png");

    // 真实运行时轮播到提醒内容并恢复天气主体（实时数据有额外提醒时才发生）
    if (/今天(较冷|较热|有雨)/.test(widgetDetail.aria)) {
      const widgetReminder = await waitUntil(
        () =>
          cdpEval(`(() => {
            const el = document.querySelector('#anno-weather-widget');
            if (!el) return null;
            const slide = el.querySelector('.aw-slide--visible');
            const reminder = slide ? slide.querySelector('.aw-reminder') : null;
            if (!reminder) return null;
            const icon = reminder.querySelector('.aw-reminder-icon');
            const textEl = reminder.querySelector('.aw-reminder-text');
            if (!icon || !textEl) return null;
            const rect = el.getBoundingClientRect();
            const ir = icon.getBoundingClientRect();
            const tr = textEl.getBoundingClientRect();
            return {
              text: textEl.textContent,
              width: rect.width,
              height: rect.height,
              kind: slide.className,
              stageCount: el.querySelectorAll('.aw-stage').length,
              visibleWeather: !!slide.querySelector('.aw-weather'),
              iconColor: getComputedStyle(icon).color,
              iconWidth: ir.width,
              iconHeight: ir.height,
              textFontSize: getComputedStyle(textEl).fontSize,
              sameRow:
                Math.abs((ir.top + ir.height / 2) - (tr.top + tr.height / 2)) <= 2 &&
                tr.left >= ir.right - 1,
            };
          })()`),
        12000,
        "浮窗轮播到提醒内容",
      );
      await cdpScreenshot(path.join(SCREENSHOT_DIR, "01-main-page-widget-reminder.png"));
      await captureWidgetClip(
        path.join(SCREENSHOT_DIR, "01-main-page-widget-reminder-closeup.png"),
      );
      record(
        "真实运行时同一内容区轮播到提醒（不再是两行，卡片高度保持 64）",
        !!widgetReminder &&
          /^今天(较冷|较热|有雨)$/.test(widgetReminder.text) &&
          widgetReminder.width >= 120 &&
          widgetReminder.width <= 240 &&
          widgetReminder.width < 224 &&
          Math.abs(widgetReminder.height - 64) <= 1 &&
          widgetReminder.stageCount === 1 &&
          widgetReminder.visibleWeather === false &&
          widgetReminder.sameRow === true &&
          widgetReminder.iconWidth >= 20 &&
          widgetReminder.iconHeight >= 20 &&
          parseFloat(widgetReminder.textFontSize) >= 24 &&
          widgetReminder.iconColor !== "",
        JSON.stringify(widgetReminder),
      );
      record(
        "提醒内容为图标 + 文字水平排列（垂直居中、图标着色、不撑高卡片）",
        !!widgetReminder &&
          widgetReminder.sameRow === true &&
          widgetReminder.iconWidth >= 20 &&
          parseFloat(widgetReminder.textFontSize) >= 24 &&
          Math.abs(widgetReminder.height - 64) <= 1,
        JSON.stringify({
          text: widgetReminder.text,
          iconColor: widgetReminder.iconColor,
          iconSize: [Math.round(widgetReminder.iconWidth), Math.round(widgetReminder.iconHeight)],
          textFontSize: widgetReminder.textFontSize,
          sameRow: widgetReminder.sameRow,
        }),
      );
      record("已保存真实运行提醒截图", true, "docs/screenshots/01-main-page-widget-reminder*.png");

      const weatherBack = await waitUntil(
        () =>
          cdpEval(`(() => {
            const el = document.querySelector('#anno-weather-widget');
            if (!el) return null;
            const slide = el.querySelector('.aw-slide--visible');
            if (!slide || !slide.querySelector('.aw-weather')) return null;
            return { text: el.textContent, width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height };
          })()`),
        20000,
        "浮窗轮播恢复天气主体",
      );
      record(
        "天气主体周期性恢复显示（提醒 → 天气主体）",
        !!weatherBack && weatherBack.text.includes("°C"),
        JSON.stringify(weatherBack),
      );
    } else {
      log("实时天气当前没有额外提醒：跳过实时提醒截图（由下方夹具覆盖天气主体/提醒交替）");
    }

    // -----------------------------------------------------------------------
    // 浮窗 UI 夹具截图（用编译产物里真实的 WIDGET_CSS + widgetHtml 渲染）
    //   - 单条提示静态展示 / 普通天气只有描述 / 多条提示轮播两态 / fade 中间帧
    //   - 缓存徽标 / 不可用长文案：验证不同内容长度下卡片尺寸位置不跳动
    //   夹具只用于截图与尺寸断言，不改插件运行时的真实数据来源。
    // -----------------------------------------------------------------------
    const widgetUi = require(path.join(ARTIFACT_DIR, "ui", "widget.js"));
    const labCss = widgetUi.WIDGET_CSS.replace(/#anno-weather-widget\b/g, "#anno-weather-widget-lab");
    const labCssJson = JSON.stringify(labCss);
    const setLab = async (html) => {
      const htmlJson = JSON.stringify(html);
      return cdpEval(`(() => {
        const real = document.querySelector('#anno-weather-widget');
        if (real) real.style.visibility = 'hidden';
        let style = document.querySelector('#anno-weather-widget-lab-style');
        if (!style) {
          style = document.createElement('style');
          style.id = 'anno-weather-widget-lab-style';
          style.textContent = ${labCssJson};
          document.body.appendChild(style);
        }
        let lab = document.querySelector('#anno-weather-widget-lab');
        if (!lab) {
          lab = document.createElement('div');
          lab.id = 'anno-weather-widget-lab';
          lab.setAttribute('role', 'button');
          document.body.appendChild(lab);
        }
        lab.innerHTML = ${htmlJson};
        const rect = lab.getBoundingClientRect();
        const slide = lab.querySelector('.aw-slide--visible');
        const weather = slide ? slide.querySelector('.aw-weather') : null;
        const reminder = slide ? slide.querySelector('.aw-reminder') : null;
        const desc = weather ? weather.querySelector('.aw-desc') : null;
        const temp = weather ? weather.querySelector('.aw-temp') : null;
        const icon = reminder ? reminder.querySelector('.aw-reminder-icon') : null;
        const rtext = reminder ? reminder.querySelector('.aw-reminder-text') : null;
        const ir = icon ? icon.getBoundingClientRect() : null;
        const tr = rtext ? rtext.getBoundingClientRect() : null;
        return {
          x: rect.x, y: rect.y, width: rect.width, height: rect.height,
          text: lab.textContent,
          html: lab.innerHTML,
          descColor: desc ? getComputedStyle(desc).color : '',
          tempColor: temp ? getComputedStyle(temp).color : '',
          reminderClass: reminder ? reminder.className : '',
          reminderIconColor: icon ? getComputedStyle(icon).color : '',
          reminderIconSize: ir ? ir.width : 0,
          reminderTextFontSize: rtext ? getComputedStyle(rtext).fontSize : '',
          reminderTextOverflow: rtext ? getComputedStyle(rtext).textOverflow : '',
          reminderSameRow: ir && tr
            ? Math.abs((ir.top + ir.height / 2) - (tr.top + tr.height / 2)) <= 2 && tr.left >= ir.right - 1
            : false,
        };
      })()`);
    };
    const captureLab = async (file) => {
      const rect = await cdpEval(`(() => {
        const lab = document.querySelector('#anno-weather-widget-lab');
        if (!lab) return null;
        const r = lab.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, dpr: window.devicePixelRatio || 1 };
      })()`);
      if (!rect) throw new Error("找不到浮窗 UI 夹具节点");
      const dpr = rect.dpr || 1;
      const pad = 12;
      await cdpScreenshot(file, {
        x: Math.max(0, Math.round((rect.x - pad) * dpr)),
        y: Math.max(0, Math.round((rect.y - pad) * dpr)),
        width: Math.round((rect.width + pad * 2) * dpr),
        height: Math.round((rect.height + pad * 2) * dpr),
      });
    };

    const labBaseView = {
      revision: 0,
      widgetTemp: "11°C",
      widgetDesc: "阴",
      widgetHints: [],
      widgetBadge: "",
    };
    const carouselView = { ...labBaseView, widgetHints: ["今天较冷", "今天有雨"] };
    const labCases = [
      {
        name: "weather-main",
        file: "03-widget-weather-main.png",
        html: widgetUi.widgetHtml(carouselView, { slideIndex: 0 }),
        expect: ["阴", "11°C"],
        weatherColors: true,
      },
      {
        name: "reminder-cold",
        file: "04-widget-reminder-cold.png",
        html: widgetUi.widgetHtml(carouselView, { slideIndex: 1 }),
        expect: ["今天较冷"],
        reminderKind: "cold",
        iconColor: "rgb(59, 130, 246)",
      },
      {
        name: "reminder-rain",
        file: "05-widget-reminder-rain.png",
        html: widgetUi.widgetHtml(carouselView, { slideIndex: 2 }),
        expect: ["今天有雨"],
        reminderKind: "rain",
        iconColor: "rgb(59, 130, 246)",
      },
      {
        name: "reminder-hot",
        file: "06-widget-reminder-hot.png",
        html: widgetUi.widgetHtml({ ...labBaseView, widgetHints: ["今天较热"] }, { slideIndex: 1 }),
        expect: ["今天较热"],
        reminderKind: "hot",
        iconColor: "rgb(249, 115, 22)",
      },
      {
        name: "reminder-wind",
        file: "07-widget-reminder-wind.png",
        html: widgetUi.widgetHtml({ ...labBaseView, widgetHints: ["今天风大"] }, { slideIndex: 1 }),
        expect: ["今天风大"],
        reminderKind: "wind",
        iconColor: "rgb(100, 116, 139)",
      },
      {
        name: "cache",
        file: "08-widget-cache.png",
        html: widgetUi.widgetHtml({ ...carouselView, widgetBadge: "缓存" }, { slideIndex: 0 }),
        expect: ["阴", "11°C", "缓存"],
      },
      {
        name: "unavailable",
        file: "09-widget-unavailable.png",
        html: widgetUi.widgetHtml({ ...labBaseView, widgetTemp: "--°C", widgetDesc: "天气暂不可用" }),
        expect: ["天气暂不可用"],
      },
      {
        name: "loading",
        file: "10-widget-loading.png",
        html: widgetUi.widgetHtml({ ...labBaseView, widgetTemp: "--°C", widgetDesc: "加载中" }),
        expect: ["加载中"],
      },
      {
        name: "long-text",
        file: "12-widget-long-text.png",
        html: widgetUi.widgetHtml(
          { ...labBaseView, widgetHints: ["这是一个特别特别长的异常提醒文案用于验证最大宽度不会被撑开"] },
          { slideIndex: 1 },
        ),
        expect: ["异常提醒"],
        longText: true,
      },
    ];
    const labSizes = [];
    const labTexts = [];
    const labInfos = [];
    for (const item of labCases) {
      const info = await setLab(item.html);
      await sleep(40);
      await captureLab(path.join(SCREENSHOT_DIR, item.file));
      labSizes.push({ name: item.name, x: info.x, y: info.y, width: info.width, height: info.height });
      labInfos.push({ name: item.name, info });
      labTexts.push({
        name: item.name,
        ok: item.expect.every((part) => info.text.includes(part)),
        text: info.text,
      });
    }
    // fade 中间帧：天气主体 → 今天较冷 的 enter/leave 双层，暂停在动画 80ms 处截图
    const fadeInfo = await setLab(
      widgetUi.widgetHtml(carouselView, { slideIndex: 1, previousSlideIndex: 0 }),
    );
    labSizes.push({ name: "fade", x: fadeInfo.x, y: fadeInfo.y, width: fadeInfo.width, height: fadeInfo.height });
    const fadeAnim = await cdpEval(`(() => {
      const lab = document.querySelector('#anno-weather-widget-lab');
      const anims = lab && lab.getAnimations ? lab.getAnimations({ subtree: true }) : [];
      anims.forEach((a) => {
        try { a.pause(); a.currentTime = 80; } catch (e) {}
      });
      const enter = lab ? lab.querySelector('.aw-slide--enter') : null;
      const leave = lab ? lab.querySelector('.aw-slide--leave') : null;
      return {
        count: anims.length,
        names: anims.map((a) => a.animationName || ''),
        layers: lab ? lab.querySelectorAll('.aw-slide--enter, .aw-slide--leave').length : 0,
        enterOpacity: enter ? getComputedStyle(enter).opacity : '',
        leaveOpacity: leave ? getComputedStyle(leave).opacity : '',
      };
    })()`);
    await sleep(30);
    await captureLab(path.join(SCREENSHOT_DIR, "11-widget-carousel-fade.png"));
    const labReminderChecks = labCases
      .filter((item) => item.iconColor)
      .map((item) => {
        const found = labInfos.find((entry) => entry.name === item.name);
        const info = found ? found.info : {};
        return {
          name: item.name,
          ok:
            String(info.reminderClass || "").includes(`aw-reminder--${item.reminderKind}`) &&
            info.reminderIconColor === item.iconColor &&
            info.reminderIconSize >= 20 &&
            info.reminderSameRow === true &&
            parseFloat(info.reminderTextFontSize) >= 24,
          iconColor: info.reminderIconColor,
          iconSize: info.reminderIconSize,
          textFontSize: info.reminderTextFontSize,
          sameRow: info.reminderSameRow,
        };
      });
    const labWeatherInfo = labInfos.find((entry) => entry.name === "weather-main");
    const labWeatherColorsOk =
      !!labWeatherInfo &&
      labWeatherInfo.info.descColor === "rgb(59, 130, 246)" &&
      labWeatherInfo.info.tempColor === "rgb(32, 33, 36)";
    const labLongInfo = labInfos.find((entry) => entry.name === "long-text");
    record(
      "浮窗统一内容区夹具渲染正确（天气主体 / 提醒较冷·较热·有雨·风大 / 缓存 / 不可用 / 加载中）",
      labTexts.every((item) => item.ok) &&
        labWeatherColorsOk &&
        labReminderChecks.every((item) => item.ok) &&
        String(fadeInfo.text).includes("今天较冷") &&
        String(fadeInfo.text).includes("11°C"),
      JSON.stringify(labTexts),
    );
    record(
      "提醒图标与文字水平排列、垂直居中（冷蓝 / 热橙 / 雨蓝 / 风灰）",
      labReminderChecks.every((item) => item.ok),
      JSON.stringify(labReminderChecks),
    );
    record(
      "卡片高度与右边缘稳定、宽度随内容自适应（≤240，不保留明显多余留白）",
      labSizes.every(
        (s) =>
          s.width >= 100 &&
          s.width <= 240 &&
          Math.abs(s.height - 64) <= 1 &&
          Math.abs(s.x + s.width - (labSizes[0].x + labSizes[0].width)) <= 0.5 &&
          Math.abs(s.y - labSizes[0].y) <= 0.5,
      ),
      JSON.stringify(labSizes),
    );
    record(
      "异常长文本不撑开卡片（最大宽度 240、省略号收尾）",
      !!labLongInfo &&
        labLongInfo.info.width <= 241 &&
        Math.abs(labLongInfo.info.height - 64) <= 1 &&
        labLongInfo.info.reminderTextOverflow === "ellipsis",
      JSON.stringify({
        width: labLongInfo ? labLongInfo.info.width : 0,
        height: labLongInfo ? labLongInfo.info.height : 0,
        textOverflow: labLongInfo ? labLongInfo.info.reminderTextOverflow : "",
      }),
    );
    record(
      "轮播使用 fade 淡入淡出（双层 opacity 动画，非横向滑动）",
      fadeAnim.layers === 2 &&
        fadeAnim.count >= 2 &&
        fadeAnim.names.includes("anno-weather-slide-in") &&
        fadeAnim.names.includes("anno-weather-slide-out") &&
        Number(fadeAnim.enterOpacity) > 0.3 &&
        Number(fadeAnim.enterOpacity) < 0.7 &&
        Number(fadeAnim.leaveOpacity) > 0.3 &&
        Number(fadeAnim.leaveOpacity) < 0.7 &&
        Math.abs(Number(fadeAnim.enterOpacity) + Number(fadeAnim.leaveOpacity) - 1) < 0.05,
      JSON.stringify({
        layers: fadeAnim.layers,
        anims: fadeAnim.names,
        opacity: [fadeAnim.enterOpacity, fadeAnim.leaveOpacity],
        text: fadeInfo.text,
      }),
    );
    await cdpEval(`(() => {
      const lab = document.querySelector('#anno-weather-widget-lab');
      if (lab) lab.remove();
      const style = document.querySelector('#anno-weather-widget-lab-style');
      if (style) style.remove();
      const real = document.querySelector('#anno-weather-widget');
      if (real) real.style.visibility = '';
      return true;
    })()`);
    record("已保存浮窗内容 / 提醒 / fade / 长文本夹具截图", true, "docs/screenshots/03–12-widget-*.png");

    // 窗口缩放后仍贴合右上角（520 宽视口，触发窄屏媒体查询）
    const resizedCssW = 520;
    const resizedCssH = 720;
    await cdpSetViewport(
      Math.round(resizedCssW * viewport.dpr),
      Math.round(resizedCssH * viewport.dpr),
    );
    await sleep(250);
    const resizedPos = await cdpEval(`(() => {
      const el = document.querySelector('#anno-weather-widget');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cr = document.querySelector('#cr-bar');
      const crRect = cr ? cr.getBoundingClientRect() : null;
      return {
        viewportW: window.innerWidth,
        viewportH: window.innerHeight,
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
        rightGap: window.innerWidth - r.right,
        crBottom: crRect ? crRect.bottom : null,
        overlapCr: crRect
          ? !(r.right <= crRect.left || r.left >= crRect.right || r.bottom <= crRect.top || r.top >= crRect.bottom)
          : false,
      };
    })()`);
    // 放大视口截图（1024 宽）：验证右上角定位仍成立，且不挤压公告栏标题
    const wideCssW = 1024;
    const wideCssH = 768;
    await cdpSetViewport(
      Math.round(wideCssW * viewport.dpr),
      Math.round(wideCssH * viewport.dpr),
    );
    await sleep(250);
    const widePos = await cdpEval(`(() => {
      const el = document.querySelector('#anno-weather-widget');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        viewportW: window.innerWidth,
        viewportH: window.innerHeight,
        left: r.left,
        right: r.right,
        top: r.top,
        width: r.width,
        height: r.height,
        rightGap: window.innerWidth - r.right,
      };
    })()`);
    await cdpScreenshot(path.join(SCREENSHOT_DIR, "13-main-page-widget-resized.png"));
    // 恢复原视口尺寸（按物理像素换算，避免残留缩放状态影响后续 Modal 断言）
    await cdpSetViewport(
      Math.round(viewport.w * viewport.dpr),
      Math.round(viewport.h * viewport.dpr),
    );
    await sleep(300);
    const restoredViewport = await cdpEval(`({ w: window.innerWidth, h: window.innerHeight })`);
    record(
      "窗口缩放到 520 宽后仍贴合右上方（right 安全间距、位于右半区、不遮挡 #cr-bar）",
      !!resizedPos &&
        Math.abs(resizedPos.viewportW - resizedCssW) <= 2 &&
        resizedPos.rightGap >= 8 &&
        resizedPos.rightGap <= 16 &&
        resizedPos.left > resizedPos.viewportW / 2 &&
        resizedPos.top < resizedPos.viewportH / 2 &&
        resizedPos.overlapCr === false &&
        (resizedPos.crBottom === null || resizedPos.top >= resizedPos.crBottom + 6),
      JSON.stringify(resizedPos),
    );
    record(
      "窗口放大到 1024 宽后仍贴合右上角（right 14 安全间距，位于右半区）",
      !!widePos &&
        Math.abs(widePos.viewportW - wideCssW) <= 2 &&
        widePos.rightGap >= 8 &&
        widePos.rightGap <= 18 &&
        widePos.left > widePos.viewportW / 2 &&
        widePos.top < widePos.viewportH / 2,
      JSON.stringify(widePos),
    );
    record(
      "缩放测试后恢复原视口（后续 Modal 与 reload 验证不受影响）",
      Math.abs(restoredViewport.w - viewport.w) <= 2 &&
        Math.abs(restoredViewport.h - viewport.h) <= 2,
      JSON.stringify({ restored: restoredViewport, expected: { w: viewport.w, h: viewport.h } }),
    );
    record(
      "已保存窗口缩放后右上角截图（1024 宽视口）",
      true,
      "docs/screenshots/13-main-page-widget-resized.png",
    );

    // 真实鼠标点击浮窗中心
    const clickRect = await cdpEval(`(() => {
      const el = document.querySelector('#anno-weather-widget');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    })()`);
    if (!clickRect) throw new Error("点击前找不到浮窗");
    const centerX = clickRect.x + clickRect.width / 2;
    const centerY = clickRect.y + clickRect.height / 2;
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

    // -----------------------------------------------------------------------
    // 五个分页：导航文案 / 切换 / 布局稳定 / 设置持久化 / 截图（未来 · 趋势 · 空气 · 设置）
    // -----------------------------------------------------------------------
    const modalContentExpr =
      'document.querySelector(\'[data-anno-modal][data-anno-plugin="anno-weather"] [data-anno-modal-content]\')';

    const navLabels = await cdpEval(`(() => {
      const content = ${modalContentExpr};
      if (!content) return null;
      return Array.from(content.querySelectorAll('.tab')).map((tab) => {
        const span = tab.querySelector('span');
        const r = tab.getBoundingClientRect();
        return {
          label: span ? span.textContent : tab.textContent,
          width: Math.round(r.width),
          x: r.x + r.width / 2,
          y: r.y + r.height / 2,
          active: tab.classList.contains('tab--active'),
        };
      });
    })()`);
    record(
      "导航文案统一为 今日 / 未来 / 趋势 / 空气 / 设置（「空气质量」→「空气」），五个标签等宽",
      Array.isArray(navLabels) &&
        navLabels.map((t) => t.label).join("/") === "今日/未来/趋势/空气/设置" &&
        navLabels[0].active === true &&
        navLabels.every((t) => Math.abs(t.width - navLabels[0].width) <= 1),
      JSON.stringify(navLabels ? navLabels.map((t) => ({ label: t.label, width: t.width })) : null),
    );

    const panelMetrics = () =>
      cdpEval(`(() => {
        const panel = document.querySelector('[data-anno-modal][data-anno-plugin="anno-weather"] [data-anno-modal-panel]');
        const content = ${modalContentExpr};
        const ui = content ? content.querySelector('.weather-ui') : null;
        if (!panel || !content || !ui) return null;
        const pr = panel.getBoundingClientRect();
        const ur = ui.getBoundingClientRect();
        return {
          panelW: Math.round(pr.width),
          panelH: Math.round(pr.height),
          uiW: Math.round(ur.width),
          uiH: Math.round(ur.height),
          scrollW: content.scrollWidth,
          clientW: content.clientWidth,
          scrollH: content.scrollHeight,
          clientH: content.clientHeight,
        };
      })()`);
    const metricsToday = await panelMetrics();

    const captureModalPanel = async (file) => {
      const rect = await cdpEval(`(() => {
        const panel = document.querySelector('[data-anno-modal][data-anno-plugin="anno-weather"] [data-anno-modal-panel]');
        if (!panel) return null;
        const r = panel.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, dpr: window.devicePixelRatio || 1 };
      })()`);
      if (!rect) throw new Error("找不到 Modal 面板（分页截图）");
      const dpr = rect.dpr || 1;
      await cdpScreenshot(file, {
        x: Math.max(0, Math.round(rect.x * dpr)),
        y: Math.max(0, Math.round(rect.y * dpr)),
        width: Math.round(rect.width * dpr),
        height: Math.round(rect.height * dpr),
      });
    };

    /**
     * 取元素内部一个「真实命中它」的视口坐标。
     * 小窗口下 #anno-weather-ui-host 有 CSS zoom（0.94），此时 getBoundingClientRect 与
     * elementFromPoint 的坐标系不一致，直接取矩形中心可能落在 3px 间隙上；这里在矩形内扫描，
     * 找到 elementFromPoint 命中的点，保证触发的是元素本身的 click。
     */
    const clickPointOf = (selector) =>
      cdpEval(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return null;
        const r = el.getBoundingClientRect();
        for (let dy = 0; dy <= r.height / 2; dy += 4) {
          for (let dx = 0; dx <= r.width / 2; dx += 4) {
            for (const corner of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
              const x = r.x + r.width / 2 + dx * corner[0];
              const y = r.y + r.height / 2 + dy * corner[1];
              const hit = document.elementFromPoint(x, y);
              if (hit === el || (hit && el.contains(hit))) return { x, y };
            }
          }
        }
        return null;
      })()`);

    const switchTab = async (index, key) => {
      const pos = await clickPointOf(
        `[data-anno-modal][data-anno-plugin="anno-weather"] .tab:nth-of-type(${index + 1})`,
      );
      if (!pos) throw new Error("找不到标签：" + index);
      await cdpClick(pos.x, pos.y);
      await waitUntil(
        () =>
          cdpEval(`(() => {
            const content = ${modalContentExpr};
            if (!content) return false;
            if (${index} === 0) {
              const hero = content.querySelector('.hero');
              const visiblePages = content.querySelectorAll('.awu-page--visible').length;
              return !!hero && getComputedStyle(hero).display !== 'none' && visiblePages === 0;
            }
            const page = content.querySelector('[data-page="${key}"]');
            if (!page) return false;
            const hero = content.querySelector('.hero');
            return (
              page.classList.contains('awu-page--visible') &&
              getComputedStyle(page).display !== 'none' &&
              !!hero &&
              getComputedStyle(hero).display === 'none'
            );
          })()`),
        6000,
        "切换到 " + key + " 页",
      );
    };

    // ---- 未来 ----
    await switchTab(1, "future");
    const futureInfo = await cdpEval(`(() => {
      const content = ${modalContentExpr};
      const page = content.querySelector('[data-page="future"]');
      const rows = Array.from(page.querySelectorAll('.awu-day'));
      return {
        height: Math.round(page.getBoundingClientRect().height),
        rowCount: rows.length,
        tags: rows.map((r) => (r.querySelector('.awu-day__tag') || {}).textContent || ''),
        dates: rows.map((r) => (r.querySelector('.awu-day__md') || {}).textContent || ''),
        descs: rows.map((r) => (r.querySelector('.awu-day__desc') || {}).textContent || ''),
        rains: rows.map((r) => (r.querySelector('.awu-day__rain') || {}).textContent || ''),
        mins: rows.map((r) => (r.querySelector('.awu-day__min') || {}).textContent || ''),
        maxs: rows.map((r) => (r.querySelector('.awu-day__max') || {}).textContent || ''),
        icons: rows.map((r) => {
          const use = r.querySelector('use');
          return use ? use.getAttribute('href') : '';
        }),
        todayIndex: rows.findIndex((r) => r.classList.contains('awu-day--today')),
        title: (page.querySelector('.awu-card__title') || {}).textContent || '',
      };
    })()`);
    record(
      "「未来」页：7 天列表（日期+星期/图标/天气描述/降水概率/最低最高温度），今天高亮",
      !!futureInfo &&
        Math.abs(futureInfo.height - 696) <= 1 &&
        futureInfo.rowCount === 7 &&
        futureInfo.todayIndex === 0 &&
        /^今天$/.test(futureInfo.tags[0]) &&
        futureInfo.dates.every((d) => /^\d+月\d+日$/.test(d)) &&
        futureInfo.descs.every((d) => d.length > 0) &&
        futureInfo.mins.every((t) => t === "—" || /^-?\d+°$/.test(t)) &&
        futureInfo.maxs.every((t) => t === "—" || /^-?\d+°$/.test(t)) &&
        futureInfo.rains.every((t) => t === "—" || /^降水 \d+%$/.test(t)) &&
        futureInfo.icons.every((h) => /^#w-|^#wx-/.test(String(h))),
      JSON.stringify(futureInfo),
    );
    await captureModalPanel(path.join(SCREENSHOT_DIR, "14-modal-future.png"));
    const metricsFuture = await panelMetrics();

    // ---- 趋势 ----
    await switchTab(2, "trend");
    const trendInfo = await cdpEval(`(() => {
      const content = ${modalContentExpr};
      const page = content.querySelector('[data-page="trend"]');
      const svgs = Array.from(page.querySelectorAll('svg.awu-chart__svg'));
      return {
        height: Math.round(page.getBoundingClientRect().height),
        cards: page.querySelectorAll('.awu-card').length,
        titles: Array.from(page.querySelectorAll('.awu-card__title')).map((t) => t.textContent),
        svgCount: svgs.length,
        paths: svgs.map((s) => s.querySelectorAll('path').length),
        circles: svgs.map((s) => s.querySelectorAll('circle').length),
        rects: svgs.map((s) => s.querySelectorAll('rect').length),
        texts: svgs.map((s) => s.querySelectorAll('text').length),
      };
    })()`);
    record(
      "「趋势」页：逐小时温度 / 每日高低温 / 降水概率三张图，全部由真实数据绘制",
      !!trendInfo &&
        Math.abs(trendInfo.height - 696) <= 1 &&
        trendInfo.cards === 3 &&
        trendInfo.svgCount === 3 &&
        trendInfo.paths[0] >= 2 &&
        trendInfo.circles[0] >= 2 &&
        trendInfo.texts.every((n) => n >= 4) &&
        trendInfo.rects[2] >= 1,
      JSON.stringify(trendInfo),
    );
    await captureModalPanel(path.join(SCREENSHOT_DIR, "15-modal-trend.png"));
    const metricsTrend = await panelMetrics();

    // ---- 空气 ----
    await switchTab(3, "air");
    const airPageInfo = await cdpEval(`(() => {
      const content = ${modalContentExpr};
      const page = content.querySelector('[data-page="air"]');
      const pollutants = Array.from(page.querySelectorAll('.awu-pollutant')).map((p) => ({
        name: (p.querySelector('.awu-pollutant__name') || {}).textContent || '',
        value: (p.querySelector('.awu-pollutant__value') || {}).textContent || '',
        unit: (p.querySelector('.awu-pollutant__unit') || {}).textContent || '',
      }));
      return {
        height: Math.round(page.getBoundingClientRect().height),
        aqi: (page.querySelector('.awu-air__value') || {}).textContent || '',
        pill: (page.querySelector('.awu-air__pill') || {}).textContent || '',
        primary: (page.querySelector('.awu-air__primary-value') || {}).textContent || '',
        segs: page.querySelectorAll('.awu-air__seg').length,
        markers: page.querySelectorAll('.awu-air__marker').length,
        pollutants,
        note: (page.querySelector('.awu-air__note') || {}).textContent || '',
      };
    })()`);
    record(
      "「空气」页：AQI + 等级 + 首要污染物 + 六项污染物浓度（缺失时显示「暂无数据」/「—」）",
      !!airPageInfo &&
        Math.abs(airPageInfo.height - 696) <= 1 &&
        (airPageInfo.aqi === "—" || /^\d+$/.test(airPageInfo.aqi)) &&
        airPageInfo.pill.length > 0 &&
        airPageInfo.primary.length > 0 &&
        airPageInfo.segs === 6 &&
        airPageInfo.markers === (airPageInfo.aqi === "—" ? 0 : 1) &&
        airPageInfo.pollutants.length === 6 &&
        airPageInfo.pollutants.map((p) => p.name).join(",") === "PM2.5,PM10,O₃,NO₂,SO₂,CO" &&
        airPageInfo.pollutants.every((p) => p.value === "—" || /^\d+$/.test(p.value)) &&
        airPageInfo.pollutants.every((p) => p.unit === "μg/m³"),
      JSON.stringify({
        state: airPageInfo.aqi === "—" ? "missing" : "available",
        aqi: airPageInfo.aqi,
        pill: airPageInfo.pill,
        primary: airPageInfo.primary,
        pollutants: airPageInfo.pollutants.map((p) => p.name + "=" + p.value),
      }),
    );
    await captureModalPanel(path.join(SCREENSHOT_DIR, "16-modal-air.png"));
    const metricsAir = await panelMetrics();

    // ---- 设置（默认回显）----
    await switchTab(4, "setting");
    const settingInfo = await cdpEval(`(() => {
      const content = ${modalContentExpr};
      const page = content.querySelector('[data-page="setting"]');
      return {
        height: Math.round(page.getBoundingClientRect().height),
        buttons: Array.from(page.querySelectorAll('[data-setting]')).map((b) => ({
          setting: b.getAttribute('data-setting'),
          value: b.getAttribute('data-value'),
          active: b.classList.contains('awu-seg__btn--active'),
        })),
        location: (page.querySelector('.awu-setting__location') || {}).textContent || '',
        updated: (page.querySelector('.awu-setting__updated') || {}).textContent || '',
        state: (page.querySelector('.awu-setting__state') || {}).textContent || '',
        note: (page.querySelector('.awu-setting__note') || {}).textContent || '',
      };
    })()`);
    const activeSetting = (info, setting) =>
      (info ? info.buttons.filter((b) => b.setting === setting && b.active) : []).map((b) => b.value);
    record(
      "「设置」页：仅当前可用设置项（更新间隔 / 浮窗提醒）+ 当前信息；默认值正确回显",
      !!settingInfo &&
        Math.abs(settingInfo.height - 696) <= 1 &&
        settingInfo.buttons.length === 5 &&
        activeSetting(settingInfo, "refresh").join(",") === "10" &&
        activeSetting(settingInfo, "reminders").join(",") === "on" &&
        settingInfo.location === "海口美兰区" &&
        /^\d+月\d+日 \d{2}:\d{2}/.test(settingInfo.updated) &&
        settingInfo.state === "实时数据" &&
        settingInfo.note.length > 0,
      JSON.stringify(settingInfo),
    );
    await captureModalPanel(path.join(SCREENSHOT_DIR, "17-modal-setting.png"));
    const metricsSetting = await panelMetrics();

    record(
      "分页切换后布局稳定（面板/画布尺寸一致、画布无滚动、每页内容高度同为 696）",
      !!metricsToday &&
        !!metricsFuture &&
        !!metricsTrend &&
        !!metricsAir &&
        !!metricsSetting &&
        [metricsFuture, metricsTrend, metricsAir, metricsSetting].every(
          (m) =>
            m.panelW === metricsToday.panelW &&
            m.panelH === metricsToday.panelH &&
            m.uiW === metricsToday.uiW &&
            m.uiH === metricsToday.uiH &&
            m.scrollW <= m.clientW + 1 &&
            m.scrollH <= m.clientH + 1,
        ) &&
        metricsToday.scrollW <= metricsToday.clientW + 1 &&
        metricsToday.scrollH <= metricsToday.clientH + 1,
      JSON.stringify({
        today: metricsToday,
        future: metricsFuture,
        trend: metricsTrend,
        air: metricsAir,
        setting: metricsSetting,
      }),
    );

    // ---- 设置交互：点选 30 分钟与关闭浮窗提醒 → 立即保存 + 立即生效 ----
    const clickSettingButton = async (selector) => {
      const pos = await clickPointOf(selector);
      if (!pos) throw new Error("找不到设置按钮：" + selector);
      await cdpClick(pos.x, pos.y);
    };
    const readSettingsOnDisk = () => {
      try {
        const raw = JSON.parse(
          fs.readFileSync(path.join(DATA_DIR, "plugin-data", `${PLUGIN_ID}.json`), "utf8"),
        );
        return raw["weather.settings.v1"] || null;
      } catch {
        return null;
      }
    };
    const settingSelector = (setting, value) =>
      `[data-anno-modal][data-anno-plugin="anno-weather"] [data-setting="${setting}"][data-value="${value}"]`;
    const activeValues = async (setting) =>
      cdpEval(`(() => {
        const content = ${modalContentExpr};
        if (!content) return [];
        return Array.from(content.querySelectorAll('[data-setting="${setting}"]'))
          .filter((b) => b.classList.contains('awu-seg__btn--active'))
          .map((b) => b.getAttribute('data-value'));
      })()`);
    const widgetAriaBefore = await cdpEval(
      `(() => { const el = document.querySelector('#anno-weather-widget'); return el ? el.getAttribute('aria-label') || '' : ''; })()`,
    );

    await clickSettingButton(settingSelector("refresh", "30"));
    await waitUntil(
      async () => (await activeValues("refresh")).join(",") === "30",
      5000,
      "设置页回显 30 分钟",
    );
    const settingsAfterRefresh = await waitUntil(
      () => {
        const s = readSettingsOnDisk();
        return s && s.refreshMinutes === 30 ? s : null;
      },
      5000,
      "刷新间隔设置写入 anno.storage",
    );
    record(
      "设置页「天气更新间隔」改为 30 分钟：立即写入 anno.storage 并生效（插件日志确认）",
      !!settingsAfterRefresh &&
        settingsAfterRefresh.refreshMinutes === 30 &&
        /天气更新间隔已调整为 30 分钟/.test(readRunLog()),
      JSON.stringify(settingsAfterRefresh),
    );

    await clickSettingButton(settingSelector("reminders", "off"));
    await waitUntil(
      async () => (await activeValues("reminders")).join(",") === "off",
      5000,
      "设置页回显关闭浮窗提醒",
    );
    const settingsAfterReminders = await waitUntil(
      () => {
        const s = readSettingsOnDisk();
        return s && s.widgetReminders === false ? s : null;
      },
      5000,
      "浮窗提醒开关写入 anno.storage",
    );
    const widgetAriaAfter = await waitUntil(
      () =>
        cdpEval(`(() => {
          const el = document.querySelector('#anno-weather-widget');
          if (!el) return null;
          const aria = el.getAttribute('aria-label') || '';
          if (!aria) return null;
          // 关闭提醒后浮窗只剩天气主体（不含「今天较冷/较热/有雨」提示）
          return /今天(较冷|较热|有雨)/.test(aria) ? null : aria;
        })()`),
      5000,
      "浮窗立即移除提醒内容",
    );
    record(
      "设置页「浮窗天气提醒」关闭：立即写入 anno.storage，浮窗立即只剩天气主体",
      !!settingsAfterReminders &&
        settingsAfterReminders.widgetReminders === false &&
        /浮窗天气提醒已关闭/.test(readRunLog()) &&
        !!widgetAriaAfter,
      JSON.stringify({ settings: settingsAfterReminders, ariaBefore: widgetAriaBefore, ariaAfter: widgetAriaAfter }),
    );

    // 切回今日（后续关闭 / 重开 / reload 验证沿用原流程）
    await switchTab(0, "today");

    // -----------------------------------------------------------------------
    // 详情 Modal 滚动验证（补充 Bug：天气详情视图上下滚动失效）
    //   1. 缩小窗口高度 → 页面主体是唯一的纵向滚动容器；
    //   2. 滚轮 / 触摸滑动都能滚到底并回到顶部；滚轮事件未被上层阻止；
    //   3. 导航（.topbar）与底部信息条保持可见，面板尺寸不变（不随内容拉长）；
    //   4. 五个分页都能独立滚动，切换分页时滚动位置回到顶部；
    //   5. 宿主内容槽不滚动 → 无双滚动条；画布不被滚动条挤压。
    // -----------------------------------------------------------------------
    const scrollDpr = viewport.dpr || 1;
    await cdpSetViewport(Math.round(768 * scrollDpr), Math.round(541 * scrollDpr));
    await sleep(600);

    const readScrollState = () =>
      cdpEval(`(() => {
        const overlay = document.querySelector('[data-anno-modal][data-anno-plugin="anno-weather"]');
        const content = ${modalContentExpr};
        const panel = overlay.querySelector('[data-anno-modal-panel]');
        const topbar = content.querySelector('.topbar');
        const footer = content.querySelector('.footer');
        const scroll = content.querySelector('.awu-scroll');
        const inner = content.querySelector('.awu-scroll__inner');
        const ui = content.querySelector('.weather-ui');
        if (!panel || !content || !scroll || !topbar || !footer || !ui) return null;
        const pr = panel.getBoundingClientRect();
        const tr = topbar.getBoundingClientRect();
        const fr = footer.getBoundingClientRect();
        const sr = scroll.getBoundingClientRect();
        const ir = inner ? inner.getBoundingClientRect() : null;
        // #anno-weather-ui-host 在小窗口下有 CSS zoom，getBoundingClientRect 与视觉坐标不一致；
        // 是否仍在画布内改用布局坐标（offsetTop 链 + clientHeight，同一坐标系）。
        const insideUi = (el) => {
          let top = 0;
          let node = el;
          while (node && node !== ui) {
            top += node.offsetTop;
            node = node.offsetParent;
          }
          return node === ui && top >= -1 && top + el.offsetHeight <= ui.clientHeight + 1;
        };
        const scrollables = Array.from(content.querySelectorAll('*')).filter((el) => {
          const cs = getComputedStyle(el);
          return (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1;
        }).map((el) => ({ cls: String(el.className).slice(0, 40), scrollH: el.scrollHeight, clientH: el.clientHeight }));
        return {
          viewport: [innerWidth, innerHeight],
          panel: { x: Math.round(pr.x), y: Math.round(pr.y), w: Math.round(pr.width), h: Math.round(pr.height) },
          content: {
            scrollH: content.scrollHeight, clientH: content.clientHeight,
            scrollW: content.scrollWidth, clientW: content.clientWidth,
            scrollTop: content.scrollTop,
          },
          ui: { w: Math.round(ui.getBoundingClientRect().width), h: Math.round(ui.getBoundingClientRect().height) },
          scroll: {
            sh: scroll.scrollHeight, ch: scroll.clientHeight,
            sw: scroll.scrollWidth, cw: scroll.clientWidth,
            top: scroll.scrollTop, oy: getComputedStyle(scroll).overflowY, ox: getComputedStyle(scroll).overflowX,
            minH: getComputedStyle(scroll).minHeight,
            x: Math.round(sr.x), y: Math.round(sr.y), w: Math.round(sr.width), h: Math.round(sr.height),
            innerW: ir ? Math.round(ir.width) : null,
          },
          topbar: { x: Math.round(tr.x), y: Math.round(tr.y), w: Math.round(tr.width), h: Math.round(tr.height), inside: insideUi(topbar), offsetTop: topbar.offsetTop },
          footer: { x: Math.round(fr.x), y: Math.round(fr.y), w: Math.round(fr.width), h: Math.round(fr.height), inside: insideUi(footer), offsetTop: footer.offsetTop },
          scrollables,
          title: overlay.querySelector('[data-anno-modal-title]').textContent,
        };
      })()`);

    const scrollCenter = () =>
      cdpEval(`(() => {
        const s = ${modalContentExpr}.querySelector('.awu-scroll');
        const r = s.getBoundingClientRect();
        return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height * 0.6) };
      })()`);

    const shrunkTop = await readScrollState();
    record(
      "缩小窗口高度后：页面主体 .awu-scroll 是唯一纵向滚动容器（min-height:0 / overflow-y:auto），宿主内容槽不滚动（无双滚动条）",
      !!shrunkTop &&
        shrunkTop.scroll.oy === "auto" &&
        shrunkTop.scroll.ox === "hidden" &&
        shrunkTop.scroll.minH === "0px" &&
        shrunkTop.scroll.sh > shrunkTop.scroll.ch + 100 &&
        shrunkTop.scroll.top === 0 &&
        shrunkTop.content.scrollH <= shrunkTop.content.clientH + 1 &&
        shrunkTop.scrollables.length === 1 &&
        shrunkTop.scrollables[0].cls.includes("awu-scroll") &&
        shrunkTop.scroll.innerW === 749 &&
        shrunkTop.scroll.cw >= 740 &&
        shrunkTop.panel.h <= shrunkTop.viewport[1] - 30 &&
        shrunkTop.ui.h <= shrunkTop.viewport[1],
      JSON.stringify(shrunkTop),
    );
    record(
      "缩小窗口后导航与底部信息条仍完整可见（面板不随内容拉长）",
      !!shrunkTop &&
        shrunkTop.topbar.inside === true &&
        shrunkTop.footer.inside === true &&
        shrunkTop.topbar.h === 55 &&
        shrunkTop.footer.h === 49,
      JSON.stringify({ topbar: shrunkTop.topbar, footer: shrunkTop.footer, panel: shrunkTop.panel }),
    );

    const panelBeforeScroll = shrunkTop.panel;
    const scrollPt = await scrollCenter();
    // 记录滚轮事件是否被上层容器阻止（window 冒泡阶段读取 defaultPrevented）
    await cdpEval(`(() => {
      window.__awuWheel = { count: 0, prevented: 0 };
      window.addEventListener('wheel', (e) => {
        window.__awuWheel.count += 1;
        if (e.defaultPrevented) window.__awuWheel.prevented += 1;
      }, { passive: true });
      return true;
    })()`);
    await cdpWheel(scrollPt.x, scrollPt.y, 300);
    await sleep(350);
    const wheelMid = await readScrollState();
    await cdpWheel(scrollPt.x, scrollPt.y, 4000);
    await sleep(350);
    const wheelBottom = await readScrollState();
    const wheelEvents = await cdpEval(`window.__awuWheel || { count: 0, prevented: 0 }`);
    await captureModalPanel(path.join(SCREENSHOT_DIR, "23-modal-scroll-bottom.png"));
    record(
      "鼠标滚轮可以向下滚动到最底部（滚轮事件未被上层容器阻止）",
      !!wheelMid &&
        !!wheelBottom &&
        wheelMid.scroll.top > 50 &&
        Math.abs(wheelBottom.scroll.top - (wheelBottom.scroll.sh - wheelBottom.scroll.ch)) <= 2 &&
        wheelEvents.count > 0 &&
        wheelEvents.prevented === 0,
      JSON.stringify({
        mid: wheelMid ? wheelMid.scroll.top : null,
        bottom: wheelBottom ? wheelBottom.scroll.top : null,
        max: wheelBottom ? wheelBottom.scroll.sh - wheelBottom.scroll.ch : null,
        wheelEvents,
      }),
    );
    record(
      "滚动时面板 / 导航 / 底部信息条位置不变（仅页面主体滚动，无布局跳动）",
      !!wheelBottom &&
        JSON.stringify(wheelBottom.panel) === JSON.stringify(panelBeforeScroll) &&
        JSON.stringify(wheelBottom.topbar) === JSON.stringify(shrunkTop.topbar) &&
        JSON.stringify(wheelBottom.footer) === JSON.stringify(shrunkTop.footer) &&
        wheelBottom.scroll.h === shrunkTop.scroll.h,
      JSON.stringify({ panel: wheelBottom.panel, topbar: wheelBottom.topbar, footer: wheelBottom.footer }),
    );
    await cdpWheel(scrollPt.x, scrollPt.y, -4000);
    await sleep(350);
    const wheelTop = await readScrollState();
    await captureModalPanel(path.join(SCREENSHOT_DIR, "24-modal-scroll-top.png"));
    record(
      "鼠标滚轮可以滚回顶部（scrollTop 归 0）",
      !!wheelTop && wheelTop.scroll.top === 0,
      JSON.stringify({ top: wheelTop ? wheelTop.scroll.top : null }),
    );
    // 触控板：小步长（deltaY=40）也能滚动
    await cdpWheel(scrollPt.x, scrollPt.y, 40);
    await sleep(300);
    const trackpadState = await readScrollState();
    record(
      "触控板小步滚动（deltaY=40）也能滚动页面主体",
      !!trackpadState && trackpadState.scroll.top > 0,
      JSON.stringify({ top: trackpadState ? trackpadState.scroll.top : null }),
    );
    await cdpWheel(scrollPt.x, scrollPt.y, -4000);
    await sleep(300);

    // 触摸滑动（手指上滑 = 内容向下滚动）
    await cdpTouchScroll(scrollPt.x, scrollPt.y, -240);
    await sleep(450);
    const touchState = await readScrollState();
    record(
      "触摸滑动（touchMove）同样可以滚动页面主体",
      !!touchState && touchState.scroll.top > 50,
      JSON.stringify({
        top: touchState ? touchState.scroll.top : null,
        max: touchState ? touchState.scroll.sh - touchState.scroll.ch : null,
      }),
    );
    // 触摸验证后回到顶部，保证后续"切换分页默认从顶部开始"的起点断言干净
    await cdpWheel(scrollPt.x, scrollPt.y, -4000);
    await sleep(300);

    // 五个分页：每页都能滚动，切换分页时滚动位置默认回到顶部
    const pageKeys = ["today", "future", "trend", "air", "setting"];
    const pageScrollInfo = [];
    for (let i = 0; i < pageKeys.length; i += 1) {
      if (i > 0) {
        // 切换前把上一页滚到底，验证切换后滚动位置归零
        await cdpWheel(scrollPt.x, scrollPt.y, 4000);
        await sleep(250);
        await switchTab(i, pageKeys[i]);
        await sleep(250);
      }
      const atTop = await readScrollState();
      await cdpWheel(scrollPt.x, scrollPt.y, 4000);
      await sleep(300);
      const atBottom = await readScrollState();
      pageScrollInfo.push({
        key: pageKeys[i],
        title: atTop ? atTop.title : null,
        topAfterSwitch: atTop ? atTop.scroll.top : null,
        sh: atTop ? atTop.scroll.sh : null,
        ch: atTop ? atTop.scroll.ch : null,
        bottom: atBottom ? atBottom.scroll.top : null,
        max: atBottom ? atBottom.scroll.sh - atBottom.scroll.ch : null,
        scrollables: atBottom ? atBottom.scrollables.length : null,
      });
      if (pageKeys[i] === "future") {
        await captureModalPanel(path.join(SCREENSHOT_DIR, "25-modal-scroll-future.png"));
      }
      if (pageKeys[i] === "air") {
        await captureModalPanel(path.join(SCREENSHOT_DIR, "26-modal-scroll-air.png"));
      }
    }
    record(
      "五个分页（今日/未来/趋势/空气/设置）均可独立滚动到底部，切换分页后滚动位置默认回到顶部",
      pageScrollInfo.length === 5 &&
        pageScrollInfo.every(
          (p) =>
            p.topAfterSwitch === 0 &&
            p.title !== null &&
            p.sh > p.ch + 100 &&
            Math.abs(p.bottom - p.max) <= 2 &&
            p.scrollables === 1,
        ),
      JSON.stringify(pageScrollInfo),
    );
    // 切回今日，恢复视口（后续关闭 / 重开 / reload 验证沿用原流程）
    await switchTab(0, "today");
    await cdpSetViewport(
      Math.round(viewport.w * scrollDpr),
      Math.round(viewport.h * scrollDpr),
    );
    await sleep(450);
    const restoredScroll = await readScrollState();
    record(
      "恢复窗口高度后：内容不溢出时内部滚动容器不出现滚动条，面板尺寸恢复原值",
      !!restoredScroll &&
        restoredScroll.scroll.sh <= restoredScroll.scroll.ch + 1 &&
        restoredScroll.scroll.top === 0 &&
        restoredScroll.content.scrollH <= restoredScroll.content.clientH + 1 &&
        restoredScroll.scrollables.length === 0 &&
        Math.abs(restoredScroll.viewport[1] - viewport.h) <= 2 &&
        Math.abs(restoredScroll.panel.h - metricsToday.panelH) <= 1 &&
        restoredScroll.ui.h === metricsToday.uiH,
      JSON.stringify({
        viewport: restoredScroll ? restoredScroll.viewport : null,
        panel: restoredScroll ? restoredScroll.panel : null,
        expectedPanelH: metricsToday.panelH,
        scroll: restoredScroll ? restoredScroll.scroll : null,
        scrollables: restoredScroll ? restoredScroll.scrollables : null,
      }),
    );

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

    // 重新打开后仍回显已保存的设置（30 分钟 / 关闭提醒）→ 验证「初始化时正确回显」
    await switchTab(4, "setting");
    const settingReopened = await cdpEval(`(() => {
      const content = ${modalContentExpr};
      if (!content) return null;
      const page = content.querySelector('[data-page="setting"]');
      if (!page || !page.classList.contains('awu-page--visible')) return null;
      return Array.from(page.querySelectorAll('[data-setting]'))
        .filter((b) => b.classList.contains('awu-seg__btn--active'))
        .map((b) => b.getAttribute('data-setting') + '=' + b.getAttribute('data-value'));
    })()`);
    record(
      "重新打开 Modal 后设置页回显已保存配置（30 分钟 / 关闭提醒）",
      Array.isArray(settingReopened) &&
        settingReopened.includes("refresh=30") &&
        settingReopened.includes("reminders=off"),
      JSON.stringify(settingReopened),
    );
    await captureModalPanel(path.join(SCREENSHOT_DIR, "18-modal-setting-echo.png"));
    await switchTab(0, "today");

    // -----------------------------------------------------------------------
    // 无数据 / 部分数据夹具截图（用编译产物里真实的 render*Page 渲染，只是替换容器内容）
    // -----------------------------------------------------------------------
    const pagesUi = require(path.join(ARTIFACT_DIR, "ui", "pages.js"));
    const pollutantNames = ["PM2.5", "PM10", "O₃", "NO₂", "SO₂", "CO"];
    const emptyView = {
      hours: Array.from({ length: 6 }, (_, i) => ({
        label: i === 0 ? "现在" : "—",
        tempText: "—",
        icon: "unknown",
        temperature: null,
        precipProbability: null,
      })),
      days: [],
      air: {
        available: false,
        aqi: null,
        aqiText: "—",
        category: "暂无数据",
        level: "unknown",
        primaryText: "—",
        pollutants: pollutantNames.map((name, i) => ({ key: "p" + i, name, valueText: "—" })),
      },
      emptyText: "天气数据暂不可用，请稍后重试。",
    };
    const partialDays = [
      {
        dateText: "12月27日", tagText: "今天", isToday: true, icon: "partly", text: "多云",
        min: 13, max: 16, minText: "13°", maxText: "16°",
        precipProbability: null, precipText: "—",
      },
      {
        dateText: "12月28日", tagText: "明天", isToday: false, icon: "unknown", text: "未知",
        min: null, max: 21, minText: "—", maxText: "21°",
        precipProbability: null, precipText: "—",
      },
    ];
    const partialView = {
      hours: [
        { label: "现在", tempText: "15°", icon: "partly", temperature: 15, precipProbability: null },
        { label: "15时", tempText: "—", icon: "unknown", temperature: null, precipProbability: null },
        { label: "16时", tempText: "14°", icon: "rain", temperature: 14, precipProbability: 50 },
        { label: "17时", tempText: "—", icon: "unknown", temperature: null, precipProbability: null },
        { label: "18时", tempText: "—", icon: "unknown", temperature: null, precipProbability: null },
        { label: "19时", tempText: "—", icon: "unknown", temperature: null, precipProbability: null },
      ],
      days: partialDays,
      air: {
        available: true,
        aqi: 132,
        aqiText: "132",
        category: "轻度污染",
        level: "light",
        primaryText: "PM2.5",
        pollutants: [
          { key: "pm25", name: "PM2.5", valueText: "100" },
          { key: "pm10", name: "PM10", valueText: "120" },
          { key: "o3", name: "O₃", valueText: "96" },
          { key: "no2", name: "NO₂", valueText: "—" },
          { key: "so2", name: "SO₂", valueText: "—" },
          { key: "co", name: "CO", valueText: "—" },
        ],
      },
      emptyText: "正在获取天气数据…",
    };
    const injectPageHtml = async (key, html) =>
      cdpEval(`(() => {
        const content = ${modalContentExpr};
        const page = content ? content.querySelector('[data-page="${key}"]') : null;
        if (!page) return false;
        page.innerHTML = ${JSON.stringify(html)};
        return true;
      })()`);

    await injectPageHtml("future", pagesUi.renderFuturePage(emptyView));
    await switchTab(1, "future");
    const futureEmpty = await cdpEval(`(() => {
      const content = ${modalContentExpr};
      const page = content ? content.querySelector('[data-page="future"]') : null;
      return page ? { text: page.textContent, empty: page.querySelectorAll('.awu-empty').length, rows: page.querySelectorAll('.awu-day').length } : null;
    })()`);
    await captureModalPanel(path.join(SCREENSHOT_DIR, "19-modal-future-empty.png"));

    await injectPageHtml("trend", pagesUi.renderTrendPage(emptyView));
    await switchTab(2, "trend");
    const trendEmpty = await cdpEval(`(() => {
      const content = ${modalContentExpr};
      const page = content ? content.querySelector('[data-page="trend"]') : null;
      return page ? { text: page.textContent, svg: page.querySelectorAll('svg.awu-chart__svg').length } : null;
    })()`);
    await captureModalPanel(path.join(SCREENSHOT_DIR, "20-modal-trend-empty.png"));

    await injectPageHtml("air", pagesUi.renderAirPage(partialView));
    await switchTab(3, "air");
    const airPartial = await cdpEval(`(() => {
      const content = ${modalContentExpr};
      const page = content ? content.querySelector('[data-page="air"]') : null;
      if (!page) return null;
      return {
        aqi: (page.querySelector('.awu-air__value') || {}).textContent || '',
        pill: (page.querySelector('.awu-air__pill') || {}).textContent || '',
        level: (page.querySelector('.awu-air__pill') || {}).className || '',
        missing: page.querySelectorAll('.awu-pollutant__value--none').length,
        marker: page.querySelectorAll('.awu-air__marker').length,
      };
    })()`);
    await captureModalPanel(path.join(SCREENSHOT_DIR, "21-modal-air-partial.png"));

    await injectPageHtml("future", pagesUi.renderFuturePage(partialView));
    await switchTab(1, "future");
    const futurePartial = await cdpEval(`(() => {
      const content = ${modalContentExpr};
      const page = content ? content.querySelector('[data-page="future"]') : null;
      if (!page) return null;
      const rows = Array.from(page.querySelectorAll('.awu-day'));
      return {
        rows: rows.length,
        minTexts: rows.map((r) => (r.querySelector('.awu-day__min') || {}).textContent || ''),
        maxTexts: rows.map((r) => (r.querySelector('.awu-day__max') || {}).textContent || ''),
        rains: rows.map((r) => (r.querySelector('.awu-day__rain') || {}).textContent || ''),
      };
    })()`);
    await captureModalPanel(path.join(SCREENSHOT_DIR, "22-modal-future-partial.png"));

    record(
      "无数据 / 部分数据夹具：空状态简洁、缺失显示「—」、不画伪造曲线、不显示 0",
      !!futureEmpty &&
        futureEmpty.rows === 0 &&
        futureEmpty.empty === 1 &&
        futureEmpty.text.includes("暂无预报数据") &&
        futureEmpty.text.includes("天气数据暂不可用") &&
        !!trendEmpty &&
        trendEmpty.svg === 0 &&
        trendEmpty.text.includes("暂无趋势数据") &&
        !!airPartial &&
        airPartial.aqi === "132" &&
        airPartial.pill === "轻度污染" &&
        airPartial.level.includes("awu-air__pill--light") &&
        airPartial.missing === 3 &&
        airPartial.marker === 1 &&
        !!futurePartial &&
        futurePartial.rows === 2 &&
        futurePartial.minTexts.join(",") === "13°,—" &&
        futurePartial.maxTexts.join(",") === "16°,21°" &&
        futurePartial.rains.join(",") === "—,—",
      JSON.stringify({ futureEmpty, trendEmpty, airPartial, futurePartial }),
    );
    log("已保存无数据 / 部分数据夹具截图：19–22-modal-*.png");

    // 页面 reload：旧文档句柄失效 → 插件应在新的就绪周期重新挂载浮窗
    // 在旧文档上打标记：reload 提交后新文档里该标记消失，用来判断确实进入了新文档
    // （只等 1.5s 再查浮窗数量可能仍在旧文档上，导致「旧外壳残留」假失败）。
    await cdpEval(`(() => { window.__awuOldDoc = true; location.reload(); return true; })()`);
    log("已触发页面 reload，等待插件重新挂载浮窗（新 session）");
    const remounted = await waitUntil(
      () =>
        cdpEval(`(() => {
          if (window.__awuOldDoc === true) return null;
          const els = document.querySelectorAll('#anno-weather-widget');
          if (els.length !== 1) return null;
          const text = els[0].textContent || '';
          if (!text.includes('°')) return null;
          return { count: els.length, text };
        })()`),
      120000,
      "reload 后重新挂载浮窗（新文档）",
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
