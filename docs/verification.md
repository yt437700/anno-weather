# 验证记录（第四版：天气详情视图上下滚动修复）

> 以下为历史记录。当前版本的结果、复现命令与真机待验项目见 [开发版交接与审核清单](34-development-handoff.md)。

> 所有命令都在 `workspace/anno-weather/` 下执行（`npm install` 只装 typescript devDependency）。
> E2E 在启动前会删除本插件的存储文件（`data/plugin-data/anno-weather.json`），使验证从冷启动开始；
> 等的是「本次实时取数成功」后的实时态，截图不展示缓存态。

## 0. 本次（第四版补充 Bug）：天气详情视图上下滚动失效

### 真正的根因（不是 `position: fixed`）

宿主 Modal 外壳（SDK 渲染代理创建，插件不能改它的内联样式）：
- overlay 是 `position: fixed`（这本身没问题）；
- panel 是固定 `height: 940px` + `max-height: calc(100vh - 32px)` + `overflow: hidden`；
- 内容槽 `[data-anno-modal-content]` 是 `flex: 1 1 auto; min-height: 0; overflow: auto; padding: 16px`
  ——**它是宿主外壳里唯一的滚动容器，而且连导航一起滚**。

插件这一层（修复前）：`#anno-weather-ui-host` / `.anno-weather-ui` 都是 `height: auto`，
`.weather-ui` 是固定 749px 宽、按内容自然高度（854px）的 `overflow: hidden` 画布。
**高度链断在 `.weather-ui`**：

1. 窗口变矮时由宿主内容槽滚动 —— `.topbar` 导航和底部信息条跟着内容一起滚出可视区
   （不满足「导航保持可见，仅页面主体滚动」）；
2. `.weather-ui` 自身 `overflow: hidden`、没有可滚动区域，画布内任何超过 854px 的内容
   没有滚动出口（`.awu-page` 是固定 696px 高的 flex 盒子，内容被裁掉且无法滚到）；
3. 切换分页时滚动位置不复位（停在上一页的半截位置）；
4. 宿主内容槽一旦滚起来就是「整窗滚动」，加上 749px 固定画布，还会出现双滚动条/横向裁切风险。

### 修改位置

- `workspace/anno-weather/src/ui/pages.ts` `expandOwnerHtml()`：
  在负责人 HTML 的 `</header>` 之后、`.footer-cap` 之前包一层
  `<div class="awu-scroll"><div class="awu-scroll__inner">…</div></div>`；
  `.topbar` 导航与底部信息条留在滚动区外，负责人节点与样式零改动。
- `workspace/anno-weather/src/ui/modal.ts` `MODAL_SCROLL_CSS`（注入在负责人 CSS 之后）：
  - 补全高度链：`[data-anno-modal-content] → #anno-weather-ui-host(height:100%) →
    .anno-weather-ui(height:100%) → .weather-ui(flex:0 1 auto; max-height:100%; min-height:0)`；
  - `.awu-scroll` 唯一纵向滚动容器：`flex:1 1 auto; min-height:0; overflow-y:auto;
    overflow-x:hidden; overscroll-behavior:contain; touch-action:pan-y; -webkit-overflow-scrolling:touch`；
  - `.awu-scroll__inner` 固定 749px 宽（8px 滚动条只占右侧 18px 外边距，不挤压画布、无横向滚动条）；
  - CSS `order` 固定视觉顺序「导航 → 页面主体 → 底部信息条」。
- `workspace/anno-weather/src/ui/modal.ts` `selectPage()` + `resetScroll()`：
  切换分页时新建一个 `.awu-scroll` 容器、把同一内容包裹层搬进去再移除旧容器
  （新容器 `scrollTop` 恒为 0；SDK v1 没有 scrollTop 接口，「摘除再挂回」依赖浏览器
  是否恰好在两次 IPC 之间布局，实测有竞态）；页面节点 / 句柄 / 事件订阅全部保留。
- `workspace/anno-weather/tests/weather-plugin.test.js`：断言滚动包裹结构（导航/底部在滚动区外、
  分页在滚动区内）与分页切换只换滚动容器实例、不重写内容 HTML。
