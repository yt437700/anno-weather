"use strict";
/**
 * 天气数据的公共契约（第一版）。
 * ---------------------------------------------------------------------------
 * 约定（与后续 UI / 算法协作者对接时不得随意改动本文件的结构）：
 *   - `WeatherSnapshot` 是**规范化后的原始数据**（上游字段 → 本插件字段），
 *     不包含任何展示文案；缺失项用 `null` 表示，并同时登记到 `missing`；
 *   - 展示文案（"多云"、"东南风 2级" 等）由 `analysis.ts` 计算，不写回 Snapshot；
 *   - `WeatherState` 是数据层对外暴露的唯一状态对象，UI 只看它。
 *
 * 数据来源：Open-Meteo 公开接口（forecast + air-quality），无需 API Key。
 *   说明：当前 SDK 不提供网络能力，插件通过 Node 内置 https 直连接口；
 *   这与宿主既有的内置天气插件/class-rain 保持一致，不触碰宿主权限边界。
 */
Object.defineProperty(exports, "__esModule", { value: true });
