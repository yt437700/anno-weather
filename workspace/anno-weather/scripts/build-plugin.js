#!/usr/bin/env node
/**
 * Weather Plugin 开发构建脚本（TypeScript → 独立产物目录 → DevKit 加载）
 * ============================================================================
 * 流程（与 docs/dev-workflow.md 一致）：
 *
 *   src 下的 .ts  ──tsc──▶  <kit>/workspace/plugins/anno-weather/   ← DevKit 实际加载的产物目录
 *                                       ▲
 *   ui/*（负责人交付的 HTML/CSS/字体）──build-ui-assets──▶ src/ui/generated.ts ──┘
 *
 * 关键约定（依据见 docs/dev-workflow.md）：
 *   1. 产物目录 = 原程序外部插件加载目录 `<外部插件目录>/<插件ID>/`，本工程为
 *      `<kit>/workspace/plugins/anno-weather/`（DevKit 的 externalPluginsDir = `<kit>/workspace/plugins`）。
 *      它不在插件源码工程 `workspace/anno-weather/` 内 —— 源码目录不会出现编译生成的 JS。
 *   2. 构建前先清空产物目录；tsc 带 `noEmitOnError`。任何一步失败立即退出，
 *      产物目录保持为空 —— DevKit 扫描不到 `<id>/main.js`，不会误加载旧版本。
 *   3. 原程序插件规范**没有 manifest**（`src/plugin-system/external.ts` 只检查 `<id>/main.js`）；
 *      本插件的静态资源（负责人 ui/ 的 HTML/CSS/字体）在构建期内联进 ui/generated.js，
 *      运行期不读外部文件。因此产物目录只需要编译后的 CommonJS 模块，
 *      这里会校验依赖闭包与内联资源完整，缺一不可。
 *   4. 可用环境变量 `ANNO_WEATHER_PLUGIN_DIR` 覆盖产物目录（构建守卫测试用）；
 *      覆盖后的目录同样不能位于插件工程内。
 *
 * 用法：node scripts/build-plugin.js（或 npm run build）
 */

"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

/** 插件工程根：workspace/anno-weather */
const PROJECT_ROOT = path.resolve(__dirname, "..");
/** DevKit 套件根（本仓库根）：workspace/anno-weather → ../.. */
const KIT_ROOT = path.resolve(PROJECT_ROOT, "..", "..");
const PLUGIN_ID = "anno-weather";
/** DevKit 的外部插件目录（与 scripts/write-runtime-config.* 写出的 externalPluginsDir 一致） */
const EXTERNAL_PLUGINS_DIR = path.join(KIT_ROOT, "workspace", "plugins");

function log(message) {
  process.stdout.write("[build-plugin] " + message + "\n");
}

function fail(message) {
  process.stderr.write("[build-plugin] 失败：" + message + "\n");
  process.exit(1);
}

function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * 解析 DevKit 的 externalPluginsDir（插件实际加载目录）：
 *   1. 若套件里已有 devkit-config.json（start-dev 写出的运行时配置），按原程序同样的规则解析
 *      —— 目录相对 `process.execPath` 所在目录（runtime/anno/）；
 *   2. 否则用 DevKit 固定布局 `<kit>/workspace/plugins`（scripts/write-runtime-config.* 的默认值）。
 * 见原程序 src/plugin-system/devkit.ts resolveDevkitPaths / external.ts scanExternalPlugins。
 */
function resolveExternalPluginsDir() {
  const candidates = [
    path.join(KIT_ROOT, "runtime", "anno", "resources", "devkit-config.json"),
    path.join(KIT_ROOT, "devkit-config.json"),
  ];
  for (const file of candidates) {
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8"));
      if (raw && typeof raw.externalPluginsDir === "string" && raw.externalPluginsDir.trim()) {
        return path.resolve(
          path.join(KIT_ROOT, "runtime", "anno"),
          raw.externalPluginsDir.trim(),
        );
      }
    } catch {
      // 文件缺失或 JSON 不可读：继续用下一个候选 / 默认布局
    }
  }
  return EXTERNAL_PLUGINS_DIR;
}

function resolveArtifactDir() {
  const override = (process.env.ANNO_WEATHER_PLUGIN_DIR || "").trim();
  if (override) return { dir: path.resolve(override), overridden: true };
  return { dir: path.join(resolveExternalPluginsDir(), PLUGIN_ID), overridden: false };
}

