/**
 * 校园情景状态解析（纯函数，无 SDK / DOM 依赖，可单测）。
 * ---------------------------------------------------------------------------
 * 把天气快照映射成「校园情景」的呈现状态：天气档位 + 昼夜。
 * 只做客观事实的映射，不下任何行动结论（不带伞 / 不防晒 / 能不能户外）。
 *
 * 约束（产品四条最终口径）：
 *   - 只按「时间段（昼夜）」变化，不做早读 / 晚修等校园作息定制；
 *   - 基础天气指标照常呈现，情景只是它们的可视化背景。
 *
 * 天气档位由 WMO weather_code 分桶；code 缺失时退回快照里的 icon；
 * 当前小时降水量只用于在「小雨 → 大雨」之间升档，不改变雷雨 / 雪 / 雾。
 */
import { sunPositionAt } from "./sun";
import type { WeatherIconKind, WeatherSnapshot } from "./types";

/** 情景天气档位（与 src/ui/scene.ts 的 data-wx 选择器一一对应） */
export type SceneWeather =
  | "clear"
  | "partly"
  | "overcast"
  | "fog"
  | "drizzle"
  | "rain"
  | "heavy-rain"
  | "thunder"
  | "snow"
  | "unknown";

/** 情景里太阳的位置（由真实太阳高度角 / 时角映射到 713×480 容器，单位 %） */
export interface SceneSun {
  xPct: number;
  yPct: number;
  elevationDeg: number;
  azimuthDeg: number;
}

export interface SceneState {
  weather: SceneWeather;
  /** 是否夜间（由观测时刻的本地小时判断：<6 或 ≥19） */
  night: boolean;
  /** 太阳在情景容器里的位置；夜间 / 太阳在地平线下 / 不在朝南画面视野内 / 时间解析失败时为 null */
  sun: SceneSun | null;
}

/** 由快照观测时间与地点计算情景太阳位置（真实天文位置 → 容器百分比坐标） */
function sceneSunOf(snapshot: WeatherSnapshot): SceneSun | null {
  const loc = snapshot.location;
  if (!loc) return null;
  const pos = sunPositionAt(snapshot.observedAt, loc.latitude, loc.longitude, loc.timezone);
  // 只在地平线以上且落在画面视野内（朝南视角）时显示太阳
  if (!pos || !pos.inView) return null;
  return {
    xPct: pos.xPct,
    yPct: pos.yPct,
    elevationDeg: pos.elevationDeg,
    azimuthDeg: pos.azimuthDeg,
  };
}

/** 升档阈值（mm/h，草案；只作用于 drizzle / rain 两档） */
export const SCENE_RAIN_MM = 2.5;
export const SCENE_HEAVY_RAIN_MM = 8;

/** 夜间判定：观测时刻的本地小时 <6 或 ≥19 */
export function isNightHour(hour: number): boolean {
  return hour < 6 || hour >= 19;
}

/** 从 observedAt（形如 2026-12-27T02:30）取本地小时；解析失败返回 null */
export function hourOfObservedAt(observedAt: string): number | null {
  const m = /T(\d{2}):/.exec(observedAt || "");
  if (!m) return null;
  const hour = Number(m[1]);
  return hour >= 0 && hour <= 23 ? hour : null;
}

/** WMO weather_code → 情景档位（分桶见 docs/14 §10.3） */
export function sceneWeatherFromCode(code: number | null): SceneWeather {
  if (code === null) return "unknown";
  if (code === 0) return "clear";
  if (code === 1 || code === 2) return "partly";
  if (code === 3) return "overcast";
  if (code === 45 || code === 48) return "fog";
  if (code >= 51 && code <= 57) return "drizzle";
  if (code === 61 || code === 63 || code === 66 || code === 67) return "rain";
  if (code === 65 || code === 82) return "heavy-rain";
  if (code === 80 || code === 81) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95 && code <= 99) return "thunder";
  return "unknown";
}

/** code 缺失时的兜底：从快照已有 icon 映射 */
const WEATHER_FROM_ICON: Record<WeatherIconKind, SceneWeather> = {
  clear: "clear",
  partly: "partly",
  cloudy: "partly",
  overcast: "overcast",
  fog: "fog",
  rain: "rain",
  "heavy-rain": "heavy-rain",
  snow: "snow",
  thunder: "thunder",
  unknown: "unknown",
};

/**
 * 快照 → 情景状态。
 * 规则：
 *   1) 天气档位优先看 WMO code，code 为 null 时退回 icon；
 *   2) 当前小时降水量 ≥ 8mm 把 drizzle / rain 升到 heavy-rain；≥ 2.5mm 把 drizzle 升到 rain；
 *      thunder / snow / fog 不参与升档；
 *   3) 昼夜由 observedAt 的本地小时判断，解析失败按白天处理。
 */
export function resolveSceneState(snapshot: WeatherSnapshot | null): SceneState {
  if (!snapshot) return { weather: "unknown", night: false, sun: null };

  let weather: SceneWeather =
    snapshot.code !== null ? sceneWeatherFromCode(snapshot.code) : WEATHER_FROM_ICON[snapshot.icon];

  if (weather === "drizzle" || weather === "rain") {
    const mm = snapshot.hourly.length > 0 ? snapshot.hourly[0].precipMm : null;
    if (mm !== null && mm >= SCENE_HEAVY_RAIN_MM) {
      weather = "heavy-rain";
    } else if (mm !== null && mm >= SCENE_RAIN_MM && weather === "drizzle") {
      weather = "rain";
    }
  }

  const hour = hourOfObservedAt(snapshot.observedAt);
  const night = hour !== null && isNightHour(hour);

  return { weather, night, sun: sceneSunOf(snapshot) };
}
