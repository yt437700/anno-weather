#!/usr/bin/env bash
# 写出运行程序的 DevKit 目录配置（任务 031）
# ----------------------------------------------------------------------------
# 写两处（内容相同）：
#   1. <kit>/runtime/anno/resources/devkit-config.json   ← 运行程序优先读取
#   2. <kit>/devkit-config.json                          ← 位于"安装目录"之外
#
# 为什么要有第 2 处：
#   Windows 自动更新会把整个安装目录（<kit>/runtime/anno）换掉，然后**直接拉起
#   exe**（不经过启动脚本）。此时 resources/ 那份已经被删除，只有安装目录之外的
#   这一份还活着，保证更新后的第一次启动仍然认得出套件（数据目录/插件工作目录）。
#   第 1 处由本脚本每次启动重写，覆盖其余场景（含 Linux）。
#
# 目录写成**相对路径**（相对 process.execPath 所在目录 = runtime/anno/）：
#   ../../data              = <kit>/data
#   ../../workspace/plugins = <kit>/workspace/plugins
# 这样套件可以整目录移动，也不会写入构建机的绝对路径。
#
# 本脚本只写配置，不改动程序、不授予任何能力；写不成功只告警，不阻止启动。
# 用法： ./scripts/write-runtime-config.sh [<kit 根目录>]
# ----------------------------------------------------------------------------
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
KIT_DIR="${1:-$HERE}"
DATA_DIR="$KIT_DIR/data"
PLUGIN_DIR="$KIT_DIR/workspace/plugins"
CONFIG_RESOURCES="$KIT_DIR/runtime/anno/resources/devkit-config.json"
CONFIG_KIT_ROOT="$KIT_DIR/devkit-config.json"

mkdir -p "$DATA_DIR" "$PLUGIN_DIR" 2>/dev/null || true

write_one() {
  local target="$1"
  mkdir -p "$(dirname "$target")" 2>/dev/null || return 1
  cat >"$target" <<JSON 2>/dev/null || return 1
{
  "enabled": true,
  "channel": "dev",
  "dataDir": "../../data",
  "externalPluginsDir": "../../workspace/plugins",
  "generatedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "generator": "anno-plugin-devkit/scripts/write-runtime-config.sh"
}
JSON
  return 0
}

failed=""
write_one "$CONFIG_RESOURCES" || failed="$failed resources"
write_one "$CONFIG_KIT_ROOT" || failed="$failed kit-root"

if [ -n "$failed" ]; then
  echo "[devkit] 警告：目录配置写入失败（$failed）。" >&2
  echo "[devkit] 原因通常是套件目录只读或权限不足；程序仍会启动，但会退回默认数据目录，" >&2
  echo "[devkit] 且不会扫描 <workspace/plugins>。请把套件解压到可写目录后重试。" >&2
  exit 1
fi

echo "[devkit] 目录配置已写出：$CONFIG_RESOURCES（+ $CONFIG_KIT_ROOT）"
