#!/usr/bin/env bash
# Anno Plugin DevKit 启动脚本（Linux / macOS）
# ----------------------------------------------------------------------------
# 自动使用套件自己的数据目录与插件工作目录：
#   <kit>/data                ← 程序数据（配置 / 日志 / 插件存储 / 缓存）
#   <kit>/workspace/plugins   ← 你的插件（<插件ID>/main.js）
#
# 这两条路径由本脚本在每次启动前写入
#   <kit>/runtime/anno/resources/devkit-config.json   （每次启动重写）
#   <kit>/devkit-config.json                          （安装目录之外，更新后仍存活）
# 任务 031：配置不再打进程序载荷，所以程序自动更新后这里会重新写好，
# 插件开发工作流不会因为一次更新就丢掉插件目录与数据目录。
#
# 可选环境变量：
#   ANNO_DEVKIT_NO_SANDBOX=1   以 --no-sandbox 启动（容器/受限环境下需要时使用）
# 其余参数原样透传给主程序。
# ----------------------------------------------------------------------------
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME="$HERE/runtime/anno/anno-elec"
DATA_DIR="$HERE/data"
PLUGIN_DIR="$HERE/workspace/plugins"

if [ ! -x "$RUNTIME" ]; then
  echo "[devkit] 找不到可执行的主程序运行时：$RUNTIME" >&2
  echo "[devkit] 套件可能解压不完整，或当前平台/架构不匹配。" >&2
  exit 2
fi

mkdir -p "$DATA_DIR" "$PLUGIN_DIR"

# 每次启动重写目录配置（幂等；自动更新替换程序载荷后自动恢复）。
# 写失败不阻止启动：只在 stderr 明确告警，避免"静默变成默认数据目录"。
bash "$HERE/scripts/write-runtime-config.sh" "$HERE" >/dev/null || {
  echo "[devkit] 警告：目录配置重写失败，本次可能使用默认数据目录且不扫描 workspace/plugins。" >&2
}

echo "[devkit] runtime : $RUNTIME"
echo "[devkit] data    : $DATA_DIR"
echo "[devkit] plugins : $PLUGIN_DIR"
echo "[devkit] 日志    : $DATA_DIR/logs/app.log"
echo "[devkit] 提示    : 插件放 <workspace/plugins>/<插件ID>/main.js，重启程序后生效"

EXTRA=()
if [ "${ANNO_DEVKIT_NO_SANDBOX:-}" = "1" ]; then
  EXTRA+=(--no-sandbox)
  echo "[devkit] 已按 ANNO_DEVKIT_NO_SANDBOX=1 追加 --no-sandbox"
fi

exec "$RUNTIME" ${EXTRA[@]+"${EXTRA[@]}"} "$@"
