# anno-weather「校园情景式天气 App」工程落地报告

> 角色：工程落地分析（只读）。本报告不改任何源码、不建分支、不推送。
> 仓库：`/data/usershare/tjl/anno-weather`（main = origin/main = `63def6d`，工作树干净，已实测）。
> 目标：3:4 竖版四中校园 SVG 天气情景 + 主要天气卡片 + 下滑详情，在独立分支落地。
> 授权前提（用户已确认）：功能负责人授权「weather 的所有 ui 可以根据文档进行我们的功能开发」；yt437700 允许建独立分支、不向 main 推送。

---

## 0. 结论速览

1. **改造「今日」页，不新增分页**。校园情景替换/包裹今日页 hero 区，今日页变为可纵向滚动的长页（情景首屏 + 主天气卡 + 下滑看提醒/6小时/详情）；未来/趋势/空气/设置四页保持现状。五个 tab 不动。
2. **校园 SVG 走插件侧扩展**（`src/ui/scene.ts`，`.awc-*` 前缀），沿用 `pages.ts` 的「不改 ui/ 源文件、构建期/注入期字符串手术 + 作用域 CSS」既有模式；注入走已验证的 `createElement("style"/"div") + setTextContent/setInnerHTML + appendChild` 路径（`container.html()` 会整棵删 `<svg>`，禁用）。
3. **滚动靠宿主**：Modal 内容区本身就是 `overflow:auto`（宿主外壳），把今日页做高即可原生下滑；SDK **没有** scroll 事件/scrollIntoView/getBoundingClientRect，做不了 JS 滚动视差/scroll-spy，动效只能 CSS 时间驱动。
4. **数据契约只做加法**（可空新字段：is_day/云量/UV/日出日落/24h 逐时/官方预警），按契约文档走变更评审；缓存旧快照缺字段一律归一为 null，不伪造。
5. **class-rain 选择性移植**：alarm.ts（NMC 三道关）、core.ts（降水时段/峰值/雷雨分级）、wording.ts（说人话文案）改造后并入；weekly.ts 只取 7 天展望/趋势思路，**其 US AQI 丢弃**（与本仓库中国 AQI 契约冲突）；uikit 整体不并入（暗色苹果风与负责人浅色交付是两套设计语言），只借鉴卡片拆分与竖版比例。
6. **本机 verify:devkit 跑不了**：默认 SDK 仓库路径 `/data/projects/annoapp-electron/anno-elec` 在本机不存在（实测）；本机 devkit 1.5.10034 的 SDK 声明里 `createModal` 出现 0 次（实测）。需要 yt437700 提供含 createModal 的新运行时（SDK 源码构建的 dev 运行时，或未打包新套件）。在此之前用 typecheck/build/test/build-guard + 静态预览推进。
7. **校园 SVG 源文件目前不存在**（仓库与 class-rain 工作区均未搜到任何 .svg 场景资产，实测），是首轮外部依赖；先用现有符号语言做占位情景，拿到正式源文件后替换。

---

## 1. 现状架构摘要

### 1.1 仓库与目录（实测）

- 仓库根 = DevKit 套件根：`workspace/plugins/`（编译产物加载目录，gitignore）、`data/`（DevKit 数据目录）、`scripts/`、`README (1).md`、`agents.md` 是 DevKit 开发包只读参考。
- **唯一源码工程**：`workspace/anno-weather/`（`src/main.ts` + `src/weather/*.ts` + `src/ui/*.ts` + `ui/` 负责人交付 + `sdk/index.d.ts` 类型镜像 + `scripts/*.js` 工具 + `tests/*.js`）。
- `ui/`：`index.html`（347 行，含 `<svg class="svg-defs">` 符号表 + `<main class="weather-ui">`）、`styles.css`（914 行，749 宽画布）、`assets/`（4×Noto ttf + bootstrap-icons woff2 + 许可）。AGENTS.md 第 11 行定义为「只读事实来源」。
- git：main 干净且与 origin/main 一致；remote `git@github.com:yt437700/anno-weather.git`（SSH，`ls-remote` 只读实测可达）；本机 git 身份 `shutiaoqiepian <tjl15008098715@outlook.com>`，而最近提交作者是 `yt437700 <mstafyj@outlook.com>` —— **提交前必须确认真实署名**（见 §4.5）。
- 文件系统属主是 `iflytek`（当前用户，可写）；「属主 yt437700」指 GitHub 仓库归属。分支推送权限未验证（本次不推送）。
- `node_modules/` 缺失（需 `npm install`，只装 typescript）；npm registry（npmmirror）`npm ping` PONG 实测可达。`workspace/plugins/` 目前只有 README，无产物；`.devkit/` 不存在。

### 1.2 构建链路（ui/ 如何变成 generated.ts）

```
ui/index.html + ui/styles.css + ui/assets/*
  │  scripts/build-ui-assets.js（机械转写，不改视觉）
  │   ① 抽取 <svg class="svg-defs"> 与 <main class="weather-ui">，包 <div class="anno-weather-ui" id="anno-weather-ui">
  │   ② CSS 每个选择器加 .anno-weather-ui 前缀（:root/html/body→作用域根，*→作用域 *）
  │   ③ @font-face url(assets/…)→base64 data URL；字体族改名 AnnoWeather Noto Sans SC / AnnoWeather Bootstrap Icons
  │   ④ 追加补充规则：.bi::before 字体 !important、#anno-weather-ui-host 的 @media zoom（812/760/700/640px → 0.94/0.88/0.82/0.76）
  ▼
src/ui/generated.ts（WEATHER_UI_HTML / WEATHER_UI_CSS 两个字符串常量；gitignore，构建期生成，不手改）
  │  scripts/build-plugin.js：先 rm -rf 产物目录 → build-ui-assets → tsc（工程内 typescript 5.9.3，
  │  strict / ES2020 / commonjs / noEmitOnError / outDir=../../workspace/plugins/anno-weather）
  ▼
workspace/plugins/anno-weather/（main.js + weather/*.js + ui/*.js，11 个 CommonJS 模块）
  │  产物校验：每个 src .ts 有对应 .js；相对 require 闭包在产物内；无 .ts；
  │  无 require("@anno/plugin-sdk")/require("electron")；HTML 标记 + 5 个字体 data URL 完整
  ▼
DevKit/原程序扫描 <externalPluginsDir>/<插件ID>/main.js → require() 加载（无 manifest，不执行 .ts）
```

