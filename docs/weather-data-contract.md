# 天气数据契约（第一版）

> 状态：第一版（Base）已实现并接入。**结构变更属于破坏性变更**：修改 `workspace/anno-weather/src/weather/types.ts`
> 或本文件的字段前，需要同步 UI、分析算法与外部数据接口的负责人。
>
> 说明：工作区没有已落地的第三方天气数据接口或算法实现（正式 UI 由负责人提供）。
> 第一版 Base 由本插件自己完成 Open-Meteo 的接入与规范化，并把契约固定下来；
> 后续若接入独立的数据 API / 算法实现，只需实现同一契约（或提出变更评审）。

## 1. 数据来源

| 项 | 值 |
|---|---|
| 预报接口 | `https://api.open-meteo.com/v1/forecast` |
| 空气质量接口 | `https://air-quality-api.open-meteo.com/v1/air-quality` |
| 鉴权 | 无（公开接口，无需 API Key） |
| 默认位置 | 海口美兰区（`20.0288, 110.3666`, `Asia/Shanghai`） |
| 超时 | 单请求 15s；响应体上限 1 MB |

**预报请求参数**（`buildForecastUrl`）：
`current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m`；
`hourly=temperature_2m,weather_code,precipitation_probability,precipitation`；
`daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max`；
`forecast_days=7`（`FORECAST_DAYS`，供「未来」与「趋势」分页按天展示）；`timezone=<location.timezone>`。

**空气质量请求参数**：
`current=pm2_5,pm10,ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide`；
`timezone=<location.timezone>`。**六项全部参与中国 AQI**（HJ 633-2012）：
PM2.5 / PM10 用 24 小时平均断点表，O₃ / NO₂ / SO₂ / CO 用 1 小时平均断点表
（CO 上游单位 μg/m³，断点表单位 mg/m³，计算时 /1000）。
任何一项缺失为 `null`，不参与该次计算、界面显示「—」。

## 2. `WeatherSnapshot`（规范化后的原始数据）

不包含任何展示文案；缺失项一律 `null` 并登记到 `missing`。

| 字段 | 类型 | 含义 |
|---|---|---|
| `location` | `WeatherLocation` | `{ city, latitude, longitude, timezone }` |
| `fetchedAt` | `string` | 抓取时刻（ISO UTC） |
| `observedAt` | `string` | 上游观测时间（地点本地时间字符串） |
| `temperature` | `number \| null` | 当前气温 ℃ |
| `apparentTemperature` | `number \| null` | 体感温度 ℃ |
| `humidity` | `number \| null` | 相对湿度 % |
| `code` / `text` / `icon` | `number \| null` / `string` / `WeatherIconKind` | WMO 天气码 / 中文描述 / 图形类别 |
| `windKmh` / `windDirectionDeg` / `windGustKmh` | `number \| null` | 风速 km/h / 风向角度 / 阵风 km/h |
| `cloudCover` / `uvIndex` | `number \| null` | 云量 % / 当前紫外线指数（缺失 `null`，界面显示 `—`；不登记到 `missing`） |
| `hourly` | `HourlyPoint[]` | **未来 6 小时（含当前小时）**：`{ time, hour, temperature, code, icon, precipProbability, precipMm }` |
| `daily` | `DailyPoint[]` | 今天起最多 7 天（`FORECAST_DAYS`）：`{ date, code, icon, max, min, precipSum, precipProbabilityMax, sunrise, sunset, uvIndexMax }`（后三项缺失 `null`） |
| `air` | `AirQuality \| null` | `{ aqi, category, pm25, pm10, o3, no2, so2, co }`（AQI 为中国标准 HJ 633-2012：六项 IAQI 取最大；缺项 `null` 不参与计算） |
| `missing` | `string[]` | 缺失/不可用的数据项中文名（如 `当前气温`、`空气质量`）；非空 = 数据不完整 |

`WeatherIconKind`：`clear | partly | cloudy | overcast | fog | rain | heavy-rain | snow | thunder | unknown`。

## 3. `WeatherState`（数据层对外唯一状态）

| 字段 | 类型 | 含义 |
|---|---|---|
| `phase` | `initializing \| loading \| ready \| error` | 见 `docs/architecture.md` §4 |
| `snapshot` | `WeatherSnapshot \| null` | 当前展示的快照（可能来自缓存） |
| `source` | `live \| cache \| none` | 数据是否是本次实时获取的 |
| `error` | `string` | 最近一次失败原因（成功为 `""`） |
| `stale` | `boolean` | 快照是否超过 2 小时新鲜期 |
| `alarms` | `AlarmState` | 官方气象预警（NMC，独立于天气快照、不进缓存）：`{ status: "idle"\|"ok"\|"error", items: AlarmItem[], error, fetchedAt }`。`status:"ok"` 且 `items:[]` 才是「当前无预警」；`status:"error"` 时 `items` 保留上次成功结果 |
| `revision` | `number` | 每次状态变化 +1，UI 用来去重 |

