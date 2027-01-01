#!/usr/bin/env bash
# Anno Plugin DevKit 插件编译脚本（Linux / macOS）
# ----------------------------------------------------------------------------
# 用套件自带的 TypeScript 编译器编译一个插件工程；缺失时回退到插件工程的
# 本地 TypeScript；插件工程若提供 package.json build，也会优先执行项目构建。
#   ./scripts/build-plugin.sh <插件工程目录>
# ----------------------------------------------------------------------------
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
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

PROJECT="$(cd "$PROJECT" && pwd)"

cd "$PROJECT"
echo "[devkit] 编译插件工程: $PROJECT"

if [ -f "package.json" ] && node -e 'const p=require("./package.json"); process.exit(p.scripts && p.scripts.build ? 0 : 1)' 2>/dev/null; then
  echo "[devkit] 检测到 package.json build，执行项目构建"
  npm run build
else
  TSC="$HERE/tools/typescript/bin/tsc"
  if [ ! -f "$TSC" ]; then
    TSC="$PROJECT/node_modules/typescript/bin/tsc"
  fi
  if [ ! -f "$TSC" ]; then
    TSC="$(command -v tsc 2>/dev/null || true)"
  fi
  if [ -z "$TSC" ] || [ ! -f "$TSC" ]; then
    echo "[devkit] 找不到 TypeScript 编译器：请运行 npm install 或补齐 $HERE/tools/typescript/bin/tsc" >&2
    exit 2
  fi
  echo "[devkit] 使用 TypeScript 编译器: $TSC"
  node "$TSC" -p tsconfig.json
fi

OUT_DIR="$(node -e 'const fs=require("fs"); const s=fs.readFileSync("tsconfig.json","utf8").replace(/\/\/.*$/gm,"").replace(/\/\*[\\s\\S]*?\*\//g,""); const m=s.match(/"outDir"\s*:\s*"([^"]+)"/); process.stdout.write(m ? m[1] : "dist")' 2>/dev/null || echo dist)"
if [[ "$OUT_DIR" = /* ]]; then
  MAIN="$OUT_DIR/main.js"
else
  MAIN="$PROJECT/$OUT_DIR/main.js"
fi

if [ -f "$MAIN" ]; then
  echo "[devkit] 产物: $MAIN"
else
  echo "[devkit] 编译完成，但未找到入口产物 main.js；请检查 tsconfig.json 的 outDir" >&2
  exit 1
fi
