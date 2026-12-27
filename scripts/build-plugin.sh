#!/usr/bin/env bash
# Anno Plugin DevKit 插件编译脚本（Linux / macOS）
# ----------------------------------------------------------------------------
# 用套件自带的 TypeScript 编译器编译一个插件工程（无需 npm install）：
#   ./scripts/build-plugin.sh <插件工程目录>
#
# 约定：<插件工程目录> 里有 tsconfig.json（module: commonjs）与 sdk/index.d.ts，
# 产物默认在 <插件工程目录>/dist/main.js。SDK 模板与示例已满足该约定：
#   cp -r sdk/templates/basic ../my-plugin && ./scripts/build-plugin.sh ../my-plugin
# ----------------------------------------------------------------------------
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TSC="$HERE/tools/typescript/bin/tsc"
PROJECT="${1:-}"

if [ -z "$PROJECT" ]; then
  echo "用法: ./scripts/build-plugin.sh <插件工程目录>" >&2
  echo "示例: cp -r sdk/templates/basic workspace/my-plugin-src && ./scripts/build-plugin.sh workspace/my-plugin-src" >&2
  exit 2
fi
if [ ! -d "$PROJECT" ]; then
  echo "[devkit] 插件工程目录不存在: $PROJECT" >&2
  exit 2
fi
if [ ! -f "$PROJECT/tsconfig.json" ]; then
  echo "[devkit] $PROJECT 缺少 tsconfig.json（可参考 sdk/templates/basic/tsconfig.json）" >&2
  exit 2
fi
if [ ! -f "$TSC" ]; then
  echo "[devkit] 套件缺少自带 TypeScript: $TSC" >&2
  exit 2
fi

cd "$PROJECT"
echo "[devkit] 编译插件工程: $PROJECT"
node "$TSC" -p tsconfig.json

if [ -f "dist/main.js" ]; then
  echo "[devkit] 产物: $PROJECT/dist/main.js"
  echo "[devkit] 下一步: mkdir -p <kit>/workspace/plugins/<插件ID> && cp dist/main.js <kit>/workspace/plugins/<插件ID>/main.js"
else
  echo "[devkit] 编译完成，但未找到 dist/main.js；请检查 tsconfig.json 的 outDir" >&2
  exit 1
fi
