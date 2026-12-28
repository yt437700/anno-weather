/**
 * 插件设置（只包含当前真正生效、且能持久化的配置项）。
 * ---------------------------------------------------------------------------
 * 存储：`anno.storage` 键 `weather.settings.v1`（按插件 ID 隔离由 anno.storage 保证）。
 *   - 读取：插件 initialize 时读一次；校验/缺省回落到 DEFAULT_SETTINGS；
 *   - 写入：用户在设置页修改后立即保存；
 *   - 应用：main.ts 把设置传给 WeatherService（刷新间隔）与 WeatherView（浮窗提醒开关）。
 *
 * 只有两个设置项，因为当前插件实际只支持这两项：
 *   1) refreshMinutes —— 天气自动更新间隔（WeatherService 定时器）；
 *   2) widgetReminders —— 浮窗是否轮播本地天气提醒（WeatherView.widgetHints）。
 * 温度单位 / 城市定位等尚未实现的功能不放进设置页（不摆无效开关）。
 */

import type { AnnoStorageAPI } from "@anno/plugin-sdk";

/** 持久化键（值形如 { refreshMinutes: 10, widgetReminders: true }） */
export const SETTINGS_STORAGE_KEY = "weather.settings.v1";

/** 可选的更新间隔（分钟）：与 DEFAULT_AUTO_REFRESH_MS 保持一致 */
export const REFRESH_MINUTE_OPTIONS: readonly number[] = [10, 30, 60];

export interface WeatherSettings {
  /** 天气自动更新间隔（分钟），取值必须是 REFRESH_MINUTE_OPTIONS 之一 */
  refreshMinutes: number;
  /** 浮窗是否轮播本地天气提醒（今天较冷 / 今天较热 / 今天有雨） */
  widgetReminders: boolean;
}

export const DEFAULT_SETTINGS: WeatherSettings = {
  refreshMinutes: 10,
  widgetReminders: true,
};

/** 把任意输入（storage 里的旧值 / 外部传入）规范化成合法设置；非法值回落默认 */
export function normalizeSettings(raw: unknown): WeatherSettings {
  const record =
    raw !== null && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawMinutes = record.refreshMinutes;
  const refreshMinutes =
    typeof rawMinutes === "number" && REFRESH_MINUTE_OPTIONS.includes(Math.round(rawMinutes))
      ? Math.round(rawMinutes)
      : DEFAULT_SETTINGS.refreshMinutes;
  const widgetReminders =
    typeof record.widgetReminders === "boolean"
      ? record.widgetReminders
      : DEFAULT_SETTINGS.widgetReminders;
  return { refreshMinutes, widgetReminders };
}

/** 视图层用来判断「设置是否变化」（Modal 只在变化时重刷设置页控件状态） */
export function settingsKeyOf(settings: WeatherSettings): string {
  return `${settings.refreshMinutes}|${settings.widgetReminders ? "1" : "0"}`;
}

/** 设置 → 自动刷新毫秒数（与 WeatherService.autoRefreshMs 对齐） */
export function refreshIntervalMs(settings: WeatherSettings): number {
  return settings.refreshMinutes * 60 * 1000;
}

/** 读取已保存设置；缺失/损坏一律回落默认（绝不抛错） */
export async function loadSettings(
  storage: Pick<AnnoStorageAPI, "get">,
): Promise<WeatherSettings> {
  try {
    const raw = await storage.get<unknown>(SETTINGS_STORAGE_KEY);
    return normalizeSettings(raw);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** 保存设置；失败向上抛出，由调用方记录日志（内存中的设置仍然生效） */
export async function saveSettings(
  storage: Pick<AnnoStorageAPI, "set">,
  settings: WeatherSettings,
): Promise<void> {
  await storage.set(SETTINGS_STORAGE_KEY, normalizeSettings(settings));
}