- 任一步失败立即退出且产物目录为空 → 不会误加载旧版本（`test:build-guard` 专门验证）。
- **CSS 扫描器只认扁平 CSS**：注释/普通规则/@font-face/@media/@supports 递归处理；其它 @ 规则（如 @keyframes）**原样透传、不加作用域** → 新增关键帧动画名必须全局唯一（建议 `awc-` 前缀）；遇到无法识别的嵌套形态直接抛错。这与 Chromium 108 不支持 CSS 嵌套的约束正好互相兜底。
- 校园 SVG 若作为 `ui/assets/` 新文件交付，需要扩展 build-ui-assets.js 做内联（运行期读不到外部文件）；若放 `src/ui/scene.ts` 字符串常量（icons.ts 模式），**构建脚本零改动**。推荐后者起步（见 §2.3）。

### 1.3 数据契约与数据流

```
Open-Meteo /v1/forecast + /v1/air-quality（node:https，15s 超时，1MB 上限）
  → client.ts 解析 → WeatherSnapshot（缺失→null+missing 登记）
  → service.ts 状态机（anno.storage["weather.snapshot.v1"] 缓存；stale 2h；失败退避 30/60/120/300s；
     自动刷新 10/30/60min 来自 weather.settings.v1）
  → WeatherState{phase,snapshot,source,error,stale,revision}
  → view.ts buildWeatherView(state,settings) → WeatherView（全部展示文本；revision 去重；settingsKey 单独去重）
  → widget.ts（浮窗）/ modal.ts（详情）
```

- 当前 forecast 请求参数（client.ts:92-95）：current 7 项（气温/湿度/体感/天气码/风速/风向/阵风）；hourly 4 项（温度/天气码/降水概率/降水量，**只保留未来 6 小时**）；daily 5 项（天气码/最高/最低/降水累计/最大降水概率，7 天）。空气 current 6 项污染物。
- **缺**：is_day/日出日落、云量、UV、降水时段（>6h 逐时）、官方预警、多模型。
- AQI：`codes.ts computeChinaAqi` 按 **HJ 633-2012** 用 PM2.5/PM10 当前浓度套 24h 分段表取最大 IAQI（近似口径，契约已注明「本版由 PM2.5/PM10 计算」）；空气页脚注同步写明。
- analysis.ts 提醒全部是**本地启发式**（降水≥50%/≥1mm、阵风≥6级、≥35℃/≤0℃、AQI>100），契约与代码注释均明确「不是官方预警」。
- 依赖方向单向：main → ui → view → weather；weather 不碰 DOM；ui 只读 WeatherState/WeatherView。新增分析/字段必须沿这条链走（architecture.md §8 扩展点）。

### 1.4 Modal：尺寸、分页切换、滚动（精读 modal.ts / pages.ts / sdk/index.d.ts）

- **创建**：`anno.createModal({title:"天气 · 今日", width:781, height:940, onClose})`；每插件最多一个未销毁 Modal（重复创建同步抛 `modal-already-exists`）；`setSize/setTitle/show/hide/destroy` 可用。
- **尺寸账**：内容画布 749×854（负责人 CSS 实际排版高度）+ 宿主内容区 16px×2 padding + 标题栏 53px ≈ 940。宿主用 `max-width/max-height: calc(100vw/vh - 32px)` 夹紧；小窗口靠 build-ui-assets 追加的 **宽度断点 zoom** 缩放画布。
- **滚动**：宿主外壳内容区 `content[data-anno-modal-content]` 是 **`overflow:auto`**（docs/sdk-api-evidence.md:48，引 SDK 源码 dom/agent.ts:336/378/442）。当前画布刚好装下 → 无滚动（e2e 有「画布无滚动」断言）。**内容做高即出现原生纵向滚动，这就是「下滑详情」的现成机制**。
- **SDK 滚动能力边界（实测 sdk/index.d.ts）**：事件白名单只有 `click/mouseenter/mouseleave/mousedown/mouseup`（**无 scroll/touch/wheel**）；AnnoElement 有 `setStyle/setAttribute/addClass/setInnerHTML/addEventListener` 等，**没有** getBoundingClientRect/scrollIntoView/scrollTop。→ 插件无法编程控制滚动位置、无法监听滚动做视差/scroll-spy；只能靠原生滚动 + CSS（sticky 受 `.weather-ui overflow:hidden` 限制，见 §2.5）。
- **注入路径**（modal.ts buildContent，校园 SVG 必须同路径）：
  `container.clear()` → `createElement("style")+setTextContent(WEATHER_UI_CSS+PAGES_CSS)+appendChild` → `createElement("div") id=anno-weather-ui-host + setInnerHTML(expandOwnerHtml(WEATHER_UI_HTML)+EXTRA_SYMBOLS_SVG)+appendChild`。
  原因：`container.html()` 白名单清洗会整棵移除 `<svg>/<style>/<link>`（sdk/index.d.ts:460-463）。
- **分页切换**（selectPage）：5 个 `.tab` 绑 click（返回退订函数存 refs.listeners）；今日页 = `.hero/.alert/.hourly/.details` 四个 section，其余四页 = `expandOwnerHtml()` 插在 `.footer-cap` 之前的 `<section class="awu-page" data-page=…>`。切换只加/减 `.awu-hidden` 与 `.awu-page--visible`（**只切 display，不重建 DOM**），两组总高相同（18px 上边距 + 696px = 714px）→ 布局不跳；同步宿主标题 `天气 · X`；「空气质量」tab 文字运行时改「空气」（已有「只改文字不改 ui/ 源文件」先例）。
- **数据绑定**：`collectRefs` 用 `container.querySelector/All` 缓存句柄（元素级 querySelector 是 SDK v1 缺陷，恒 null）；`applyData` 只写文字/属性/折线 d/cx/cy；未来/趋势/空气页按 revision 整体重绘 innerHTML（无交互元素）；设置页静态控件切 active + click 上报 main。
- **生命周期**：refs.sessionId ≠ 当前 `readyState.sessionId` → 重建内容；`handlePageReload()` 清 refs/openFlag；destroy 先退订再销毁外壳；update 按 revision+settingsKey 去重。

### 1.5 浮窗与入口（widget.ts / main.ts）

- 浮窗挂公告页 `webview.dom`（style+div appendChild），fixed 右上（top:12/right:14，高 64，宽≤240），`body:has(#cr-bar)` 时避让到 top:110（:has 在 Chromium 108 可用）。统一内容区 4.5s fade 轮播「天气主体 ↔ 本地提醒」。
- 唯一入口：浮窗 click → `openDetail()` → 复用/创建 Modal → `buildWeatherView` → `modal.open(view)`；打开时数据非 live 或 stale 顺带 refresh。
- 挂载门禁 `readyState.mountAllowed`（两层就绪）；先订阅 page-ready/shell-ready/reloaded 再 tryMount；重复 initialize 先 teardown；reloaded 丢引用停定时器。**新增情景层必须沿用同一套句柄/订阅记账，不新增裸定时器。**