- `workspace/anno-weather/scripts/devkit-e2e.js`：新增 9 条滚动断言 + 截图 `23–26-modal-scroll-*.png`。

### 验证结果（真实 Electron + 真实 DOM + 真实鼠标/触摸事件）

缩小视口到 768×541（内容 714px 明显溢出）后实测：

```
ok   缩小窗口高度后：页面主体 .awu-scroll 是唯一纵向滚动容器（min-height:0 / overflow-y:auto），
     宿主内容槽不滚动（无双滚动条）
     scroll={sh:714,ch:311,cw:742,innerW:749}  content={scrollH:456,clientH:456}
     scrollables=1（仅 .awu-scroll）
ok   缩小窗口后导航与底部信息条仍完整可见（面板不随内容拉长）
     panel=736×509（≤ 视口 541-32）；topbar offsetTop=18 h=55；footer offsetTop=402 h=49（均在画布内）
ok   鼠标滚轮可以向下滚动到最底部（滚轮事件未被上层容器阻止）
     mid=278.5 bottom=402.94 max=403 wheelEvents={count:2,prevented:0}
ok   滚动时面板 / 导航 / 底部信息条位置不变（仅页面主体滚动，无布局跳动）
ok   鼠标滚轮可以滚回顶部（scrollTop 归 0）
ok   触控板小步滚动（deltaY=40）也能滚动页面主体： top=37.1
ok   触摸滑动（touchMove）同样可以滚动页面主体： top=241.4
ok   五个分页（今日/未来/趋势/空气/设置）均可独立滚动到底部，切换分页后滚动位置默认回到顶部
     （每页 topAfterSwitch=0、sh=714、ch=311、底部=402.94=+max=403、scrollables=1）
ok   恢复窗口高度后：内容不溢出时内部滚动容器不出现滚动条，面板尺寸恢复原值
     scroll={sh:714,ch:714} scrollables=0  panelH=910（= 原值）
```

- `npm run typecheck` 通过；`npm test` weather-core **30/30** + weather-plugin **15/15**；
  `npm run test:build-guard` 通过；`npm run verify:devkit` **64/64 通过，0 失败**。
- 真实运行截图：
  - `23-modal-scroll-bottom.png`：缩窗后滚到底部（导航 + 底部信息条仍可见，页面主体滚到「更多详情」）；
  - `24-modal-scroll-top.png`：缩窗后回到顶部（首屏：导航 + 当前天气 + 提醒卡）；
  - `25-modal-scroll-future.png`：缩窗后「未来」页滚动到底部；
  - `26-modal-scroll-air.png`：缩窗后「空气」页滚动到底部。
- 说明：`24` 中右侧细滚动条是 `.awu-scroll` 的 8px 滚动条，位于负责人 18px 右边距内，
  不遮挡卡片、无横向滚动条；正常窗口高度下 `scrollHeight === clientHeight`，不出现滚动条。
- 额外交互说明：滚轮事件在 window 冒泡阶段 `defaultPrevented === false`（未被上层容器阻止）；
  触摸事件通过 `Input.dispatchTouchEvent` 验证；触控板用 `deltaY=40` 小步长验证。

## 0.1 第三版（保留）：详情 Modal 剩余分页

在「今日」页保持原样的前提下，补齐详情 Modal 的 **未来 / 趋势 / 空气 / 设置** 四个分页，
并把导航「空气质量」统一改为「空气」（五个标签等宽 141px）。

- **未来**：7 天列表（`FORECAST_DAYS` 3 → 7）——今天/明天/周X + 日期、天气图标（沿用逐小时符号）、
  天气描述、降水概率、最低/最高温度；今天行高亮；温度列右对齐（等宽数字，便于纵向比较）；缺失显示「—」。
- **趋势**：三张 SVG 图（无第三方图表依赖）：逐小时温度折线（6 点）、未来每日最高/最低双线（7 天）、
  每日降水概率柱状（纵轴取 50% / 100% 整齐刻度）；只画真实数据点，数据不足 / 无数据显示空状态；
  配色继承「今日」页（#3d86f6 / #2170f2 / #d3e7fe 渐变）。
