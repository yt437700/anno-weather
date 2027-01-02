#!/usr/bin/env node
/**
 * 带本地和风环境变量启动子进程（如：node scripts/with-qweather.js node my-host.js）。
 * 这样本地调试能拿到真实和风预警，而编译产物 main.js / weather/*.js 里一个字节的 Key 都没有。
 */
"use strict";
const { spawnSync } = require("child_process");
const { loadLocalQweatherEnv } = require("./load-local-credentials");

const args = process.argv.slice(2);
if (args.length === 0) {
  process.stderr.write("用法：node scripts/with-qweather.js <命令> [参数...]\n");
  process.exit(2);
}
const credEnv = loadLocalQweatherEnv();
const keysLoaded = Object.keys(credEnv);
if (keysLoaded.length === 0) {
  process.stderr.write("[with-qweather] 提示：未找到本地 qweather.local.json 或凭据为空，子进程将以未配置预警模式运行。\n");
} else {
  process.stdout.write("[with-qweather] 已从本地配置文件注入环境变量（" + keysLoaded.join(", ") + "），不打印具体值。\n");
}
const result = spawnSync(args[0], args.slice(1), {
  stdio: "inherit",
  env: { ...process.env, ...credEnv },
  shell: false,
});
if (result.error) { process.stderr.write(String(result.error.message) + "\n"); process.exit(1); }
process.exit(result.status === null ? 1 : result.status);