### 1.6 运行环境与验证链（实测）

| 项 | 事实 |
|---|---|
| 宿主 | Electron 22.3.27 / Chromium 108：不支持 color-mix/oklch/text-wrap:balance/CSS 嵌套；支持 backdrop-filter、:has(105+)、容器查询(105+)、zoom、clamp/min/max |
| 负责人 styles.css | color-mix/oklch/text-wrap 出现 0 次（实测），当前交付本身 108 安全 |
| 本机 devkit | `/media/iflytek/用户盘/anno-plugin-devkit`：VERSION.json = 1.5.10034 / SDK 1.1.0 / Electron 22.3.27；`sdk/index.d.ts` 中 createModal 出现 **0** 次 → 该运行时无法验证本插件 |
| devkit tools | `tools/typescript` = 5.9.3（可作离线编译兜底；但 build-plugin.js 硬编码工程内 node_modules/typescript） |
| SDK 源码仓库 | `/data/projects/annoapp-electron/anno-elec` **本机不存在**（`/data/projects` 整个目录都没有）→ `verify:devkit` 默认路径失效 |
| verify:devkit 机制 | devkit-e2e.js：复制 SDK 构建的 `dist/main.js` 到 `.devkit/` 沙箱 → **在沙箱副本里清空 `BUILTIN_PLUGIN_SOURCES`（SDK dist 内置了 anno-weather，否则 duplicate-id 拒载外部产物）** → 写等价 devkit-config，经 `ANNO_ELEC_E2E_DEVKIT_CONFIG`（仅未打包进程接受）传入 → 自带纯 JS X server + 真实 Electron + CDP 断言/截图；依赖外网 Open-Meteo |
| 单元测试 | tests/weather-core.test.js + weather-plugin.test.js（pretest 自动构建；fake-anno 假宿主；文档口径 18+8） |
| class-rain 资产 | `/media/iflytek/用户盘/anno-plugin-devkit/workspace/压缩文件/lib/`：alarm/core/wording/weekly/utf8/net/config/types/svgs/ui + uikit（cards 7 / detail 5 / style 16）齐全（实测） |
| 校园 SVG | 仓库与 class-rain 工作区 `find *.svg` 均无结果（实测）→ 源文件是外部依赖 |

---

## 2. 校园情景落地架构

### 2.1 总体决策：改造今日页，不新增分页

| 选项 | 评估 | 结论 |
|---|---|---|
| A. 新增第 6 个「校园」tab | 不动今日页，但情景不是首屏，违背「情景首屏」需求；tab 栏 5×141px 均分要重排 | 否 |
| B. 只把 hero 162px 高里塞场景 | 3:4 竖版场景在 162px 高下只有 ~121px 宽，情景表现力归零 | 否 |
| **C. 今日页改为可滚动长页：3:4 校园情景首屏（主天气卡叠加/紧随）+ 下滑依次「今天需要注意 / 未来6小时 / 更多详情」** | 复用宿主内容区 overflow:auto 原生滚动；五个 tab 与其余四页零改动；负责人 hero 的 DOM/类名/数据绑定全部保留 | **推荐** |

- 其余四页（未来/趋势/空气/设置）保持 696px 定高、无滚动；只有今日页变高。切页时内容高度变化由宿主滚动区自然夹紧（浏览器在内容变矮时自动 clamp scrollTop），无需插件干预。
- e2e 现有「每页内容高度同为 696 / 画布无滚动」断言对今日页**必然失效**，属于计划内变更：同步改 devkit-e2e.js 断言（今日页 scrollHeight>clientHeight、其余四页仍 696）+ docs/verification.md + 截图。

### 2.2 首屏布局与 3:4 尺寸账

- 内容区可用宽 = 749 − 2×18（section 左右 margin）= **713px**；当前 Modal 内容可视高 ≈ 940 − 53（标题栏）− 32（padding）= **855px**。
- 3:4（宽:高）场景两个候选：
  - **方案 A（推荐起步）**：场景渲染宽 640px → 高 853px，居中（两侧 ~36px 留白），**首屏恰好完整可见**；主天气卡叠加在场景下部（或紧随其下），下滑进入提醒/6小时/详情。MODAL_WIDTH/HEIGHT 可不动。
  - 方案 B：场景全宽 713px → 高 ~950px，把 MODAL_HEIGHT 提到 ~1040（宿主按视口夹紧，1080p 下内容区 ~963px 基本装下；矮屏靠 zoom/滚动）。视觉更满，但小屏首屏不完整。
- 「3:4」按场景 SVG 画布比例理解（viewBox 如 `0 0 900 1200`）；若负责人指的是整个详情面板 3:4，则 MODAL_WIDTH/HEIGHT 另行定值——**精确像素与叠加/平铺关系属设计决策，需功能负责人拍板**，工程上两方案都只是常量与 CSS 差异。
- 主天气卡复用负责人 `.hero` 全部 DOM（`.hero__temp/.hero__pill/.hero__meta/.hero__summary/.hero__art use`）：在 buildContent 的字符串手术里把 `.hero` section 包进新的 `.awc-scene` 容器（场景 SVG 作背景层），插件 CSS 覆盖 `.hero` 的定位/尺寸（PAGES_CSS 覆盖 `.tab` 宽度已有先例）。**collectRefs/applyData 与 e2e 的 hero 选择器全部继续工作**，数据绑定零重写。

### 2.3 校园 SVG 放哪 + 注入路径

- **新增 `src/ui/scene.ts`**（icons.ts 模式）：导出 `CAMPUS_SCENE_HTML`（分层 SVG：天空/太阳月亮/云/雨线/雪/闪电/雾带/教学楼/操场/校门/前景，各组带 `awc-` 类名）、`CAMPUS_SCENE_CSS`（`.anno-weather-ui .awc-*` 作用域 + 预设类 + `awc-` 前缀 keyframes）、`sceneSymbol()` 等纯函数。
  - 理由：ui/ 逐字节不动（把与 AGENTS 只读条款的冲突面降到最小）；构建脚本零改动；与 pages.ts/icons.ts 的「插件侧补充」模式完全一致，评审与回滚都干净。
  - 正式校园 SVG 源文件到位后：优先仍放 scene.ts（或 ui/assets/campus/ + 扩展 build-ui-assets.js 内联，二选一，届时评审）；SVG 必须内联进产物（运行期读不到外部文件）。