- **空气**：AQI 大号数值 + 等级 pill（语义色）+ 首要污染物 + 6 段 AQI 量表与指针 +
  6 项污染物浓度（PM2.5 / PM10 / O₃ / NO₂ / SO₂ / CO）；空气质量接口扩展取
  `ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide`；AQI 仍按中国标准由 PM2.5 / PM10 计算（页面注明）；
  缺失显示「—」、整体缺失显示「暂无数据」，不显示 0、不虚构评价。
- **设置**：只放当前真正可用的两项——天气更新间隔（10/30/60 分钟，`WeatherService.setAutoRefreshMs` 立即生效）、
  浮窗天气提醒（开/关，控制 `WeatherView.widgetHints`）；`anno.storage` 键 `weather.settings.v1` 持久化，
  `initialize` 时读回并回显；另展示当前位置 / 数据来源 / 上次更新 / 数据状态（只读真实信息）。
  未实现：温度单位、城市/定位切换（当前数据与文案模型统一摄氏度、固定默认位置，不摆无效开关）。
- **导航**：`.tab--air` 文案运行时改为「空气」；补充 CSS 让五个标签等宽 141px。
  今日页四个 section 与分页容器总高相同（18px 上边距 + 696px = 714px），切换只切 display
  （`.awu-hidden` / `.awu-page--visible`），不重建 DOM；宿主 Modal 标题同步为 `天气 · 今日/未来/趋势/空气/设置`。
- **不修改负责人 UI**：`ui/` 源文件零改动；分页结构与样式全部在 `src/ui/pages.ts`（`.awu-*` + 作用域内），
  `expandOwnerHtml()` 只把分页插到 `.footer-cap` 之前；今日页主体设计未改。
- 验证：`npm run typecheck` 通过；`npm test` weather-core **30/30** + weather-plugin **15/15**；
  `npm run test:build-guard` 通过；`npm run verify:devkit` **59/59 通过，0 失败**。
- 真实截图：`14-modal-future.png`、`15-modal-trend.png`、`16-modal-air.png`、`17-modal-setting.png`、
  `18-modal-setting-echo.png`（重开后回显已保存设置）、`19–22-modal-*.png`（无数据 / 部分数据夹具）。

## 0.1 第二版：常驻浮窗统一内容区 UI 改造（保留）

完整说明见 [`widget-redesign.md`](./widget-redesign.md)。摘要：

- 浮窗改为右上角定位、紧凑高度 `64px`、**宽度按内容自适应**（`max-content`，最大 240px；上下 padding 8px）；
  内部是**统一内容区**：默认显示天气主体
  （蓝色大字 32px 天气描述 `#3b82f6` + 32px 深色温度 `#202124`，水平居中，如 `阴 11°C`）；
  有提醒时同一位置依次 fade 交替显示 `天气主体 → 今天较冷 → 今天有雨 → 天气主体 …`，
  不上下两行、不横向滑动；提醒内容为 `[图标] 文字` 水平排列（冷蓝 / 热橙 / 雨蓝 / 风灰），
  图标与文字垂直居中；缓存态右上角徽标。
- 轮播只依据现有数据：体感 `<12°C` → `今天较冷`，`≥26°C` → `今天较热`，当天有降水依据 →
  `今天有雨`；有提醒时 4.5s 轮播，单条提醒也在天气主体与提醒之间交替，无提醒不创建定时器。
- 验证：`npm run typecheck` 通过；`npm test` weather-core 20/20 + weather-plugin 12/12（第二版当时的数量）；
  `npm run test:build-guard` 通过；`npm run verify:devkit` 49/49 通过，0 失败（第二版当时的数量）。
- 真实截图：`01-main-page-widget*.png`（真实运行天气主体）、
  `01-main-page-widget-reminder*.png`（真实运行提醒内容）、`03–12-widget-*.png`
  （天气主体 / 提醒 / 缓存 / 不可用 / 加载中 / 长文本 / fade 中间帧）、
  `13-main-page-widget-resized.png`（1024 宽视口右上角）；`before-*` 保留改造前对比。
