/**
 * 真实太阳位置（NOAA 太阳位置算法，纯函数、无 SDK / DOM 依赖，可单测）。
 * ---------------------------------------------------------------------------
 * 输入：观测本地时间（snapshot.observedAt，形如 "2026-12-31T12:39"）、
 *       地点经纬度与 IANA 时区（snapshot.location）。
 * 输出：太阳高度角 / 方位角，以及映射到校园情景容器（713×480）的百分比坐标。
 *
 * 算法（NOAA Solar Calculator 的分数年公式，误差 < 0.5°）：
 *   γ = 2π/365 × (年内第几天 - 1 + (本地小时 - 12) / 24)
 *   均时差 eqtime = 229.18 × (0.000075 + 0.001868 cosγ − 0.032077 sinγ
 *                            − 0.014615 cos2γ − 0.040849 sin2γ)   （分钟）
 *   赤纬 decl = 0.006918 − 0.399912 cosγ + 0.070257 sinγ − 0.006758 cos2γ
 *                + 0.000907 sin2γ − 0.002697 cos3γ + 0.00148 sin3γ   （弧度）
 *   真太阳时 tst = 本地分钟 + eqtime + 4×经度 − 60×时区偏移
 *   时角 ha = (tst / 4 − 180)°
 *   sin(高度) = sinφ·sinδ + cosφ·cosδ·cos(ha)
 *   cos(方位) = (sinδ − sinφ·sin(高度)) / (cosφ·cos(高度))，时角 > 0 取 360° − 方位
 *   方位角以北为 0°、顺时针增加（东 90°、南 180°、西 270°）。
 *
 * 情景朝向（有据可查）：
 *   海口四中高中部（美兰区美苑路西侧，OSM way 1165403547，约 20.0309N, 110.3667E；
 *   Esri World Imagery z19 卫星影像复核）的田径场 / 足球场在校区东侧临美苑路，
 *   教学楼在校区西侧与西南侧；画稿视角站在球场看教学楼，因此画面「朝西」
 *   （方位角 270°）：画面左侧是南、右侧是北，上午太阳在身后、下午太阳在正前方。
 *   来源与核验截图见 docs/preview-v3/evidence-campus-orientation.png 与 docs/19。
 *
 * 情景映射（画面朝西，水平半视场 55°）：
 *   - 相对画面中心的方位偏差 Δaz = normalize(方位角 − 270°)，向右（偏北）为正；
 *   - x = 50% + (Δaz / 55°) × 50%，只显示 |Δaz| ≤ 55° 且在换线以上的太阳（inView）；
 *     于是冬季约 14:00 后太阳从画面左侧进入、傍晚移到偏右落下；上午与正午在画面外（真实方位）；
 *   - y：把「画稿天际线（楼顶线，容器高 31.25%）」当作地平线，按真实高度角抬升：
 *         y = 天际线 − (高度角 / 90°) × (天际线 − 顶部 1.67%)；
 *   - 情景里太阳层在校园 SVG 之下，低高度角的太阳会被校园建筑自然遮挡。
 *
 * 口径：天文位置由公式计算（真实依据），朝向由校园实际方位核定；只做客观映射。
 */

export interface SunPosition {
  /** 太阳高度角（度）：地平线 0°，天顶 90°，地平线下为负 */
  elevationDeg: number;
  /** 太阳方位角（度）：北 0°、东 90°、南 180°、西 270° */
  azimuthDeg: number;
  /** 时角（度）：正午 0°，上午为负、下午为正 */
  hourAngleDeg: number;
  /** 太阳是否在地平线上（高度角 > 0） */
  up: boolean;
  /** 太阳是否落在画面水平视野内（朝西视角，|Δaz| ≤ 55°） */
  inView: boolean;
  /** 情景容器内的横向位置（0–100，%） */
  xPct: number;
  /** 情景容器内的纵向位置（0–100，%） */
  yPct: number;
}

/** 情景容器高度 480px 里的「天际线 / 顶部」位置（与 src/ui/scene.ts 的 713×480 容器对应） */
export const SUN_SKYLINE_PCT = 31.25;
export const SUN_TOP_PCT = 1.67;
/** 画面朝向：朝西（教学楼在西、球场在东；见文件头「情景朝向」） */
export const SUN_VIEW_AZIMUTH_DEG = 270;
/** 画面水平半视场（度）；画稿是宽视角插画，取 55° 作为映射参数 */
export const SUN_HALF_FOV_DEG = 55;