- **注入**：扩展 `expandOwnerHtml()`（或新增 `expandSceneHtml()`）在 WEATHER_UI_HTML 字符串上做一次性手术：`.hero` 外包 `.awc-scene` + 插入场景 SVG；随后走 modal.ts 既有 `createElement("div")+setInnerHTML+appendChild`，CSS 并入 `setTextContent(WEATHER_UI_CSS + PAGES_CSS + SCENE_CSS)`。**严禁 container.html()**。
- 场景符号 id 全局唯一（`awc-` 前缀），避免与负责人 `w-*`/插件 `wx-*`/`u-*` 及宿主冲突；`@keyframes` 名同样 `awc-` 前缀（build-ui-assets 对 @keyframes 不加作用域，透传）。
- 108 兼容红线：扁平 CSS（扫描器也会拦嵌套）、不用 color-mix/oklch/text-wrap:balance；渐变用 rgba/hex  stops；动画只用 transform/opacity（Electron 22 软渲染友好），`prefers-reduced-motion` 给静态兜底。

### 2.4 天气预设：WeatherSnapshot 如何驱动情景

```
WeatherSnapshot
  → weather/scene.ts（新增，纯函数，不碰 DOM）：resolveScenePreset(snapshot, localHour)
      输入：icon(10 类)/code、precipMm+precipProbability(6h)、windKmh/gust、humidity、
            [新字段] isDay/cloudCover/uvIndexMax/sunrise/sunset
      输出：ScenePreset {
        sceneKey: "clear-day|clear-night|partly-day|…|rain|heavy-rain|thunder|snow|fog|unknown",
        dayPhase: "day|night",
        rainLevel: 0|1|2|3（小/中/大/暴雨，移植 class-rain 分级后）,
        cloudDensity: 0..1, windLevel: 蒲福,
        overlayText…（可选）
      }
  → view.ts：WeatherView 新增 scene: SceneView（presetKey + 展示文本；缺失→unknown/—）
  → modal.ts applyData：只对场景根节点 setAttribute("data-scene", key) / setStyle(CSS 变量)
      场景内部各天气层由 CSS 预设类控制显隐与动画（.awc-scene[data-scene="rain"] .awc-rain{…}）
```

- **不重建 DOM**：预设变化只切根属性/类，沿用 revision 去重；场景无交互元素 → 不新增事件订阅（生命周期零负担）。
- 昼夜：契约新增 `is_day`（Open-Meteo current 支持）或 daily `sunrise,sunset` 之前，**临时用 snapshot.location.timezone + hourly[0].hour 推导**（view.ts 已有 Intl.DateTimeFormat timeZone 先例），并在文档标注近似；字段到位后切换。
- 雨强/云量等缺字段时预设降级（如 rain 统一中雨档、云量按 icon 粗档），**不伪造数值**；unknown 给中性校园场景（沿用 `wx-hero-unknown` 的兜底思路）。
- 预设映射是纯函数 → 进 tests/weather-core.test.js 风格的单测（fake-anno 不需要 DOM）。

### 2.5 「下滑详情」与滚动机制（能力边界内）

- 机制：今日页总高 > 内容区可视高 → 宿主 `overflow:auto` 原生滚动（触摸/滚轮由宿主渲染进程处理，插件零代码）。
- 顺序：情景首屏（含主天气卡）→ `.alert`（今天需要注意）→ `.hourly`（未来6小时）→ `.details`（更多详情）→ footer。负责人四个 section 的 DOM 顺序不变，只是今日页不再被 714px 定高约束。
- **做不到的**（SDK 无 API，不要设计依赖它们的功能）：JS 监听滚动做视差/预设渐变、scroll-spy 高亮、编程滚动到某卡片、滚动位置记忆。动效一律 CSS 时间驱动。
- **吸顶 tab 的坑**：`.weather-ui{overflow:hidden}` 是 sticky 的最近 scrollport，topbar 直接 `position:sticky` 不会相对宿主内容区吸顶。若设计要求下滑时 tab 常驻，需要插件 CSS 把 `.weather-ui` overflow 改 visible（影响负责人圆角裁切，需评审）或把 topbar 移出 `.weather-ui`（结构手术变大）。**起步建议不吸顶**，下滑后靠宿主标题栏（天气 · 今日）与关闭按钮兜底导航；是否吸顶交设计决策。
- 「查看完整预报」`.hourly__link` 目前**未绑定任何 click**（实测 modal.ts/pages.ts 无绑定）——顺手在本轮绑到 selectPage(1)（未来页），属于已明确需求范围内的小补全。
- 切页滚动行为：今日页滚到深处后切到 696px 的其它页，浏览器自动 clamp scrollTop；切回今日页停在 clamp 后位置（无 API 复位）。可接受；如需「切回今日页回顶部」，只能重建内容（代价大），不建议。

### 2.6 需要的新数据字段（全部加法、可空、评审后加）

| 字段（建议） | 来源参数 | 用途 | 缺失策略 |
|---|---|---|---|
| `isDay: boolean\|null` | current `is_day` | 昼夜预设 | 用本地时刻推导兜底 |
| `cloudCover: number\|null` | current `cloud_cover` | 云量层密度 | 按 icon 粗档 |
| `uvIndexMax: number\|null` | daily `uv_index_max` | 防晒提示/详情卡（GFS 才有，ECMWF 整列 null） | 整块隐藏，不显示 0 |
| `sunrise/sunset: string\|null` | daily `sunrise,sunset` | 精确昼夜/金色时刻 | is_day 或时刻推导 |
| `hourly24: HourlyPoint[]`（或扩展 hourly 语义） | hourly 全量 24–48h | 降水时段/峰值/雷雨分级（class-rain core 需要全天逐时） | 旧缓存无此字段→空数组，时段卡隐藏 |
| `officialAlerts: OfficialAlert[]\|null` + 抓取时间 | NMC findAlarm + 正文（移植 alarm.ts） | 「今天需要注意」官方置顶 | 失败整块隐藏官方部分，本地提示照常 |

- **保留 `hourly[6]` 语义不变**（今日页 6 小时卡与折线、e2e 都依赖它），24h 用新字段承载 → 对现有 UI/测试零破坏。
- 契约纪律：types.ts + docs/weather-data-contract.md 同步改，**先评审再动手**（AGENTS 硬性约束 7、契约文档「结构变更属于破坏性变更」）；新字段一律可空 + missing 登记；`weather.snapshot.v1` 旧缓存 hydrate 时缺字段归一为 null（service 校验路径已存在），**不必升 key**；若未来改 hourly 语义才升 v2。
- 请求预算：多 1 个 NMC 请求 + 参数加项，仍走 client.ts 的 15s/1MB 纪律；NMC 正文并发抓 + 硬 deadline（class-rain 已有教训：m.nmc.cn 常 5s 级超时）。