- 环境说明：当前 SDK `dist/main.js` 内置了一份环境遗留的旧 `anno-weather`，会按 duplicate-id 拒绝同 ID
  外部产物；`scripts/devkit-e2e.js` 只在隔离沙箱运行时副本（`.devkit/dist/main.js`）清空内置插件注册表，
  再加载本次 `workspace/plugins/anno-weather`（`modulePath=anno-weather/main.js`）。SDK 仓库未改动。

## 1. 构建与开发链路

```bash
cd workspace/anno-weather
npm install
npm run typecheck          # tsc -p tsconfig.json --noEmit
npm run build              # scripts/build-plugin.js：清空产物目录 → ui 资源 → tsc → 产物完整性校验
npm run test:build-guard   # 编译失败守卫测试
```

- `build-ui-assets`：`ui/`（负责人交付）→ `src/ui/generated.ts`（作用域化 CSS + 字体内联 + HTML 抽取；
  构建期生成的 TypeScript 中间模块，gitignore，不是 JS 产物）。
- `tsc`：`src/**` → **独立产物目录** `workspace/plugins/anno-weather/`
  （`outDir: ../../workspace/plugins/anno-weather`、`module: commonjs`、`noEmitOnError: true`）。
- 产物即 DevKit 加载目录：`workspace/plugins/anno-weather/{main.js, weather/*.js, ui/*.js}`（13 个文件：新增 `weather/settings.js`、`ui/pages.js`）。
  `npm run build` 已直接输出到该目录，**不再需要手工 `cp`**；该目录 `gitignore`、不进 Git。
  原程序没有插件 manifest（`external.ts` 只检查 `<插件ID>/main.js`）；负责人 `ui/` 静态资源已在构建期内联。
- 源码工程内没有 `dist/`、没有 `src/**/*.js`、没有 `.devkit/`（E2E 沙箱移到仓库根 `.devkit/`）。
- 编译失败：构建脚本先清空产物目录，tsc `noEmitOnError`，失败即退出且产物目录为空；
  `verify:devkit` 第一步构建，失败直接 exit 2、不启动 Electron → 不会误加载旧版本。
- 完整链路依据（源码位置 / 编译配置 / 文档修正）见 [`dev-workflow.md`](./dev-workflow.md)。

## 2. 单元测试（Node，无 Electron）

```bash
npm test   # pretest 自动构建；node tests/weather-core.test.js && node tests/weather-plugin.test.js
```

- `tests/weather-core.test.js`：**30/30 通过** — WMO 码/图标、蒲福风力、风向、中国 AQI（PM2.5/PM10）、首要污染物、
  URL 参数、完整/不完整预报解析（`missing` 登记，不编造）、`fetchWeather` 编排（预报失败整体失败、
  空气质量失败只标 missing）、分析（降水/大风/极温/空气质量提醒、兜底、数据不完整）、视图状态、
  浮窗提示条件（冷/热/雨/普通）与 1–2 字描述映射。
- `tests/weather-core.test.js` 新增：7 日预报解析、空气质量 O₃/NO₂/SO₂/CO 字段（缺失为 null）、
  未来分页数据（日期/星期/温度/降水/缺失）、空气分页数据（等级/首要污染物/六项污染物/缺失）、
  设置回显与 settingsKey、分页渲染（未来/趋势/空气 空状态与部分数据、不伪造曲线、不出现 NaN）、
  分页标记插入位置、设置模块规范化与 storage 读写。
- `tests/weather-plugin.test.js`：**15/15 通过**（假 AnnoAPI + 假 DOM + mock `node:https`）— 未就绪不挂载、
  就绪后挂载并渲染、重复 `initialize` 去重、点击打开 Modal（781×940，容器注入 CSS/HTML、数据绑定）、
  重复点击复用同一 Modal、状态热更新不重建 DOM、失败无缓存/有缓存降级、reload 重挂、destroy 清理；
  新增统一内容区轮播（天气主体 ↔ 提醒，单条也交替、多条依次、天气主体恢复、tick fade 双层、
  提醒集合不变不叠加定时器、无提醒停止、reload 与 destroy 清零定时器）；
  新增提醒图标映射与配色（冷 / 热 / 雨 / 风）测试；新增详情分页（导航文案「空气」、切换只切 class
  不重建 DOM、标题同步）与设置页（点击保存到 anno.storage、刷新间隔定时器切换、浮窗提醒关闭、
  初始化回显已保存设置）测试。
