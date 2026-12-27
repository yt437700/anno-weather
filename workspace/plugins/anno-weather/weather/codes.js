"use strict";
/**
 * 天气码 / 风力 / 空气质量的纯算法与文案映射。
 * 这里不依赖 SDK、不访问网络，可单独测试。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.weatherCodeText = weatherCodeText;
exports.weatherIconKind = weatherIconKind;
exports.kmhToBeaufort = kmhToBeaufort;
exports.windDirectionText = windDirectionText;
exports.aqiCategory = aqiCategory;
exports.computeChinaAqi = computeChinaAqi;
/** WMO 天气码 → 中文描述（Open-Meteo 使用 WMO 4677 子集） */
const WEATHER_CODE_TEXT = {
    0: "晴",
    1: "基本晴",
    2: "多云",
    3: "阴",
    45: "雾",
    48: "雾凇",
    51: "小毛毛雨",
    53: "毛毛雨",
    55: "大毛毛雨",
    56: "冻毛毛雨",
    57: "强冻毛毛雨",
    61: "小雨",
    63: "中雨",
    65: "大雨",
    66: "冻雨",
    67: "强冻雨",
    71: "小雪",
    73: "中雪",
    75: "大雪",
    77: "米雪",
    80: "阵雨",
    81: "中等阵雨",
    82: "强阵雨",
    85: "阵雪",
    86: "强阵雪",
    95: "雷阵雨",
    96: "雷阵雨伴小冰雹",
    99: "雷阵雨伴大冰雹",
};
/** 天气码 → 中文描述；未知码返回 "未知"（绝不抛错） */
function weatherCodeText(code) {
    if (code === null || !Number.isFinite(code))
        return "未知";
    return WEATHER_CODE_TEXT[Math.round(code)] ?? "未知";
}
/** 天气码 → 界面图形类别 */
function weatherIconKind(code) {
    if (code === null || !Number.isFinite(code))
        return "unknown";
    const c = Math.round(code);
    if (c === 0)
        return "clear";
    if (c === 1 || c === 2)
        return "partly";
    if (c === 3)
        return "overcast";
    if (c === 45 || c === 48)
        return "fog";
    if (c === 63 || c === 65 || c === 81 || c === 82)
        return "heavy-rain";
    if ((c >= 51 && c <= 67) || c === 80)
        return "rain";
    if ((c >= 71 && c <= 77) || c === 85 || c === 86)
        return "snow";
    if (c >= 95)
        return "thunder";
    return "unknown";
}
/**
 * 风速（km/h）→ 蒲福风力等级（0–12，采用中国《风力等级》GB/T 28591-2012 的 m/s 分级）。
 */
function kmhToBeaufort(kmh) {
    if (kmh === null || !Number.isFinite(kmh) || kmh < 0)
        return null;
    const ms = kmh / 3.6;
    // 各级上界（m/s）：0 级上界 0.2，1 级上界 1.5，……，11 级上界 32.6，再大是 12 级
    const upper = [0.2, 1.5, 3.3, 5.4, 7.9, 10.7, 13.8, 17.1, 20.7, 24.4, 28.4, 32.6];
    for (let level = 0; level < upper.length; level += 1) {
        if (ms <= upper[level])
            return level;
    }
    return 12;
}
/** 风向角度（度）→ 中文方位 + "风"（8 方位）；无效值返回 "风向未知" */
function windDirectionText(deg) {
    if (deg === null || !Number.isFinite(deg))
        return "风向未知";
    const names = ["北", "东北", "东", "东南", "南", "西南", "西", "西北"];
    const normalized = ((deg % 360) + 360) % 360;
    const index = Math.round(normalized / 45) % 8;
    return `${names[index]}风`;
}
// ---------------------------------------------------------------------------
// 空气质量（中国 AQI，HJ 633-2012）
// ---------------------------------------------------------------------------
/** 中国 AQI 分级（与数据来源一致的 6 档） */
function aqiCategory(aqi) {
    if (!Number.isFinite(aqi) || aqi < 0)
        return "未知";
    if (aqi <= 50)
        return "优";
    if (aqi <= 100)
        return "良";
    if (aqi <= 150)
        return "轻度污染";
    if (aqi <= 200)
        return "中度污染";
    if (aqi <= 300)
        return "重度污染";
    return "严重污染";
}
const PM25_BREAKPOINTS = [
    { lo: 0, hi: 35, iaqiLo: 0, iaqiHi: 50 },
    { lo: 35, hi: 75, iaqiLo: 50, iaqiHi: 100 },
    { lo: 75, hi: 115, iaqiLo: 100, iaqiHi: 150 },
    { lo: 115, hi: 150, iaqiLo: 150, iaqiHi: 200 },
    { lo: 150, hi: 250, iaqiLo: 200, iaqiHi: 300 },
    { lo: 250, hi: 350, iaqiLo: 300, iaqiHi: 400 },
    { lo: 350, hi: 500, iaqiLo: 400, iaqiHi: 500 },
];
const PM10_BREAKPOINTS = [
    { lo: 0, hi: 50, iaqiLo: 0, iaqiHi: 50 },
    { lo: 50, hi: 150, iaqiLo: 50, iaqiHi: 100 },
    { lo: 150, hi: 250, iaqiLo: 100, iaqiHi: 150 },
    { lo: 250, hi: 350, iaqiLo: 150, iaqiHi: 200 },
    { lo: 350, hi: 420, iaqiLo: 200, iaqiHi: 300 },
    { lo: 420, hi: 500, iaqiLo: 300, iaqiHi: 400 },
    { lo: 500, hi: 600, iaqiLo: 400, iaqiHi: 500 },
];
function iaqiOf(value, table) {
    const v = Math.max(0, value);
    for (const bp of table) {
        if (v <= bp.hi) {
            const span = bp.hi - bp.lo;
            const ratio = span > 0 ? (v - bp.lo) / span : 0;
            return bp.iaqiLo + ratio * (bp.iaqiHi - bp.iaqiLo);
        }
    }
    // 超过最高分段：按最高分段的斜率外推（与官方表对 >500 的处理一致：不再增加等级）
    const last = table[table.length - 1];
    return last.iaqiHi;
}
/**
 * 由 PM2.5 / PM10 计算中国 AQI（取两项 IAQI 的最大值并四舍五入）。
 * 第一版只纳入这两种颗粒物；O3/NO2/SO2/CO 未接入时以现有两项为准。
 */
function computeChinaAqi(pm25, pm10) {
    const values = [];
    if (pm25 !== null && Number.isFinite(pm25))
        values.push(iaqiOf(pm25, PM25_BREAKPOINTS));
    if (pm10 !== null && Number.isFinite(pm10))
        values.push(iaqiOf(pm10, PM10_BREAKPOINTS));
    if (values.length === 0)
        return null;
    return Math.round(Math.max(...values));
}
