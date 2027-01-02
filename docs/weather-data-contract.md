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
| 超时 | 单请求 15s；响应体和解压结果分别限制为 4 MiB |

**预报请求参数**（`buildForecastUrl`）：
`current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,uv_index`；
`hourly=temperature_2m,weather_code,precipitation_probability,precipitation`；
`daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,uv_index_max,sunrise,sunset`；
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
| `alarms` | `AlarmState` | 官方气象预警（和风 Weather Alert v1，独立于天气快照、不进缓存）：`{ status: "idle"|"ok"|"error", items: AlarmItem[], error, attributions?: string[], fetchedAt }`。`status:"ok"` 且 `items:[]` 才是「当前无预警」；`status:"error"` 时 `items` 保留上次成功结果（界面标「非实时」）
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
| 分析层 summaryTop | 当日 `precipProbabilityMax` → `降水概率最高 N%`；缺则 `预计降水 X mm`；再缺 `降水概率 —` |
| 分析层 summaryBottom | `湿度 N% · 云量 N%`（缺失项跳过，全缺给 `湿度 — · 云量 —`） |
| 降水提醒 | 未来 6 小时内首个 `precipProbability ≥ 50%` 的小时 → `HH:00 起降水概率 N%`；否则当日 `precipProbabilityMax ≥ 50%` 或 `precipSum ≥ 1mm` → `降水概率最高 N%` / `预计降水量 X mm` |
| 大风提醒 | 阵风蒲福等级 ≥ 6 级 → `阵风可达 N 级` |
| 温度提醒 | 最高 ≥ 35℃ → `最高气温 N°`；最低 ≤ 0℃ → `最低气温 N°` |
| 空气质量提醒 | AQI > 100 → `空气质量<等级>（AQI N）` |
| 分析层 rainText | 有高概率小时 → `HH:00 后有雨，预计 X mm`；否则 `今天无明显降水（N%）` |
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
- 读取：启动时读一次。校验抓取时间、位置、序列条目及空气质量基本结构。缓存损坏或城市、经纬度、时区与当前地点不一致时忽略。
- 写入：每次实时获取成功后覆盖写。
- 新鲜期：2 小时（超过标记 `stale`）。
- 失败降级：有缓存 → 展示缓存并明确标注「缓存」；无缓存 → 数据暂不可用。

## 6. 缺失策略（不得伪造）

- 上游字段缺失 → `null` + `missing` 登记；界面显示 `—`，不用 0 或默认值顶替；
- 空气质量接口失败不影响预报展示，只在 `missing` 中加「空气质量」，详情显示「暂无数据」；
- 逐小时/每日预报缺失 → 界面显示占位列（`—`），图表不画对应数据点；
- 主卡优先标注缓存状态，否则列出缺失项。没有当前观测小时对应的逐小时点时不展示该序列，避免把其他时间标为「现在」。序列中间缺小时或乱序时，只使用从当前小时开始的连续前缀，剩余时段显示缺测。超出 0–100% 的概率和负降水量按缺失处理。


## 7. 今日页显示

首屏与降水详情均取从当前小时起的六个时段。按可用时段计算最大概率，部分缺测时注明缺测，不高亮单个峰值。六个时段齐全且数值有差异时，高亮全部并列最高时段。累计降水量只在六项雨量均可用时显示，缺失显示「—」。趋势页每日降水柱取每日最高概率。

首屏四项为体感、风力、空气等级与紫外线。湿度、云量、日出日落和紫外线数值可在详情查看。空气页的污染物明细默认折叠。

## 8. 官方气象预警（`alarm.ts`）

> 2027-01-01 起数据源由 NMC 切换为**和风天气 Weather Alert API v1**；NMC「三道关」抓取已废弃。
> 2027-01-02 起支持**双数据源**：有和风 Key → 直连和风 v1；没有 Key → 走**公告栏方（yt437700）的公共预警镜像**（免 Key、免鉴权，按中文城市名）。两源返回结构相同（和风 v1），解析/过滤/排序/展示完全共用一套代码。

### 8.1 数据源选择（`chooseAlarmDataSource`）

优先级：`deps.source`（测试用）> 环境变量 `WEATHER_ALARM_SOURCE=qweather|mirror` > 有和风凭据（`QWEATHER_API_KEY` + `QWEATHER_API_HOST`，或注入的 `alarmCredentials`）→ `qweather` > 都没有 → `mirror`。
结果里带 `source: "qweather" | "mirror"`（`AlarmResult.source` / `AlarmState.source`），失败时保留上一次成功的 source。

### 8.2 数据源②：公告栏方公共预警镜像（免 Key，默认）