- 两个测试都从**独立产物目录**加载编译产物（默认 `workspace/plugins/anno-weather/`，可用
  `ANNO_WEATHER_PLUGIN_DIR` 覆盖），不再引用工程内 `dist/`。

## 3. 真实 Electron 运行验证

```bash
cd workspace/anno-weather && npm run verify:devkit     # node scripts/devkit-e2e.js
```

**环境**：Linux 容器；Electron 22.3.27；纯 JS X server（`node_modules/x11`）2200×1080；
真实公告页；真实 Open-Meteo HTTPS 请求。
**运行时**：`/data/projects/annoapp-electron/anno-elec/dist/main.js`（SDK 当前源码构建，1.5.10041，
dev 渠道，含 `anno.createModal`）。脚本第一步执行 `scripts/build-plugin.js`（失败即 exit 2），
再把 `.devkit/devkit-config.json` 的 `dataDir` / `externalPluginsDir` 指向 DevKit 的真实目录
`data/` 与 `workspace/plugins/`（见 `docs/sdk-research.md` §1：工作区内 DevKit 缺 runtime/sdk，
故用 `ANNO_ELEC_E2E_DEVKIT_CONFIG` 传入同一份目录配置）。
**日志**：只读取本次启动之后新写入的 `app.log`（`app.log` 追加写，历史事件不参与判定）。

结果：**59 项全部通过，0 失败**（明细 `docs/verification-report.json`）。本次新增断言节选：

```text
ok   导航文案统一为 今日 / 未来 / 趋势 / 空气 / 设置（「空气质量」→「空气」），五个标签等宽 141px
ok   「未来」页：7 天列表（日期+星期/图标/天气描述/降水概率/最低最高温度），今天高亮
ok   「趋势」页：逐小时温度 / 每日高低温 / 降水概率三张图，全部由真实数据绘制
ok   「空气」页：AQI + 等级 + 首要污染物 + 六项污染物浓度（缺失时显示「暂无数据」/「—」）
ok   「设置」页：仅当前可用设置项（更新间隔 / 浮窗提醒）+ 当前信息；默认值正确回显
ok   分页切换后布局稳定（面板/画布尺寸一致、画布无滚动、每页内容高度同为 696）
ok   设置页「天气更新间隔」改为 30 分钟：立即写入 anno.storage 并生效（插件日志确认）
ok   设置页「浮窗天气提醒」关闭：立即写入 anno.storage，浮窗立即只剩天气主体
ok   重新打开 Modal 后设置页回显已保存配置（30 分钟 / 关闭提醒）
ok   无数据 / 部分数据夹具：空状态简洁、缺失显示「—」、不画伪造曲线、不显示 0
```

第二版时的结果（49 项）节选：

