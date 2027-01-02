#!/usr/bin/env node
/**
 * 构建守卫测试：验证「编译失败时不会误加载旧版本」
 * ============================================================================
 * 做法（在系统临时目录里复制一份最小插件工程，不碰真实工作区）：
 *   1. 用当前 scripts/build-plugin.js 正常构建一次 → 产物目录有 main.js；
 *   2. 给 TS 源码注入一个真实类型错误；
 *   3. 再构建一次 → 必须非 0 退出；
 *   4. 断言产物目录里的 main.js 已被清掉（构建脚本先清空产物目录 + tsc noEmitOnError），
 *      即 DevKit 扫描不到 `<插件ID>/main.js`，不会加载上一次的旧产物；
 *   5. 恢复源码再构建 → 必须重新成功。
 *
 * 用法：npm run test:build-guard
 */

"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const PLUGIN_ID = "anno-weather";

let failed = 0;
function check(name, ok, detail) {
  if (ok) process.stdout.write("  ok   " + name + (detail ? "：" + detail : "") + "\n");
  else {
    failed += 1;
    process.stdout.write("  FAIL " + name + (detail ? "：" + detail : "") + "\n");
  }
}

function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "tests" || entry.name === ".devkit") continue;
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) copyTree(src, dst);
    else fs.copyFileSync(src, dst);
  }
}

function runBuild(projectDir, artifactDir) {
  return spawnSync(process.execPath, [path.join(projectDir, "scripts", "build-plugin.js")], {
    cwd: projectDir,
    env: { ...process.env, ANNO_WEATHER_PLUGIN_DIR: artifactDir },
    encoding: "utf8",
  });
}

function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "anno-weather-build-guard-"));
  const projectDir = path.join(tmpRoot, "anno-weather");
  const artifactDir = path.join(tmpRoot, "artifact", PLUGIN_ID);
  try {
    copyTree(PROJECT_ROOT, projectDir);
    // 模拟别人刚从 GitHub clone 的干净工程：删掉本地 gitignore 的和风凭据文件
    const localCred = path.join(projectDir, "src", "weather", "qweather.config.local.ts");
    if (fs.existsSync(localCred)) fs.rmSync(localCred, { force: true });
    check("临时工程不含本地密钥文件（等价于全新 clone）", !fs.existsSync(localCred));
    // 复用工程已有 TypeScript（只读链接，不复制）
    fs.symlinkSync(
      path.join(PROJECT_ROOT, "node_modules"),
      path.join(projectDir, "node_modules"),
      process.platform === "win32" ? "junction" : "dir",
    );
    const mainFile = path.join(artifactDir, "main.js");
    const sourceFile = path.join(projectDir, "src", "weather", "codes.ts");
    const originalSource = fs.readFileSync(sourceFile, "utf8");

    process.stdout.write("[build-guard] 1) 正常构建\n");
    const first = runBuild(projectDir, artifactDir);
    check("正常构建成功", first.status === 0, "exit=" + first.status);
    check("产物目录生成了 main.js", fs.existsSync(mainFile));
    const credJs = path.join(artifactDir, "weather", "qweather.config.local.js");
    check("产物目录不生成 local 凭据 JS（避免误带密钥被分发）", !fs.existsSync(credJs));
    const oldSize = fs.existsSync(mainFile) ? fs.statSync(mainFile).size : 0;

    process.stdout.write("[build-guard] 2) 注入 TS 类型错误后构建\n");
    fs.writeFileSync(
      sourceFile,
      originalSource + '\nexport const __buildGuardProbe: number = "not a number";\n',
      "utf8",
    );
    const broken = runBuild(projectDir, artifactDir);
    check("编译失败时构建脚本非 0 退出", broken.status !== 0, "exit=" + broken.status);
    check(
      "编译失败后产物目录没有 main.js（不会误加载旧版本）",
      !fs.existsSync(mainFile),
      "旧产物大小=" + oldSize + " 字节，失败后 main.js 存在=" + fs.existsSync(mainFile),
    );
    check("编译失败信息包含明确提示", /tsc 编译失败/.test(String(broken.stderr || broken.stdout || "")));

    process.stdout.write("[build-guard] 3) 恢复源码后重新构建\n");
    fs.writeFileSync(sourceFile, originalSource, "utf8");
    const again = runBuild(projectDir, artifactDir);
    check("恢复源码后重新构建成功", again.status === 0, "exit=" + again.status);
    check("main.js 重新生成", fs.existsSync(mainFile));

    // 4) 密钥隔离硬验证：本地填了真实样式的 Key 再构建，产物目录必须 0 泄露
    process.stdout.write("[build-guard] 4) 本地填入测试密钥后构建，验证编译产物绝不携带 Key\n");
    const DUMMY_SECRET = "DUMMY_QWEATHER_SECRET_MUST_NOT_LEAK_987654";
    fs.writeFileSync(
      path.join(projectDir, "qweather.local.json"),
      JSON.stringify({ apiHost: "https://abcxyz.qweatherapi.com", apiKey: DUMMY_SECRET }),
      "utf8",
    );
    const withSecret = spawnSync(process.execPath, [path.join(projectDir, "scripts", "build-plugin.js")], {
      cwd: projectDir,
      env: {
        ...process.env,
        ANNO_WEATHER_PLUGIN_DIR: artifactDir,
        QWEATHER_API_HOST: "https://abcxyz.qweatherapi.com",
        QWEATHER_API_KEY: DUMMY_SECRET,
      },
      encoding: "utf8",
    });
    check("存在本地密钥与 QWEATHER_API_KEY 时构建成功", withSecret.status === 0, "exit=" + withSecret.status);
    const leakFiles = [];
    const walkAll = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) walkAll(p);
        else if (fs.readFileSync(p, "utf8").includes(DUMMY_SECRET)) leakFiles.push(path.relative(artifactDir, p));
      }
    };
    walkAll(artifactDir);
    check("产物目录任何文件都不含密钥字符串", leakFiles.length === 0, leakFiles.length ? "泄露于: " + leakFiles.join(", ") : "0 处泄露");
    fs.rmSync(path.join(projectDir, "qweather.local.json"), { force: true });
  } finally {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {
      // 临时目录清理失败不影响结论
    }
  }

  process.stdout.write(
    "[build-guard] 结果：" + (failed === 0 ? "全部通过" : failed + " 项失败") + "\n",
  );
  process.exit(failed === 0 ? 0 : 1);
}

main();