const DEG = Math.PI / 180;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

interface LocalTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

/** 解析 "YYYY-MM-DDTHH:MM"（本地钟表时间）；解析失败返回 null */
export function parseLocalObservedAt(observedAt: string): LocalTime | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(observedAt || "");
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { year, month, day, hour, minute };
}

/** 年内第几天（1–366） */
export function dayOfYearOf(year: number, month: number, day: number): number {
  const start = Date.UTC(year, 0, 1);
  const current = Date.UTC(year, month - 1, day);
  return Math.round((current - start) / 86400000) + 1;
}

/**
 * 某 IANA 时区在给定本地钟表时刻的 UTC 偏移（小时）。
 * 用 Intl 反推：把本地钟表时间暂当 UTC 求该时区的墙钟时间，差值即偏移。
 * 时区未知 / Intl 不可用时退回 8（插件默认地点 Asia/Shanghai，UTC+8）。
 */
export function utcOffsetHoursOf(timeZone: string, local: LocalTime): number {
  const guessAsUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
  try {
    const dtf = new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone || "Asia/Shanghai",
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const parts: Record<string, string> = {};
    for (const part of dtf.formatToParts(new Date(guessAsUtc))) parts[part.type] = part.value;
    const asUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour) % 24,
      Number(parts.minute),
      Number(parts.second),
    );
    return (asUtc - guessAsUtc) / 3600000;
  } catch {
    return 8;
  }
}

/**
 * 计算给定本地时刻、经纬度、时区下的真实太阳位置 + 情景映射坐标。
 * 输入非法（时间解析失败 / 经纬度非有限数）返回 null。
 */
export function sunPositionAt(
  observedAt: string,
  latitude: number,
  longitude: number,
  timeZone: string,
): SunPosition | null {
  const local = parseLocalObservedAt(observedAt);
  if (!local) return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  const tzOffset = utcOffsetHoursOf(timeZone, local);
  const doy = dayOfYearOf(local.year, local.month, local.day);
  const hours = local.hour + local.minute / 60;
  const gamma = ((2 * Math.PI) / 365) * (doy - 1 + (hours - 12) / 24);

  const eqtime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));
  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const tst = local.hour * 60 + local.minute + eqtime + 4 * longitude - 60 * tzOffset;
  const hourAngleDeg = tst / 4 - 180;
  const ha = hourAngleDeg * DEG;
  const phi = latitude * DEG;

  const sinElevation = clamp(
    Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha),
    -1,
    1,
  );
  const elevationDeg = Math.asin(sinElevation) / DEG;

  const cosElevation = Math.cos(elevationDeg * DEG);
  let azimuthDeg = 180;
  const denom = Math.cos(phi) * cosElevation;
  if (Math.abs(denom) > 1e-9) {
    const cosAz = clamp(
      (Math.sin(decl) - Math.sin(phi) * sinElevation) / denom,
      -1,
      1,
    );
    azimuthDeg = Math.acos(cosAz) / DEG;
    if (hourAngleDeg > 0) azimuthDeg = 360 - azimuthDeg;
  }

  const up = elevationDeg > 0;
  // 相对画面朝向（正西 270°）的方位偏差，向右（偏北）为正，归一到 (-180, 180]
  const azOffset = ((((azimuthDeg - SUN_VIEW_AZIMUTH_DEG) % 360) + 540) % 360) - 180;
  const inView = up && Math.abs(azOffset) <= SUN_HALF_FOV_DEG;
  const xPct = clamp(50 + (azOffset / SUN_HALF_FOV_DEG) * 50, 0, 100);
  const elevationClamped = clamp(elevationDeg, 0, 90);
  const yPct =
    SUN_SKYLINE_PCT - (elevationClamped / 90) * (SUN_SKYLINE_PCT - SUN_TOP_PCT);

  return {
    elevationDeg: Math.round(elevationDeg * 10) / 10,
    azimuthDeg: Math.round(azimuthDeg * 10) / 10,
    hourAngleDeg: Math.round(hourAngleDeg * 10) / 10,
    up,
    inView,
    xPct: Math.round(xPct * 10) / 10,
    yPct: Math.round(yPct * 10) / 10,
  };
}
