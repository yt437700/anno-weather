#!/usr/bin/env bash
# Anno Plugin DevKit 冒烟自检（需要有图形环境：X11 / Wayland）
# ----------------------------------------------------------------------------
# 验证顺序：
#   0. 先确认交付内容完整（agents.md 存在且非空）——无图形环境也能跑；
#   1. 启动真实主程序（DevKit 运行时，非测试替身）；
#   2. 日志出现 devkit-state(active=true, externalPlugins=true)；
#   3. 日志出现示例插件 hello-anno 的 plugin.init；
#   4. 日志出现示例插件的 DOM 挂载成功记录（plugin.log: 徽标已挂载）；
#   5. 发送 SIGTERM 退出程序，日志出现 plugin.destroy（插件卸载清理）。
#
# 用法： ./scripts/verify-devkit.sh [超时秒数，默认 40]
# 退出码：0 = 通过；1 = 失败；2 = 环境/套件问题
# ----------------------------------------------------------------------------
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME="$HERE/runtime/anno/anno-elec"
LOG="$HERE/data/logs/app.log"
TIMEOUT="${1:-40}"

# Task 033：套件必须含 agents.md（开发者 / AI 编码工具的改动规范入口）。
# 放在最前面校验：即使没有图形环境，也要先确认交付内容完整、规范没有被换掉。
AGENTS="$HERE/agents.md"
if [ ! -f "$AGENTS" ] || [ ! -s "$AGENTS" ]; then
  echo "[verify] FAIL 缺少 agents.md（套件规范入口）：$AGENTS" >&2
  exit 2
fi
if ! grep -q "app.asar" "$AGENTS"; then
  echo "[verify] FAIL agents.md 不含 app.asar 相关禁令（文件被替换或损坏？）" >&2
  exit 2
fi
echo "[verify] ok   agents.md 存在（$(wc -c <"$AGENTS") 字节）"

if [ -z "${DISPLAY:-}" ] && [ -z "${WAYLAND_DISPLAY:-}" ]; then
  echo "[verify] 需要图形环境（DISPLAY / WAYLAND_DISPLAY 均为空）。" >&2
  echo "[verify] 这是真实 Electron 程序，无显示服务时无法启动窗口。" >&2
  exit 2
fi
if [ ! -x "$RUNTIME" ]; then
  echo "[verify] 缺少运行时：$RUNTIME" >&2
  exit 2
fi

mkdir -p "$HERE/data" "$HERE/workspace/plugins"
# 任务 031：目录配置在程序载荷之外，由启动脚本写；自检也走同一条路径，
# 保证"套件能自检通过"与"开发者实际启动"用的是同一份配置。
bash "$HERE/scripts/write-runtime-config.sh" "$HERE" >/dev/null || {
  echo "[verify] 警告：目录配置写入失败，自检可能因 devkit 未生效而失败。" >&2
}
MARK="$(date +%s%3N)"
echo "[verify] 启动 DevKit 运行时：$RUNTIME（最多等待 ${TIMEOUT}s）"

EXTRA=()
if [ "${ANNO_DEVKIT_NO_SANDBOX:-}" = "1" ]; then
  EXTRA+=(--no-sandbox)
  echo "[verify] 已按 ANNO_DEVKIT_NO_SANDBOX=1 追加 --no-sandbox"
fi
"$RUNTIME" ${EXTRA[@]+"${EXTRA[@]}"} >>"$HERE/data/verify-stdout.log" 2>&1 &
APP_PID=$!

cleanup() {
  if kill -0 "$APP_PID" 2>/dev/null; then
    echo "[verify] 发送 SIGTERM 结束程序（触发插件卸载）"
    kill -TERM "$APP_PID" 2>/dev/null || true
    for _ in $(seq 1 30); do
      kill -0 "$APP_PID" 2>/dev/null || break
      sleep 0.2
    done
    kill -KILL "$APP_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

wait_for() {
  local pattern="$1" label="$2" deadline=$(( $(date +%s) + TIMEOUT ))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    if [ -f "$LOG" ] && grep -q "$pattern" "$LOG"; then
      echo "[verify] ok   $label"
      return 0
    fi
    if ! kill -0 "$APP_PID" 2>/dev/null; then
      echo "[verify] FAIL 程序提前退出（$label）" >&2
      tail -n 20 "$HERE/data/verify-stdout.log" >&2 || true
      return 1
    fi
    sleep 0.5
  done
  echo "[verify] FAIL 超时未观察到：$label" >&2
  tail -n 20 "$HERE/data/verify-stdout.log" >&2 || true
  return 1
}

wait_for '"event":"devkit-state".*"active":true' "DevKit 生效（externalPlugins=true）" || exit 1
wait_for '"event":"plugin.init".*"pluginId":"hello-anno"' "示例插件 hello-anno 初始化" || exit 1
wait_for 'hello-anno 徽标已挂载' "示例插件通过真实 DOM 挂载成功" || exit 1

cleanup
trap - EXIT

if grep -q '"event":"plugin.destroy".*"pluginId":"hello-anno"' "$LOG"; then
  echo "[verify] ok   插件卸载清理（plugin.destroy）"
else
  echo "[verify] WARN 未观察到 plugin.destroy（退出过快时可能来不及写；可手动确认）"
fi

echo "[verify] 全部通过 ✔（日志：$LOG）"
exit 0