function runNodeScript(scriptFile, args, label) {
  log(label);
  const result = spawnSync(process.execPath, [scriptFile, ...args], {
    cwd: PROJECT_ROOT,
    stdio: "inherit",
  });
  if (result.error) fail(label + " 无法启动：" + result.error.message);
  if (result.status !== 0) fail(label + " 失败（退出码 " + result.status + "）");
}

function listFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(abs));
    else out.push(abs);
  }
  return out;
}

/** 源码里每个业务 .ts 都必须在产物里有一个同名 .js */
function expectedModules() {
  const srcDir = path.join(PROJECT_ROOT, "src");
  return listFiles(srcDir)
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".d.ts"))
    .map((file) => path.relative(srcDir, file).replace(/\.ts$/, ".js"));
}

/**
 * 产物完整性校验。校验失败（抛错）时先清空产物目录再退出：
 * 避免残留半成品被 DevKit 扫描加载（维护者审查意见，HANDOFF.md 2027-01-01）。
 */
function verifyArtifact(artifactDir) {
  try {
    return verifyArtifactInner(artifactDir);
  } catch (error) {
    fs.rmSync(artifactDir, { recursive: true, force: true });
    fail(error && error.message ? error.message : String(error));
  }
}

function verifyArtifactInner(artifactDir) {
  const required = expectedModules();
  const missing = required.filter((rel) => !fs.existsSync(path.join(artifactDir, rel)));
  if (missing.length > 0) throw new Error("产物缺少编译结果：" + missing.join(", "));
  if (!fs.existsSync(path.join(artifactDir, "main.js"))) throw new Error("产物缺少入口 main.js（插件工程入口应为 src/main.ts）");

  // 0) 密钥安全红线：产物目录绝不允许出现本地凭据模块（防止计费 Key 随编译产物外发泄露）
  for (const forbiddenName of ["qweather.config.local.js", "qweather.config.local.ts"]) {
    if (fs.existsSync(path.join(artifactDir, "weather", forbiddenName))) {
      throw new Error("安全红线：产物目录中出现了本地凭据文件 " + forbiddenName + "（可能包含计费 Key，禁止分发）");
    }
  }

  const files = listFiles(artifactDir);
  const tsFiles = files.filter((file) => file.endsWith(".ts"));
  if (tsFiles.length > 0) throw new Error("产物目录出现了 TypeScript 文件（原程序不会执行 .ts）：" + tsFiles.join(", "));

  // 1) CommonJS 依赖闭包：产物内所有 require("./x") 都必须能在产物目录内解析
  const requirePattern = /require\(\s*(["'])(\.[^"']+)\1\s*\)/g;
  for (const file of files.filter((f) => f.endsWith(".js"))) {
    const code = fs.readFileSync(file, "utf8");
    let match;
    while ((match = requirePattern.exec(code)) !== null) {
      const target = path.resolve(path.dirname(file), match[2]);
      const candidates = [target, target + ".js", path.join(target, "index.js")];
      if (!candidates.some((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile())) {
        throw new Error(`产物依赖缺失：${path.relative(artifactDir, file)} 需要 ${match[2]}`);
      }
      if (!isInside(target, artifactDir)) {
        throw new Error(`产物依赖越界：${path.relative(artifactDir, file)} 需要 ${match[2]}`);
      }
    }
  }

  // 2) SDK 只有类型、没有运行时包；产物里不得 require("@anno/plugin-sdk") / "electron"
  for (const file of files.filter((f) => f.endsWith(".js"))) {
    const code = fs.readFileSync(file, "utf8");
    if (/require\(\s*["']@anno\/plugin-sdk["']\s*\)/.test(code)) {
      throw new Error(path.relative(artifactDir, file) + " 在运行期 require 了只有类型的 SDK 包");
    }
    if (/require\(\s*["']electron["']\s*\)/.test(code)) {
      throw new Error(path.relative(artifactDir, file) + " 在运行期 require 了 electron（违反 SDK 边界）");
    }
  }

  // 3) 必要的静态资源已内联（负责人 ui/ 的 HTML/CSS/字体；运行期不读外部文件）
  const generatedPath = path.join(artifactDir, "ui", "generated.js");
  const generated = require(generatedPath);
  const html = String(generated.WEATHER_UI_HTML || "");
  const css = String(generated.WEATHER_UI_CSS || "");
  if (!html.includes('id="anno-weather-ui"') || !html.includes('class="weather-ui"')) {
    throw new Error("ui/generated.js 缺少负责人 HTML（应在构建期由 ui/index.html 生成）");
  }
  if (!css.includes(".anno-weather-ui") || !css.includes("@font-face")) {
    throw new Error("ui/generated.js 缺少负责人 CSS / @font-face（应在构建期由 ui/styles.css 生成）");
  }
  const fontFaces = (css.match(/data:font\/(?:ttf|woff2);base64,/g) || []).length;
  if (fontFaces < 5) {
    throw new Error("ui/generated.js 内联字体不完整（预期 5 个字体 data URL，实际 " + fontFaces + " 个）");
  }

  return { files, htmlLength: html.length, cssLength: css.length, fontFaces };
}

function main() {
  const { dir: artifactDir, overridden } = resolveArtifactDir();
  if (isInside(artifactDir, PROJECT_ROOT)) {
    fail(
      "产物目录不能位于插件源码工程内：" +
        artifactDir +
        "（源码工程是 " +
        PROJECT_ROOT +
        "；约定产物在 <kit>/workspace/plugins/<插件ID>/）",
    );
  }
  if (!overridden && !isInside(artifactDir, KIT_ROOT)) {
    fail("产物目录必须位于 DevKit 套件目录内：" + artifactDir);
  }

  log("插件工程: " + PROJECT_ROOT);
  log("产物目录: " + artifactDir + "（DevKit 加载目录）");

  // 1) 先清空：编译失败时不能留下旧产物被 DevKit 加载
  fs.rmSync(artifactDir, { recursive: true, force: true });

  // 2) 负责人 ui/ → src/ui/generated.ts（机械转写；失败立即停）
  runNodeScript(
    path.join(PROJECT_ROOT, "scripts", "build-ui-assets.js"),
    [],
    "生成 ui 资源模块（ui/ → src/ui/generated.ts）",
  );

  // 3) tsc：使用工程内已有 TypeScript（不引入额外工具链）
  const tsc = path.join(PROJECT_ROOT, "node_modules", "typescript", "bin", "tsc");
  if (!fs.existsSync(tsc)) fail("找不到工程内的 TypeScript：" + tsc + "（先执行 npm install）");
  log("编译 TypeScript（tsc -p tsconfig.json --outDir <产物目录>）");
  const compiled = spawnSync(
    process.execPath,
    [tsc, "-p", "tsconfig.json", "--outDir", artifactDir],
    { cwd: PROJECT_ROOT, stdio: "inherit" },
  );
  if (compiled.error) fail("tsc 无法启动：" + compiled.error.message);
  if (compiled.status !== 0) {
    fs.rmSync(artifactDir, { recursive: true, force: true });
    fail("tsc 编译失败；已清空产物目录，不会使用旧产物验证");
  }

  // 3.5) 安全红线：tsc 会把 src 下所有 .ts 都编译进产物目录，包括本地凭据 qweather.config.local.ts！
  //      维护者明确要求「别把计费 Key 写进插件里」。这里在产物校验前物理删除编译出的凭据文件，
  //      并在 verifyArtifactInner 再做一次硬检查，确保发给任何人的编译产物都不含 Key 文件。
  for (const localCredFile of ["qweather.config.local.js", "qweather.config.example.js"]) {
    const abs = path.join(artifactDir, "weather", localCredFile);
    if (fs.existsSync(abs)) fs.rmSync(abs, { force: true });
  }

  // 4) 产物完整性校验（依赖闭包 / 类型泄漏 / 内联静态资源）
  const info = verifyArtifact(artifactDir);
  const bytes = info.files.reduce((sum, file) => sum + fs.statSync(file).size, 0);
  log(
    "产物校验通过：" +
      info.files.length +
      " 个文件，" +
      bytes +
      " 字节（HTML " +
      info.htmlLength +
      " 字符 / CSS " +
      info.cssLength +
      " 字符 / 内联字体 " +
      info.fontFaces +
      " 个）",
  );
  log("DevKit 将加载：<workspace/plugins>/" + PLUGIN_ID + "/main.js → " + path.join(artifactDir, "main.js"));
  log("完成");
}

main();