---

## 3. 冲突与合并清单

### 3.1 与 ui/ 只读约定的冲突及处理

| 冲突点 | 处理 |
|---|---|
| AGENTS.md:11「ui/ 只读、不许重新设计」 vs 用户授权「所有 ui 可根据文档做功能开发」 | ① 全部工作在独立分支，main 的 ui/ 逐字节不动；② 在分支 docs 里记录授权（授权人=功能负责人、范围=weather 全部 ui、日期、yt437700 分支许可），作为 AGENTS 条款的显式例外依据；③ **实现上仍优先插件侧扩展**（scene.ts + 注入期字符串手术 + 作用域 CSS 覆盖），ui/ 源文件保持零改动——既有 pages.ts/tab 文字改写就是这个模式的先例，合并成本与回滚成本最低 |
| 若某处必须直接改 ui/（如负责人后续交付新版画布） | 仅在分支上改，且同步修订分支 AGENTS.md 的 ui/ 条款（记录新交付基线）；合并回 main 由 yt437700/负责人决定 |
| 宿主外壳/SDK/DevKit/class-rain/原程序只读（AGENTS 硬性约束 1） | 不变。移植 class-rain 代码=复制进本仓库，不是改 class-rain；不碰 app.asar、不改 SDK 声明（sdk/index.d.ts 只随 SDK 升级整份替换） |

### 3.2 与现有 UI 结构的冲突

| 冲突 | 处理 |
|---|---|
| 今日页/分页「714px 等高、只切 display、画布无滚动」 vs 今日页变长可滚动 | 今日页退出等高约束；其余四页保持 696px；devkit-e2e.js 的高度/无滚动断言改为「仅约束其余四页 + 今日页可滚动」，docs/verification.md 与截图同步更新 |
| `.weather-ui overflow:hidden` + 定高 flex 子项 vs 长页 | 子项 flex-basis 是固定值，容器高度 auto 随内容增长，overflow:hidden 不裁切（高度由内容撑起）；情景容器用插件 CSS 定义高度；不需要改负责人 CSS 文件 |
| 负责人 hero 162px 布局 vs 情景叠加 | 插件 CSS 覆盖 `.hero` 定位/尺寸（PAGES_CSS 覆盖 .tab 宽度先例）；DOM/类名/句柄全保留 |
| topbar 吸顶需求（若提出） | 见 §2.5 的 overflow 坑，需评审后才做 |

### 3.3 与数据契约的冲突

- 加字段（§2.6 表）**要评审**：契约文档明言结构变更属破坏性变更，需同步 UI/分析/外部接口负责人。加法可空字段对旧缓存/旧 UI 向后兼容，评审重点是：hourly24 的承载方式、officialAlerts 失败是否登记 missing（建议沿用空气模式：失败整块隐藏；是否进 missing 由评审定）、UV 仅 GFS 的降级展示。
- **不改** WeatherSnapshot→WeatherState→WeatherView 的流向与「view 拥有全部展示文本」的分工；情景预设是新的纯分析输出，不是把文案写回 Snapshot。

### 3.4 class-rain 资产逐项处置

| 资产 | 处置 | 说明 |
|---|---|---|
| `lib/alarm.ts`（NMC 官方预警三道关） | **改造移植** → `src/weather/alerts.ts` | 三道关保留：①发布单位本地台（区/市/省）②现象与学生有关（海上类挡掉、台风例外）③正文覆盖本校（点名海口/美兰）。配置源从 plugin.config.json 改为 DEFAULT_LOCATION（city=海口、district=美兰）；https 走 client.ts 既有最小类型模式；正文并发抓+硬 deadline；`utf8.ts` 的 TextDecoder 拼包一并移植（避免 Buffer 全局声明，与本工程 globals.d.ts 纪律一致）。预警文案**原样转述**（发布单位+信号+级别），不改写 |
| `lib/core.ts`（降水校准/分段/雨量分级/雷雨分级/峰值） | **改造移植** → `src/weather/rain.ts`（纯函数） | 移植 reconcileProb（PROB_CAP_DRY 20/TRACE 45/TRACE_CONV 60、MM_TRACE 0.05/MM_RAIN 0.5）、buildSegments/makeSegment/segFocus、rateLevel/totalLevel、convIndex/convLevel（短时强降水≥20mm/h）、burstCore。输入适配为 HourlyPoint[]（需 hourly24）；`school_hours` 可选保留（校园场景契合）。**口径纪律**：class-rain 要求与 rain_forecast.py 一字不差；anno-weather 是另一产品，任何阈值偏离须功能负责人确认并记录，不静默改 |
| `lib/wording.ts`（说人话文案） | **改造移植** → 并入 analysis/view 文案层 | hourColloquial/segTimeColloquial/segWetText/dayBrief/pickUpcomingSeg 等；与现有「今天总体舒适…」文案风格融合，保持「本地判断≠官方预警」标注 |
| `lib/weekly.ts` | **部分移植** | buildOutlook 的 7 天趋势文案/uv_max/valid 缺测纪律可借鉴（本仓库已有 days 分页，只补趋势文案与 UV）；**buildAirQuality/aqiLevel 丢弃**（US AQI，见 §3.5）；trendOf 思路可用于情景云量/雨强平滑 |
| `lib/uikit/`（苹果风暗色面板库） | **整体不并入** | 暗色玻璃拟态（#cr-panel、backdrop-filter、星空背景、9:14 竖版）与负责人浅色交付（#f8f9fd、749 画布）是两套设计语言，混用=重新设计，违背交付基线。**借鉴**：卡片拆分（hero/hourly/metrics/rain/week/alarm/aqi 一卡一文件）指导 scene.ts/pages 组织；竖版比例与 em 字号阶梯思路供 3:4 首屏参考。若负责人未来决定换苹果风，另立决策 |
| `lib/net.ts/config.ts/types.ts/svgs.ts/ui.ts` | **丢弃** | 本仓库已有 service/settings/client/types/icons/modal 对应物；class-rain 自建遮罩面板与宿主 createModal 路线冲突（docs/class-rain-notes.md 已明确不照搬） |
| 移植合规 | 复制=只读 class-rain | anno-weather AGENTS 禁止修改 class-rain（不违反）；代码头部保留来源注释（class-rain 为 PUBLIC 仓库）；移植后跑本仓库单测，不引用 class-rain 的 selfcheck 期望值 |