## 4. 派生（`analysis.ts`）与视图（`view.ts`）

`WeatherAnalysis`（纯计算，不依赖 UI）：`summaryTop`（降水概率 / 降水量）/ `summaryBottom`（湿度 / 云量）/
`alerts[]` / `alertText` / `alertKind` / `alertCount` / `rainText` / `tempRangeText` / `windText` / `airText` /
`complete` / `missing`。

> 口径：**只客观呈现事实，不代替使用者下结论**（用户最终口径第 3 条）。原 `comfort` / `outlook`
> （体感舒适度、天气偏冷等主观评价）已删除，`alerts` 文案里的「建议携带雨具 / 注意防风 / 建议减少户外活动」
> 等建议一并删除，只保留数值与时刻。

分析规则（确定性启发式，全部基于真实数值，缺失时给 `—` 或说明）：

| 规则 | 判据 |
|---|---|
| 主卡摘要第一行 | 当日 `precipProbabilityMax` → `降水概率最高 N%`；缺则 `预计降水 X mm`；再缺 `降水概率 —` |
| 主卡摘要第二行 | `湿度 N% · 云量 N%`（缺失项跳过，全缺给 `湿度 — · 云量 —`） |
| 降水提醒 | 未来 6 小时内首个 `precipProbability ≥ 50%` 的小时 → `HH:00 起降水概率 N%`；否则当日 `precipProbabilityMax ≥ 50%` 或 `precipSum ≥ 1mm` → `降水概率最高 N%` / `预计降水量 X mm` |
| 大风提醒 | 阵风蒲福等级 ≥ 6 级 → `阵风可达 N 级` |
| 温度提醒 | 最高 ≥ 35℃ → `最高气温 N°`；最低 ≤ 0℃ → `最低气温 N°` |
| 空气质量提醒 | AQI > 100 → `空气质量<等级>（AQI N）` |
| 降水详情 | 有高概率小时 → `HH:00 后有雨，预计 X mm`；否则 `今天无明显降水（N%）` |
| 风力详情 | `<方位> <等级>级，阵风 <等级>级` |
| 空气质量详情 | `<等级>（AQI <值>）`；无数据 → `暂无数据` |
| 浮窗天气描述 | `snapshot.icon` → 1–2 个汉字：晴 / 多云 / 阴 / 雾 / 雨 / 大雨 / 雪 / 雷雨 / 未知 |
| 浮窗本地提示 | 体感（缺失用气温）<12℃ → `今天较冷`；≥26℃ → `今天较热`；当天 `precipSum ≥ 0.1mm` 或 `precipProbabilityMax ≥ 50%` 或任一逐小时降水概率 ≥50% / 降水量 >0 → `今天有雨`。这些是本地判断，不是官方预警；有提醒时浮窗在同一内容区与天气主体 fade 交替显示，多条提醒依次轮播，无提醒静态显示天气主体 |

`WeatherView`（界面直接可用的文本）：`widgetIcon/widgetTemp/widgetDesc/widgetHints/widgetBadge`、
`heroIcon/heroTempText/heroPill/heroMeta/heroSummaryHtml`、`scene`（`{ weather, night }`）、
`alertCountText/alertText/alertKind`、`hours[6]`、`detailRain/detailTemp/detailWind/detailAir`、
`facts`（`humidityText/uvText/uvSub/sunText/cloudText`）、`sourceText/updatedText`、`revision`。
其中 `widgetTemp` 带 `°C` 单位；`widgetHints` 是本地天气提示数组（与天气主体共用统一内容区交替轮播）；
`widgetBadge` 是状态徽标（如 `缓存`，空串不显示）。

分页数据（`buildWeatherView(state, settings)` 一并给出，界面直接使用，不自己拼文案）：

| 字段 | 含义 |
|---|---|
| `days: DayView[]` | 未来每日：`dateText`（12月28日）/ `tagText`（今天/明天/周X）/ `isToday` / `icon` / `text` / `min/max`（数值与 `minText/maxText`）/ `precipProbability` / `precipText`（`降水 70%` 或 `—`）；缺失为 `null` + `—` |
| `air: AirView` | `available` / `aqi` / `aqiText` / `category`（无数据 `暂无数据`）/ `level`（great/good/light/medium/heavy/severe/unknown）/ `primaryText`（PM2.5 / PM10 / O₃ / NO₂ / SO₂ / CO / 无 / —）/ `pollutants[6]`（PM2.5、PM10、O₃、NO₂、SO₂、CO；缺失 `—`） |
| `settings: SettingsView` | `refreshMinutes` / `refreshOptions[]`（10/30/60 分钟 + `selected`）/ `widgetReminders` / `locationText` / `sourceText` / `updatedText` / `dataStateText`（实时数据 / 缓存数据 / 加载中 / 暂不可用） |
| `settingsKey: string` | 设置版本（`"<分钟>|<0/1>"`）；设置变化不进 `WeatherState.revision`，UI 用这个键判断是否需要刷新设置页控件 |
| `emptyText: string` | 无数据分页的占位说明（`正在获取天气数据…` / `天气数据暂不可用，请稍后重试。`） |