```text
ok   插件构建成功（tsc → 独立产物目录）：workspace/plugins/anno-weather
ok   源码工程无 JS 业务源码 / 无工程内构建产物（src/*.js、dist/、.devkit/）
ok   产物目录在源码工程之外（独立产物目录，DevKit 加载目录）
ok   编译产物完整（入口 main.js + 全部模块；无 .ts 源码）：13 个文件
ok   DevKit 运行时加载并初始化插件（plugin.init）
ok   DevKit 实际加载的是独立产物目录的新编译产物（modulePath=anno-weather/main.js，构建后初始化）
ok   主页面浮窗已挂载到公告页（position:fixed，唯一一个） 144.2×64.0
ok   浮窗展示实时天气数据（天气主体：描述 + 温度，非缓存）：晴14°C
ok   浮窗 HTML 是统一内容区单卡片结构（.aw-stage + 单个 slide，无上下两行）
ok   浮窗统一内容区显示天气主体：蓝色描述 + 深色温度水平排列，卡片紧凑 64 高、上下留白减少
ok   卡片宽度按内容自适应（无多余左右空白，最大宽度 240，内容不裁切）：约 170px
ok   浮窗固定在页面右上角（right 14 安全间距，位于右半区）
ok   浮窗不遮挡右上角已有交互卡片（#cr-bar，顺延到其下方并保留间距）
ok   真实运行时同一内容区轮播到提醒（不再是两行，卡片高度保持 64）：今天较冷
ok   提醒内容为图标 + 文字水平排列（垂直居中、图标着色、不撑高卡片）
ok   天气主体周期性恢复显示（提醒 → 天气主体）
ok   浮窗统一内容区夹具渲染正确（天气主体 / 提醒较冷·较热·有雨·风大 / 缓存 / 不可用 / 加载中）
ok   提醒图标与文字水平排列、垂直居中（冷蓝 / 热橙 / 雨蓝 / 风灰）
ok   卡片高度与右边缘稳定、宽度随内容自适应（≤240，不保留明显多余留白）
ok   异常长文本不撑开卡片（最大宽度 240、省略号收尾）
ok   窗口缩放到 520 宽后仍贴合右上方；放大到 1024 宽后仍贴合右上角
ok   轮播使用 fade 淡入淡出（双层 opacity 动画，非横向滑动，80/280ms 时 0.48/0.52）
ok   未污染公告页样式（body min-width=0px / background 未被负责人 CSS 改写）
ok   点击浮窗打开宿主 Modal（display=flex, title=天气 · 今日, 面板 736×910）
ok   Modal 内是负责人提供的 HTML（.weather-ui 已渲染、数值已填）
ok   未来 6 小时数据绑定：labels 现在/15时/…/19时；icons #wx-hour-clear ×6
ok   更多详情：今天无明显降水（0%）/ 最高 15°，最低 13° / 东北风 3级，阵风 6级 / 优（AQI 29）
ok   主卡结论/提醒：天气凉爽，/降水可能性较小。 · 体感 12° · 最高 15° · 最低 13° · 1 项
ok   底部：数据来源：Open-Meteo / 更新时间：12月27日 14:48
ok   折线图按真实温度重算（6 点 cy = 148.00 … 172.00）
ok   负责人字体生效（Noto Sans SC / Bootstrap Icons loaded）
ok   SVG 符号解析成功；画布在容器内不滚动（zoom 0.94）
ok   Bootstrap Icons 字形由 AnnoWeather 命名空间字体渲染
ok   点击宿主关闭按钮可关闭 Modal；再次点击复用同一 Modal
ok   公告页 reload 后重挂浮窗（新 session）；旧 Modal 外壳不残留；再点击可重建内容
ok   退出：plugin.destroy + “weather 插件已卸载”；SIGTERM 下 exitCode=0
ok   运行期间没有未处理的插件异常（anno-weather 的 warn/error 为 0 条）
```

### 开发链路专项检查（本次新增）

| 检查 | 命令 / 方式 | 结果 |
|---|---|---|
| 类型检查 | `npm run typecheck` | 通过（exit 0） |
| 源码无 JS 业务实现 | `find src -name '*.js'`；E2E 断言 | 0 个 |
| 源码工程无编译产物 | `ls dist`；E2E 断言 | 无 `dist/`、无 `.devkit/` |
| 编译产物全在独立目录 | `npm run build`：13 个产物文件全在 `workspace/plugins/anno-weather/` | 通过 |
| 产物完整（依赖闭包 / 无类型泄漏 / 内联资源） | `scripts/build-plugin.js` 校验 | 通过（5 个字体 data URL、HTML/CSS 标记齐全） |
| `any` / `@ts-ignore` / `@ts-nocheck` | `grep -rn -E "\bany\b\|@ts-ignore\|@ts-nocheck" src` | 0 处（仅注释提到） |
| 编译失败守卫 | `npm run test:build-guard` | 6/6 通过：失败时 exit 1、产物目录无 `main.js`；恢复后重新成功 |
| 编译失败时 verify 停止 | 临时注入类型错误后 `node scripts/devkit-e2e.js` | exit 2；未启动 Electron；日志「tsc 编译失败；已清空产物目录，不会使用旧产物验证」；随后恢复源码重新构建成功 |