### 3.5 AQI 口径统一（US vs 国标）

- **现状**：anno-weather = 中国 AQI（HJ 633-2012，PM2.5/PM10 最大 IAQI，codes.ts），空气页脚注已写明；class-rain weekly.ts = **US AQI**（Open-Meteo `hourly.us_aqi` 直读）。两者分级中文标签相同（优/良/轻度…）但指数体系与分段依据不同，**同屏混用会误导**。
- **决策（推荐，需负责人确认）**：统一以**中国 AQI 为唯一展示口径**；不引入 us_aqi 字段；weekly.ts 的 buildAirQuality/aqiLevel 不移植。空气页继续显示现有脚注（含「当前浓度套 24h 分段」的近似说明）。若未来要 US 对照，作为独立可空字段+明确标注另行评审。
- 预警/提醒阈值（AQI>100）沿用中国口径，不动。

### 3.6 官方预警接入「今天需要注意」

- 数据：alerts.ts 独立抓取（与 forecast 并行、独立预算），产出 `OfficialAlert[]{title,issuer,signal,level,body,issuedAt,url}`；三道关全过才留；失败/超时→null，**不伪造、不拿本地提示冒充官方**。
- 展示合并（analysis/view）：提醒卡排序 = **官方预警置顶（可多条）→ 本地启发式提醒**；`alertCountText` 计入两者；新增来源徽标字段（如「官方」/「本地判断」），官方文案原样转述+发布单位+级别色（红/橙/黄/蓝，class-rain 已有色板常量可移植）；本地提醒保留现有兜底文案。
- 交互：提醒卡 chevron 目前无交互；可绑定展开官方正文（容器内新增 .awc-alert-detail，静态 innerHTML 重绘模式，无新订阅）或跳未来页——**展开正文推荐**（官方防御指南有价值），属新增小功能，评审时一并确认。
- 缓存：官方预警时效短，建议独立内存态+随 refresh 更新（或独立 storage key 短 TTL），不混入 snapshot 的 2h stale 语义；具体承载（snapshot 可选字段 vs 独立键）评审定。
- 浮窗 widgetHints：官方预警是否进浮窗轮播（如「暴雨橙色预警」）——建议进，且优先级最高；沿用现有 4.5s fade 与定时器生命周期，不新增机制。

### 3.7 其他冲突/风险点

| 项 | 说明 |
|---|---|
| duplicate-id | SDK dist 内置了 anno-weather（e2e 靠沙箱副本清 BUILTIN_PLUGIN_SOURCES 绕过）。**真机线上 app.asar 同样内置** → 外部同 ID 副本会被拒载；真机可见必须 yt437700 把分支并进内置版（与 class-rain 的上游约束同构） |
| 提交署名 | 本机 git 身份与仓库历史作者不一致（§1.1）；提交用一次性 `-c user.name/-c user.email` 显式指定真实贡献者，不用机器默认值（class-rain 曾因此返工） |
| 108 兼容 | 新 CSS 扁平、无 color-mix/oklch/text-wrap；:has/backdrop-filter/zoom 可用；本机现代 Chrome 预览看不出 108 失效（class-rain 教训），最终以 Electron 22 真机/新运行时为准 |
| 性能 | 大 SVG + 动画在软渲染（e2e --disable-gpu）下要克制：只动 transform/opacity、层数可控、reduced-motion 兜底；3 米可读性（教室一体机）字号沿用负责人阶梯 |

---

## 4. 分支与开发流程

### 4.1 分支策略