`settings.widgetReminders === false` 时，`widgetHints` 强制为空数组（浮窗只显示天气主体）。

### 4.1 设置（`weather.settings.v1`）

只包含当前插件真正生效、可持久化的两项（不摆无效开关）：

| 字段 | 类型 | 默认 | 生效位置 |
|---|---|---|---|
| `refreshMinutes` | `10 \| 30 \| 60` | `10` | `WeatherService.setAutoRefreshMs(分钟 × 60000)`（立即重排定时器） |
| `widgetReminders` | `boolean` | `true` | `WeatherView.widgetHints`（浮窗是否轮播本地提醒） |

- 读取：`initialize` 时 `anno.storage.get("weather.settings.v1")`，非法值回落默认；
- 写入：设置页按钮点击后立即 `anno.storage.set(...)`（保存失败只记日志，内存设置仍生效）；
- 温度单位 / 城市定位等尚未实现的功能**不**放进设置页。

## 5. 缓存

- 存储：`anno.storage` 键 `weather.snapshot.v1`，值为 `WeatherSnapshot` 的 JSON。
- 设置：`anno.storage` 键 `weather.settings.v1`，值为 `WeatherSettings` 的 JSON（见 §4.1）。
- 读取：启动时读一次；校验失败/缺失直接忽略（不抛错）。
- 写入：每次实时获取成功后覆盖写。
- 新鲜期：2 小时（超过标记 `stale`）。
- 失败降级：有缓存 → 展示缓存并明确标注「缓存」；无缓存 → 数据暂不可用。

## 6. 缺失策略（不得伪造）

- 上游字段缺失 → `null` + `missing` 登记；界面显示 `—`，不用 0 或默认值顶替；
- 空气质量接口失败不影响预报展示，只在 `missing` 中加「空气质量」，详情显示「暂无数据」；
- 逐小时/每日预报缺失 → 界面显示占位列（`—`），图表不画对应数据点；
- 任何「数据不完整」都会在主卡结论第二行显示「数据不完整，仅供参考。」


## 8. 官方气象预警（`alarm.ts`）

来源：中国气象局 NMC `https://www.nmc.cn/rest/findAlarm?pageNo=1&pageSize=30&signaltype=&signallevel=&province=海南`
（列表 JSON）+ `https://m.nmc.cn/publish/alarm/<alertid>.html`（详情页 HTML，正则取正文原句）。

**三道关**（全部通过才显示，移植自 class-rain）：

1. 发布单位是本地台：`美兰` / `海口` / 前缀 `海南省气象`；
2. 现象与在校学生有关：名称含「海上 / 海区 / 渔场 / 航线 / 港口 / 琼州海峡 / 海浪 / 风暴潮」的一律丢（**台风例外**）；
3. 影响范围覆盖本校：正文点名 `美兰` 或 `海口` → 留；点名其他区（秀英/龙华/琼山）或其他市县 → 丢；
   交通/海上类表述且无「陆地」 → 丢；提到 `海南 / 全省 / 我省` → 留；正文缺省时按发布单位判。

**约定**：

- 只**原样转述**：`title`（含发布台站与预警名）、`body` 不改写、不追加任何行动指令；
- 拿不到正文的预警保留，但 `scope: "unverified"`（不假装已核实范围）；
- 列表接口失败 / 结构异常 → `{ ok: false, reason }`，**绝不返回空数组冒充「无预警」**；
- 级别：`红色 / 橙色 / 黄色 / 蓝色`，取不到为空串；排序先按时间新→旧、再按级别高→低；
- 已解除（标题含「解除 / 撤销」）的过滤掉；最多取 8 条正文，正文总等待上限 6 秒。

**界面（提醒卡）**：

| 情况 | 计数徽标 | 文案 |
|---|---|---|
| 有官方预警 | `N 条预警` | 第一条官方 `title` 原文 |
| 成功但无预警 | `无官方预警` | 本地客观要点（如 `04:00 起降水概率 55%`） |
| 取数失败且无历史结果 | `官方预警未获取` | 本地客观要点 |
| 还没取过（初始） | `N 项`（本地要点数） | 本地客观要点 |