- 地址：`GET https://api-chn-1.theflashstar.com/api/wallpaperapi/200914/Weather_warning/{encodeURIComponent(中文城市名)}.json`
- 支持城市（`ALARM_MIRROR_CITIES`，2027-01-02 维护者给的原话）：**海口、防城港、福州、乌鲁木齐米东区**；`resolveMirrorCity(location.city)` 做子串匹配（长的优先，如「海口美兰区」→ 海口；「福州市」→ 福州）。
- 不在列表 → `{ ok:false, kind:"config", reason:"当前地点「…」不在预警镜像支持范围（支持：…）" }`，**不发请求**、不冒充「无预警」；设置页显示「该城市暂无预警源（不影响其他天气数据）」。
- 返回结构 = 和风 Weather Alert v1（`metadata.{tag,zeroResult,attributions}` + `alerts[]`），但**时间字段是 UTC**（`2027-01-02T02:06Z`）：`parseQWeatherAlerts(payload, nowMs, timeZone)` 用 `isoToLocalText(iso, timeZone)` 换算成当地时间（→ `2027/01/02 10:06`，按 `location.timezone`）。
- HTTP 404 → `kind:"config"`，文案「预警镜像暂无「福州」的数据（HTTP 404，该城市可能尚未收录）」（**实测 2027-01-02 福州.json 是 404，与维护者说法不符，历史沟通记录见归档文档 `docs/archive/30-2027-01-02-和公告栏方沟通预警数据接入（白话版+可复制话术）.md`**）。
- 超时：**15 秒**（`ALARM_MIRROR_TIMEOUT_MS`）。实测镜像源站延迟 0.8s ~ 21s 抖动，和风直连的 6 秒不够用。
- 缓存：默认**不带** `?t=` 时间戳（实测响应头 `cf-cache-status: DYNAMIC`、无 `age`，CDN 并未缓存，带不带都回源）；若要强制破缓存，设环境变量 `WEATHER_ALARM_MIRROR_CACHE_BUST=1`。
- 基地址可用 `WEATHER_ALARM_MIRROR_BASE` 覆盖（测试用 `deps.mirrorBase`）；镜像请求**不带任何 Key 头**。
- 镜像只发 `accept: application/json`；`fetchAlarmsFromQWeather` 才是 `X-QW-Api-Key`。
- 单元测试覆盖：城市解析 / URL 拼接（中文 URL 编码）、默认不带 `?t=` 与环境变量强制、UTC→北京时间换算、404 与不支持城市（不发请求）、超时 15 秒、数据源选择规则、服务层无凭据自动走镜像。

### 8.3 数据源①：直连和风 Weather Alert v1（配了 Key 时）

- 地址：`GET {apiHost}/weatheralert/v1/current/{lat.toFixed(2)}/{lon.toFixed(2)}?localTime=true`
  （按当前定位经纬度直查当地生效预警，一次 JSON 请求返回标题、正文、发布机构、颜色级别、发布时间、失效时间与防御指南）。
- 鉴权：仅请求头 `X-QW-Api-Key: <apiKey>`，**不同时传 `key=` 查询参数**（官方：混用认证方式会失败），超时 6 秒。
- 凭据：只读运行环境变量 `QWEATHER_API_HOST` / `QWEATHER_API_KEY`（不在源码或编译产物里放任何 Key；本地开发把值存 gitignore 的 `workspace/anno-weather/qweather.local.json`，用 `npm run with:qweather -- <命令>` 注入环境变量；模板见 `qweather.local.example.json`）。
  未配齐、或填公共旧域名（`devapi.qweather.com` 等已停服/将停服域名）→ 返回 `{ ok:false, kind:"config" }`，不发请求。
- 网络层：`defaultHttpJson` 支持 gzip / deflate 解压（和风网关即使收到 `accept-encoding: identity` 也强制返回 gzip 压缩体，必须解压后才能 JSON.parse；4 MB 上限）。
- 无预警真实返回体：`{ metadata: { tag, zeroResult: true }, alerts: [] }`（`zeroResult: true` 时没有 `attributions` 字段）。
- 解析与过滤：`metadata.zeroResult === true`（兼容顶层 `zeroResult`）且无 `alerts` 视为成功空列表；`alerts: []` 也为无预警；
  过滤 `messageType.code === "cancel"`、被其它项 `supersedes` 的 id、`expireTime <= nowMs`（`nowMs` 默认 `Date.now()`）；
  按红→橙→黄→蓝、同级发布时间新→旧排序。`metadata.attributions` 原样保存进 `AlarmState.attributions`。
- **请求节流与防封保护（`service.ts`）**：
  - 天气和预警分别复用各自的在途请求，并在各自完成时独立发布结果。预警默认最小请求间隔 **10 分钟**（`DEFAULT_ALARM_MIN_INTERVAL_MS`）；
  - Open-Meteo 失败重试、反复打开弹窗不会连带重打和风接口；
  - 和风返回 `401`/`403`（kind=`auth`）或 `429`（kind=`rate-limit`）→ 冷却 **60 分钟** 不再请求（官方警告持续错误请求会冻结账号）；
  - 瞬时网络/5xx 失败（kind=`transient`）→ 指数退避 5 分钟起、上限 60 分钟；配置错误（`config`）不写冷却，补齐凭据后下次刷新即生效。
- 数据契约：`AlarmItem` 的 `title` / `body` 原样保留官方 `headline` / `description`，不改写、不追加行动指令；
  `body` 为空时展示层回退 `title`。
- **界面呈现与来源标注**：
  - 天气主源失败且无快照时仍独立展示已取得的预警。等级无法识别时使用中性「官方预警」标记。结构损坏的有效条目触发解析失败，不能视为无预警。
  - 首屏预警玻璃条仅在 `items.length > 0` 时显示；若上次预警有效但本次刷新失败，继续显示上次结果并在时间后标注「非实时」（不冒充最新）；
  - 提醒卡收起时保留预警计数，展开后显示首条标题及详情；点击有官方正文的提醒卡可展开查看**全部官方预警正文原文**（多条时带序号标题分隔）；无官方正文时不可展开并标「本地提示」；
  - 按用户 2027-01-02 拍板：首屏预警条与提醒卡**不显示「和风天气」字样**，预警来源与 `metadata.attributions` 全部原文统一展示在**设置页底部角落**（`.awu-setting__attribution`）与「气象预警」状态行（`.awu-setting__alarm`）。