- 分支名：**`feat/campus-scene`**（备选 `feat/campus-scene-today`），从 main `63def6d` 切出。
- 本次任务**不建分支**（只读分析）；实施轮开始时：`git switch -c feat/campus-scene`（或 `git worktree add ../anno-weather-campus -b feat/campus-scene main`，worktree 根目录深度与原仓库一致即可——build-plugin.js 的 KIT_ROOT=工程上两级，产物/沙箱都落在 worktree 自己的 workspace/plugins 与 .devkit，互不污染）。
- **不碰 main 的机制**：本地 main 永远停在 origin/main；所有提交在 feat 分支；推送只 `git push -u origin feat/campus-scene`（且先拿到推送授权）；**任何情况不 `push origin main`**；合入走 GitHub PR 由 yt437700 审。若远端无推送权限：fork + PR，或 format-patch 交 yt437700。
- 提交粒度：一轮一主题（脚手架/契约扩展/移植/真机验证），提交信息沿用仓库风格 `feat|fix|refactor|test|docs(scope): 中文一句话`；产物、generated.ts、.devkit、node_modules、data/* 一律不入库（gitignore 已覆盖）。

### 4.2 环境准备（实施轮第一步）

```bash
cd /data/usershare/tjl/anno-weather/workspace/anno-weather
npm install        # 只装 typescript@5.9.3；registry=npmmirror 实测可达
```

- 离线兜底：本机 devkit `tools/typescript`（5.9.3 实测）可复制/链接到工程 `node_modules/typescript`（build-plugin.js 硬编码该路径），不改构建脚本。
- 不修改 DevKit 套件、SDK 仓库、app.asar、class-rain（AGENTS 硬性约束）。

### 4.3 每轮必跑检查（AGENTS 改动检查清单）

```bash
npm run typecheck          # tsc --noEmit，strict
npm run build              # ui→generated.ts→tsc→产物校验（失败即停、产物为空）
npm test                   # pretest 自动构建；core 18 + 生命周期 8（新增预设/预警/分段单测后数字会涨，同步文档）
npm run test:build-guard   # 编译失败守卫
npm run verify:devkit      # 真实 Electron + 截图（本机受阻，见 4.4）
```

- 改 ui/（若发生）→ build + verify:devkit + 更新截图；改 weather/** → typecheck + test + 契约文档复核；改 Modal/浮窗 → test + verify:devkit + reload/destroy 清理回归；改构建脚本 → 全量四件套 + 确认源码工程无 JS/dist。
- 「已完成」必须有命令输出/截图依据（AGENTS 明文）。

### 4.4 本机缺 createModal 运行时怎么办（实测确认）

- 事实：`verify:devkit` 需要 `ANNO_SDK_REPO`（默认 `/data/projects/annoapp-electron/anno-elec`）下 **SDK 源码构建的 `dist/main.js`（1.5.10041，含 createModal）+ `node_modules/electron`**；本机 `/data/projects` 不存在。本机 devkit 1.5.10034 的 SDK 声明无 createModal（grep=0），其运行时不可用；且 `ANNO_ELEC_E2E_DEVKIT_CONFIG` 只被**未打包进程**接受 → 打包态 app.asar 套件即使升级也不能直接喂 e2e。
- 处置（按优先级）：
  1. **向 yt437700 要**：SDK 源码仓库（anno-elec）在本机的可读副本 + 其构建产物 dist/main.js + electron 依赖；或一个**未打包、含 createModal 的新 dev 运行时**（≥1.5.10041）。拿到后 `ANNO_SDK_REPO=<路径> npm run verify:devkit`。
  2. 注意 e2e 会在沙箱副本里正则清空 `BUILTIN_PLUGIN_SOURCES`（结构不符会直接抛错）——新运行时若改了该导出结构，需同步适配 devkit-e2e.js（只改沙箱副本逻辑，不改 SDK）。
  3. 等待期间的替代验证：typecheck/build/test/build-guard 全绿 + fake-anno 单测覆盖预设/预警/分段纯逻辑 + 用本机浏览器对 ui/ 静态页做布局预览（**明确标注：现代 Chrome 预览不能替代 Chromium 108 验证**）+ 情景 SVG 单独渲染检查。
  4. 真机（一体机）验证永远需要 yt437700 并进内置版（duplicate-id），列入交付依赖。
- verify:devkit 还依赖外网 Open-Meteo 与图形环境（脚本自带纯 JS X server）；离线时数据类断言会失败，属已知限制。

### 4.5 提交与合并纪律

- 提交前 `git config user.name/user.email` 核对；不是真实贡献者就用一次性 `-c` 显式指定（本机默认 `shutiaoqiepian <tjl15008098715@outlook.com>` 与 class-rain 规范邮箱不同，**先向用户确认本仓库应使用的署名**）。
- 分支上同步维护文档：docs/architecture.md（情景层/滚动）、docs/weather-data-contract.md（新字段，评审后）、docs/verification.md + screenshots（新断言/新截图）、docs/deliverables.md（新文件）、授权与决策记录（ui/ 例外、AQI 口径、阈值偏离）。
- 不向 main 推送；PR 描述附验证证据与外部依赖清单。

---

## 5. 风险与外部依赖

### 5.1 需要用户 / yt437700 提供（阻塞项标注）

| # | 依赖 | 提供方 | 阻塞什么 | 备注 |
|---|---|---|---|---|
| 1 | **四中校园 SVG 源文件**（分层矢量：天空/教学楼/操场/校门/前景；含使用授权） | 用户 / yt437700 | 正式情景视觉（不阻塞脚手架：先用现有符号语言做占位） | 实测仓库与 class-rain 工作区均无任何 .svg 场景资产；AI/Figma 源亦可，需导出分层 SVG |
| 2 | **含 createModal 的新运行时**：anno-elec SDK 源码副本 + dist/main.js + electron，或未打包新套件（≥1.5.10041） | yt437700 | `verify:devkit` 全部真机类断言 | 本机 1.5.10034 无 createModal（实测）；打包态 app.asar 不能喂 e2e |
| 3 | **分支推送权限确认**（GitHub collaborator 或 fork+PR 路线）+ 分支保护规则 | yt437700 | 推送/PR | SSH 只读 ls-remote 已通；推送未验证（本次不推） |
| 4 | 设计拍板：3:4 精确画布与首屏构成（方案 A/B）、主卡叠加方式、tab 是否吸顶、官方预警展开交互、预警是否进浮窗轮播 | 功能负责人（用户） | 情景层详细实现 | 工程上均已给出推荐默认值，不阻塞脚手架 |
| 5 | 契约变更评审（§2.6 新字段、hourly24 承载、预警失败是否登记 missing）+ AQI 统一口径确认（推荐中国标准）+ class-rain 阈值偏离确认 | 功能负责人 + 数据/UI 协作者 | 数据层扩展与移植 | 加法可空字段，评审通过即可动手 |
| 6 | 提交署名确认（真实贡献者 name/email） | 用户 | 首次提交 | 本机默认身份与仓库历史不一致 |
| 7 | 真机内置合并（duplicate-id）与一体机复测（触摸/3 米可读性） | yt437700 | 最终上线可见 | 与 class-rain 上游约束同构 |

### 5.2 技术风险

| 风险 | 等级 | 缓解 |
|---|---|---|
| SDK 无滚动 API，交互设计若依赖滚动监听/编程滚动会落空 | 高 | 设计阶段就按「原生滚动 + CSS 时间动效」约束（§2.5）；不承诺视差/scroll-spy |
| Chromium 108 差异在本机现代浏览器预览中不可见 | 高 | 新 CSS 白名单自查（扁平/无 color-mix/oklch/text-wrap）；最终以 Electron 22 运行时截图为准；拿到新运行时前相关结论标「未真机验证」 |
| 今日页变高破坏 e2e 等高/无滚动断言与既有截图基线 | 中 | 计划内变更：断言改为只约束其余四页；更新 verification.md/截图；保留 before/after 对比 |
| NMC 接口超时/正文抓取慢拖垮刷新 | 中 | 独立预算+并发正文+硬 deadline（移植 class-rain 既有教训）；失败整块隐藏官方部分，本地提示照常 |
| 旧缓存缺新字段导致情景/时段卡异常 | 中 | hydrate 归一为 null+降级预设；单测覆盖旧快照 JSON |
| 大 SVG 动画在软渲染下掉帧 | 中 | 只动 transform/opacity；层数与关键帧数量克制；reduced-motion 静态兜底；e2e --disable-gpu 环境实测 |
| UV/云量等上游缺测（GFS-only、空气后两天缺测） | 中 | 整块隐藏或「—」，绝不显示 0/「无」（契约与 class-rain 双重纪律） |
| topbar 吸顶与 .weather-ui overflow:hidden 冲突 | 低 | 起步不吸顶；需要时评审插件 CSS 覆盖方案 |
| 移植口径偏离 class-rain（阈值/文案）造成两插件结论打架 | 低 | 偏离须负责人确认并记录；同屏共存时浮窗已有 :has(#cr-bar) 避让 |
| 情景字符串手术误伤负责人 HTML（marker 失配） | 低 | 手术函数带 marker 断言（expandOwnerHtml 已有 fallback 模式）；build 校验 HTML 标记；单测覆盖 |

---

## 6. 分轮实施建议

> 每轮结束都要有命令输出/截图证据；外部依赖未到位的项用占位/降级推进，不空等。

### Round 0 · 准备与决策（不写功能代码）
- 确认：分支推送权限、提交署名、设计拍板项（§5.1 #3/#4/#6）、契约评审排期（#5）。
- 发起依赖请求：校园 SVG 源文件（#1）、新运行时（#2）。
- 在分支 docs 记录 ui/ 开发授权与 yt437700 分支许可（授权人/范围/日期）。
- 验收：依赖清单有回执；授权记录落文档。

### Round 1 · 情景脚手架（占位美术，可独立推进）
- 建 `feat/campus-scene`；`npm install`。
- 新增 `src/weather/scene.ts`（纯函数预设映射，先用现有字段+时刻推导昼夜）+ `src/ui/scene.ts`（占位校园分层 SVG + .awc-* 作用域 CSS + awc- keyframes）+ `expandSceneHtml()` 字符串手术（.hero 包进 .awc-scene）。
- 今日页改可滚动长页（方案 A 尺寸起步）；modal.ts 注入 SCENE_CSS/场景 HTML、applyData 增加 data-scene 切换；`.hourly__link` 绑到未来页。
- 单测：预设映射（10 类 icon × 昼夜 × 雨档 × 缺失降级）；手术 marker 断言。
- 更新 devkit-e2e 今日页断言（可滚动/其余四页 696）+ 静态预览截图（标注非 108 验证）。
- 验收：typecheck/build/test/build-guard 全绿；占位情景随预设切换；hero 数据绑定与其余四页零回归。

### Round 2 · 数据扩展（契约评审通过后）
- client.ts 加 is_day/cloud_cover/uv_index_max/sunrise/sunset + hourly24；types.ts 可空字段 + missing 登记；service hydrate 兼容旧缓存；契约文档同步。
- scene.ts 切换精确昼夜/云量/雨强；view.ts SceneView 完善；UV/时段卡缺测整块隐藏。
- 单测：新参数解析、缺测 null、旧缓存降级。
- 验收：test 全绿；契约文档与实现一致；评审记录在案。

### Round 3 · class-rain 移植（预警 + 降水时段 + 文案）
- `src/weather/alerts.ts`（NMC 三道关 + utf8 TextDecoder + 并发正文 + 硬 deadline）；`src/weather/rain.ts`（校准/分段/分级/雷雨，适配 hourly24）；wording 并入 analysis/view。
- 「今天需要注意」官方置顶 + 来源徽标 + 展开正文；浮窗轮播官方优先；AQI 保持中国口径（丢弃 weekly US AQI）。
- 单测：三道关 fixture（本地/海上/范围不符/台风例外）、分段与校准对拍 fixture、预警失败降级。
- 验收：test 全绿；预警失败不伪造；阈值偏离有负责人确认记录。

### Round 4 · 正式美术 + 真机验证
- 校园 SVG 源文件替换占位（scene.ts 或 ui/assets+build-ui-assets 内联，按评审）；设计拍板项落实（吸顶/叠加/展开交互）。
- 拿到新运行时后 `ANNO_SDK_REPO=… npm run verify:devkit`：Electron 22/Chromium 108 全断言 + 新截图（情景各预设、滚动、切页、reload/destroy 清理、缓存/缺测降级）；3 米可读性检查。
- 文档收口：architecture/contract/verification/deliverables/screenshots + 授权与决策记录。
- 验收：verify:devkit 全绿（或如实记录受阻项）；「已完成」全部有证据。

### Round 5 · 交付
- 分支推送（授权后）→ PR 交 yt437700（附验证证据、依赖清单、口径决策）；**不推 main**。
- 真机可见由 yt437700 并进内置版（duplicate-id）；一体机复测触摸/可读性；CHANGELOG 与版本字面量（main.ts plugin.version）同步。

---

## 附：关键证据索引（均为本次实测/精读）

| 结论 | 证据位置 |
|---|---|
| ui/ 只读、契约不得擅改、SDK/class-rain 只读 | `AGENTS.md:11,44-46,57` |
| 构建链路与产物校验 | `workspace/anno-weather/scripts/build-plugin.js:174-235`、`scripts/build-ui-assets.js:39-54,78-162,187-211`、`tsconfig.json`、`docs/dev-workflow.md §1/§4/§5` |
| @keyframes 透传不加作用域 | `scripts/build-ui-assets.js:154-156` |
| Modal 781×940 / 画布 749×854 / 内容区 overflow:auto | `src/ui/modal.ts:50-59`、`docs/sdk-api-evidence.md:47-48`、`docs/verification.md:229-233` |
| container.html() 清洗删 svg/style/link | `sdk/index.d.ts:454-470`、`src/ui/modal.ts:6-13` |
| 注入路径与句柄缓存/revision 去重/sessionId 重建 | `src/ui/modal.ts:346-368,206-253,537-576` |
| 分页只切 display、714=18+696、插到 .footer-cap 前 | `src/ui/pages.ts:70-78,622-641`、`src/ui/modal.ts:255-291`、`docs/architecture.md §7.1` |
| 事件白名单无 scroll；AnnoElement 无滚动/测量 API | `sdk/index.d.ts:162-167,207-260` |
| 请求参数（缺 UV/云量/is_day/24h） | `src/weather/client.ts:92-95,106`、`docs/weather-data-contract.md §1` |
| 中国 AQI（HJ 633-2012） | `src/weather/codes.ts:85-158`、`src/ui/pages.ts:1134` |
| 提醒=本地启发式 | `src/weather/analysis.ts:107-155`、`docs/weather-data-contract.md §4` |
| 缓存键/stale 2h/退避 | `src/weather/service.ts:19-27` |
| class-rain 三道关/NMC 地址/正文并发 | `压缩文件/lib/alarm.ts:8-14,39-42,260-300,365` |
| class-rain core 常量与导出 | `压缩文件/lib/core.ts:17-33,465-478` |
| class-rain weekly 用 US AQI | `压缩文件/lib/weekly.ts:44-45,179-197,246` |
| uikit 暗色玻璃风/9:14/:has/backdrop-filter | `压缩文件/lib/uikit/style/base.ts:2-40`、`style/hourly.ts:9-26`、`uikit/index.ts` |
| 本机 /data/projects 不存在；devkit 1.5.10034 无 createModal；tools tsc 5.9.3 | 本次 shell 实测（ls / grep -c / tsc --version） |
| e2e 依赖 SDK dist + 清内置注册表 + 未打包 E2E 配置入口 | `scripts/devkit-e2e.js:41-44,193-208,236-254,313` |
| git main=origin/main=63def6d、remote yt437700、身份不一致、npm PONG | 本次 git/npm 实测 |
| 校园 SVG 资产不存在 | 本次 find 实测（仓库 + class-rain 工作区） |
| .hourly__link 未绑定 | 本次 grep 实测（modal.ts/pages.ts 无绑定） |