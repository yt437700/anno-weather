#!/usr/bin/env node
/**
 * 本地开发凭据读取（纯工具脚本，只在开发机上由 Node 调用，绝不进入插件产物、插件运行时绝不读它）。
 * 读取 <插件工程>/qweather.local.json（已 gitignore）中的 apiHost / apiKey，转为环境变量键值对，
 * 供 npm run with-qweather -- <命令> 或测试脚本注入 process.env 使用。
 */
"use strict";
const fs = require("fs");
const path = require("path");

const PROJECT_ROOT = path.resolve(__dirname, "..");

function loadLocalQweatherEnv(filePath) {
  const file = filePath || process.env.QWEATHER_LOCAL_CONFIG || path.join(PROJECT_ROOT, "qweather.local.json");
  if (!fs.existsSync(file)) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    const apiHost = String((raw && raw.apiHost) || "").trim().replace(/\/+$/, "");
    const apiKey = String((raw && raw.apiKey) || "").trim();
    const env = {};
    if (apiHost) env.QWEATHER_API_HOST = apiHost;
    if (apiKey) env.QWEATHER_API_KEY = apiKey;
    return env;
  } catch (error) {
    throw new Error("读取本地和风凭据失败（请检查 " + file + " 是否为合法 JSON）：" + error.message);
  }
}

module.exports = { loadLocalQweatherEnv, LOCAL_QWEATHER_FILE: path.join(PROJECT_ROOT, "qweather.local.json") };