### 截图（真实运行）

| 文件 | 内容 |
|---|---|
| `docs/screenshots/before-main-page-widget.png` / `-closeup.png` | **改造前**主页面浮窗（保留原图） |
| `docs/screenshots/before-unified-main-page-widget*.png` | 上一版「两行」理解（保留对比） |
| `docs/screenshots/before-tune-*.png` | 本轮视觉微调前（224×100、上下留白偏大、无提醒图标） |
| `docs/screenshots/before-position-*.png` | 本轮定位/宽度调整前（左上角、固定宽 224） |
| `docs/screenshots/01-main-page-widget.png` / `-closeup.png` | 真实运行：统一内容区天气主体 `晴 14°C` |
| `docs/screenshots/01-main-page-widget-reminder.png` / `-closeup.png` | 真实运行：同一位置轮播提醒 `今天较冷` |
| `docs/screenshots/02-weather-modal.png` | 点击浮窗后的天气详情 Modal（整窗） |
| `docs/screenshots/02-weather-modal-panel.png` | Modal 面板特写（负责人 HTML + 真实数据） |
| `docs/screenshots/03-widget-weather-main.png` | 夹具：天气主体 `阴 11°C` |
| `docs/screenshots/04-widget-reminder-cold.png` | 夹具：提醒 `今天较冷` |
| `docs/screenshots/05-widget-reminder-rain.png` | 夹具：提醒 `今天有雨` |
| `docs/screenshots/06-widget-reminder-hot.png` | 夹具：提醒 `今天较热`（橙色太阳） |
| `docs/screenshots/07-widget-reminder-wind.png` | 夹具：提醒 `今天风大`（灰色风） |
| `docs/screenshots/08-widget-cache.png` | 夹具：缓存徽标 |
| `docs/screenshots/09-widget-unavailable.png` | 夹具：不可用（同一内容区） |
| `docs/screenshots/10-widget-loading.png` | 夹具：加载中（同一内容区） |
| `docs/screenshots/11-widget-carousel-fade.png` | fade 中间帧（80/280ms，双层透明度叠加） |
| `docs/screenshots/12-widget-long-text.png` | 夹具：异常长文本（最大宽度 240、省略号收尾） |
| `docs/screenshots/13-main-page-widget-resized.png` | 窗口放大到 1024 宽后仍贴右上角（真实运行） |
| `docs/screenshots/14-modal-future.png` | **本次**：真实运行「未来」分页（7 天列表，今天高亮） |
| `docs/screenshots/15-modal-trend.png` | **本次**：真实运行「趋势」分页（三张真实数据图表） |
| `docs/screenshots/16-modal-air.png` | **本次**：真实运行「空气」分页（AQI / 等级 / 首要污染物 / 六项污染物） |
| `docs/screenshots/17-modal-setting.png` | **本次**：真实运行「设置」分页（默认回显 10 分钟 / 开启） |
| `docs/screenshots/18-modal-setting-echo.png` | **本次**：重新打开后回显已保存设置（30 分钟 / 关闭） |
| `docs/screenshots/19-modal-future-empty.png` | **本次**：夹具——无数据时的「未来」空状态 |
| `docs/screenshots/20-modal-trend-empty.png` | **本次**：夹具——无数据时的「趋势」空状态（无伪造曲线） |
| `docs/screenshots/21-modal-air-partial.png` | **本次**：夹具——部分污染物缺失（显示「—」，不显示 0） |
| `docs/screenshots/22-modal-future-partial.png` | 夹具——部分日期/温度缺失（显示「—」） |
| `docs/screenshots/23-modal-scroll-bottom.png` | **本次（第四版）**：缩窗 768×541 后「今日」页滚到底（导航/底部信息条仍可见） |
| `docs/screenshots/24-modal-scroll-top.png` | **本次（第四版）**：缩窗后滚回顶部（首屏） |
| `docs/screenshots/25-modal-scroll-future.png` | **本次（第四版）**：缩窗后「未来」页滚到底 |
| `docs/screenshots/26-modal-scroll-air.png` | **本次（第四版）**：缩窗后「空气」页滚到底 |

### 与负责人 UI 的一致性

- 负责人 HTML 的顶栏/当前天气/提醒卡/未来 6 小时/更多详情/底部信息条全部保留；类名、尺寸、配色、
  字体、SVG 图形原样使用；`ui/` 下源文件逐字节未改（对照 `…/weather-ui/` 的 SHA 一致）。
- 数据驱动替换的只有值：温度/天气描述/体感·高低温/结论/提醒/6 小时标签·温度·图标/折线图 d/4 个
  详情文案/数据来源/更新时间。图标按天气码在负责人图形语言下切换（`src/ui/icons.ts`）。
- `数据来源：中国天气网` → `数据来源：Open-Meteo`（真实来源，不写假的）。
- 负责人当前 `styles.css` 实测排版高度 **749×854**（其交付截图 `actual_weather_ui_749x800.png` 是
  更早一版 CSS；`styles.css` 时间戳晚于该截图）。按当前交付原样渲染。
- 实测视口 768×942（物理 880×1080，DPR≈1.146），宿主 Modal `max-width: calc(100vw - 32px)` 把面板
  夹到 736×910，749 宽画布放不下 → 插件侧 CSS `@media` + `zoom:0.94` 缩放（不改负责人 HTML 尺寸），
  截图中无滚动条。

## 4. 未验证 / 已知限制（如实记录）

| 项 | 状态 | 原因 / 说明 |
|---|---|---|
| 工作区内 DevKit 脚本（`scripts/start-dev.sh`、`build-plugin.sh`） | **无法直接运行** | 该 DevKit 缺 `runtime/`、`sdk/`、`tools/`、`docs/`、`VERSION.json`；`start-dev.sh` 缺 `runtime/anno/anno-elec` 会退出 |
| `/data/projects/anno-plugin-devkit`（1.5.10034，SDK 1.1.0）运行本插件 | **未用它验证** | 其 SDK/运行时无 `anno.createModal`；插件按 SDK 当前源码实现，需升级套件运行时后即可运行（代码不用改） |
| 真实教室分辨率（如 1920×1080 → 窗口 768 宽） | 已覆盖 | 本次视口 768×942 与 1920 屏窗口宽度一致；CSS 断点 ≤812 / ≤760 / ≤700 / ≤640 |
| 「数据不完整 / 取数失败 / 缓存降级」的真实 Electron 界面 | **仅单元测试覆盖** | E2E 无法稳定断网；用假 AnnoAPI + mock https 覆盖状态机与视图文案 |
| 公告正文内容 | 沙箱里为空 | 沙箱 `schoolCode=weather-e2e`、`zone=zone1` 是测试值；公告页显示「未找到区间 zone1 的公告记录」，不影响浮窗/Modal |
| 负责人 HTML 的标签页（未来/趋势/空气/设置） | **本次已实现**（分页内容在 `src/ui/pages.ts`，`ui/` 源文件未改） | 导航文案「空气质量」→「空气」在运行时改；「查看完整预报」、4 个详情卡仍为静态视觉（负责人交付未接交互） |
| 位置/城市设置、温度单位 | 未实现（设置页不摆无效开关） | 当前数据与文案模型统一摄氏度、固定默认位置；城市切换需要地理编码与多地缓存，不擅自扩大业务 |
| 空气质量污染物 O₃/NO₂/SO₂/CO | **本次已接入展示** | 同一个 air-quality 接口扩展取数；AQI 仍按中国标准由 PM2.5/PM10 计算（页面注明），首要污染物按同口径 |
| 宿主 Modal 外壳（标题栏/关闭按钮/遮罩） | 宿主提供 | 负责人 UI 红框外内容明确未实现，由 `anno.createModal` 外壳承担 |
| 完整 DevKit 套件运行时直接加载本产物 | **未验证** | 工作区 DevKit 缺 runtime；`verify:devkit` 使用 SDK 源码构建的 dev 运行时 + 等价 `devkit-config.json`（同一加载路径 `workspace/plugins/anno-weather/main.js`） |
