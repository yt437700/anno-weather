# 架构与数据流（第一版 Base）

## 1. 目录布局（工作区根 = `/data/projects/anno-weather`）

```text
/data/projects/anno-weather/
├── README.md / LICENSE / AGENTS.md / CONTRIBUTING.md   项目说明与开发约定
├── docs/                                                研究、架构、契约、验证、截图
├── .devkit/                                             verify:devkit 沙箱（运行时副本/log/report；gitignore）
├── README (1).md / docs/devkit-guide.md / scripts/ / data/ / workspace/   工作区内的 DevKit 开发包（只读参考；
│                                                        workspace/ 与 data/ 是 DevKit 允许的插件/数据目录）
└── workspace/
    ├── README.md                     DevKit 自带说明（未改）
    ├── plugins/
    │   ├── README.md                 DevKit 自带说明（未改）
    │   └── anno-weather/             ← 编译产物目录（DevKit 实际加载；npm run build 生成，不进 Git）
    │       ├── main.js
    │       ├── weather/*.js
    │       └── ui/*.js
    └── anno-weather/                 ← 插件 TypeScript 工程（源码/构建/测试）
        ├── package.json / tsconfig.json / sdk/index.d.ts
        ├── ui/                       项目负责人提供的正式 UI（原样保存，未改动）
        ├── src/                      插件源码（一律 TypeScript；无 .js、无 dist/）
        ├── scripts/build-plugin.js    构建：清空产物目录 → ui 资源 → tsc → 产物完整性校验
        ├── scripts/build-ui-assets.js  ui/ → src/ui/generated.ts
        ├── scripts/devkit-e2e.js       真实 Electron 验证 + 截图
        ├── scripts/build-guard-test.js 编译失败不误加载旧版本的守卫测试
        └── tests/                    单元测试
```

构建链路：`src/**/*.ts` → `tsc`（`outDir: ../../workspace/plugins/anno-weather`，独立产物目录）→
DevKit 扫描 `<externalPluginsDir>/<插件ID>/main.js` 并 `require()` 加载。原程序没有插件 manifest，
负责人 `ui/` 静态资源在构建期内联进 `ui/generated.js`。详见 [`dev-workflow.md`](./dev-workflow.md)。

## 2. 模块结构（`workspace/anno-weather/src`）

```text
src/
├── main.ts              插件入口：生命周期、事件订阅、挂载/卸载调度
├── globals.d.ts         插件工程的最小 Node/定时器环境声明（不引入 @types/node）
├── weather/             天气业务（不碰 DOM / UI）
│   ├── types.ts         公共数据契约：WeatherLocation / HourlyPoint / DailyPoint / AirQuality /
│   │                    WeatherSnapshot / WeatherState
│   ├── codes.ts         WMO 天气码→中文/图形、蒲福风力、风向、中国 AQI（HJ 633-2012 六项污染物）纯算法
│   ├── client.ts        Open-Meteo 请求（URL 组装 + node:https + 响应解析 + 缺失项登记）
│   ├── analysis.ts      分析（体感分档、降水判断、提醒生成、详情文案）与格式化
│   ├── settings.ts      设置（weather.settings.v1）：刷新间隔 / 浮窗提醒开关的规范化与读写
│   └── service.ts       数据状态机 + anno.storage 缓存 + 定时刷新 + 失败退避
└── ui/                  界面（只读 WeatherState / WeatherView）
    ├── view.ts          WeatherState + 设置 → WeatherView（今日文本、分页数据、状态文案、浮窗提示）
    ├── icons.ts         扩展天气 SVG 符号（沿用负责人图形语言）+ 浮窗小图标
    ├── widget.ts        主页面浮窗：右上角定位 / 宽度自适应单卡片 / 统一内容区 fade 轮播（天气主体 ↔ 提醒）/ 挂载更新卸载（DOM 句柄 + 定时器生命周期）
    ├── pages.ts         详情分页（未来 / 趋势 / 空气 / 设置）：结构、样式（.awu-*）与 SVG 图表
    ├── modal.ts         天气详情 Modal：宿主 Modal + 负责人 HTML/CSS + 分页切换 + 数据绑定 + 设置控件
    └── generated.ts     （构建期生成的 TS 中间模块，gitignore；不是 JS 产物）负责人 HTML/CSS 的作用域化 + 字体内联版本
```

依赖方向单向：`main → ui → view → weather/(analysis|types|codes)`；`weather/*` 不依赖 `ui/*`；
`ui/*` 只通过 `WeatherState` / `WeatherView` 拿数据。

## 3. 数据流

```text
Open-Meteo
 /v1/forecast        ─┐
 /v1/air-quality     ─┤ node:https（client.ts）
                        ▼
               parseForecast / parseAirQuality
                        ▼
                 WeatherSnapshot（缺失项 → snapshot.missing）
                        ▼
          weather/service.ts（状态机 + 缓存）
             ├─ anno.storage["weather.snapshot.v1"]（读缓存 / 写缓存）
             └─ subscribe → WeatherState（phase/source/error/stale/missing/revision）
                        ▼
             ui/view.ts: buildWeatherView(state, settings)
             ├─ analyzeWeather(snapshot)  → 结论/提醒/详情文案
             ├─ 分页数据（days / air / settings）
             └─ 状态文案（加载中 / 暂不可用 / 缓存 / 数据不完整）
                        ▼
             WeatherView（全部展示文本，按 revision 去重）
                        ▼
        ui/widget.ts（主页面浮窗）      ui/modal.ts（详情 Modal）
```

数据层与 DOM 层独立：取数/缓存/重试不依赖页面是否就绪；页面没挂上时数据照样更新，挂上时用
当前 `WeatherView` 渲染（两种时序都正确）。

设置流（`weather.settings.v1`，`anno.storage`）：

```text
initialize → loadSettings → WeatherService(autoRefreshMs=refreshMinutes) + buildWeatherView(state, settings)
设置页按钮 click → modal 上报下一份设置 → main.applySettings()
   ├─ normalizeSettings → 内存生效（刷新间隔 → service.setAutoRefreshMs；提醒开关 → widgetHints）
   ├─ saveSettings(anno.storage)（失败只记日志）
   └─ 用新设置重算 WeatherView → updateWidget + modal.update（settingsKey 变化 → 刷新控件选中态）
```

## 4. 状态（任务书 §5.6）

| 状态 | WeatherState | 界面表现 |
|---|---|---|
| 初始化中 | `phase="initializing"`, `snapshot=null` | 浮窗 `--°C 加载中`；Modal `加载中` |
| 数据加载中 | `phase="loading"`（可带上一份 snapshot） | 有旧快照则继续展示；否则同上 |
| 获取成功 | `phase="ready"`, `source="live"` | 真实数据 + 更新时间 |
| 获取失败 | `phase="error"`, `error=原因` | 有快照：降级展示并明确「缓存」；无快照：`天气暂不可用` |
| 数据暂不可用 | `phase="error"`, `snapshot=null`, `source="none"` | 浮窗 `--°C 天气暂不可用`；Modal 占位 + 提示 |
| 数据不完整 | `snapshot.missing.length > 0` | 缺失字段显示 `—`；主卡结论第二行「数据不完整，仅供参考。」；空气质量缺省「暂无数据」 |

`source`：`live` = 本次实时获取成功；`cache` = 展示的是缓存；`none` = 无数据。
`stale`：缓存超过 2 小时为 true（界面同样标「缓存」）。

## 5. 浮窗 ↔ 详情 Modal 的连接

```text
公告页 (webview.dom)
  #anno-weather-widget  ── click（AnnoElement.addEventListener）──▶ main.openDetail()
                                                                       │
                                        buildWeatherView(state) ───────┤
                                                                       ▼
                                             modal.open(view)  ──▶ anno.createModal（宿主外壳）
                                                                       │
                                     container: <style> + <div>.setInnerHTML(负责人 HTML)
                                                + 缓存句柄 + applyData(view)
                                                                       ▼
                                                                   modal.show()
```

- 只有一个入口：浮窗 click。挂载时订阅一次、清理时取消一次（不重复绑定）；重复点击只复用同一个
  Modal（`show()`），不重复 `createModal`、不重建内容。
- 用户通过宿主外壳关闭（关闭按钮 / 遮罩 / Escape）→ 宿主回调 `onClose` → 记录日志；
  再次点击浮窗仍是同一个 Modal。
- 数据变化（`service.subscribe`）→ 浮窗 `setInnerHTML` 更新；Modal 已打开时 `modal.update(view)`
  只改已缓存句柄的文字/属性（不重建 DOM）。未打开时不操作。
- 内容重建只在 `readyState.sessionId` 变化（reload / 导航）或首次打开时发生。
- 浮窗统一内容区 `.aw-stage` 依次展示 `[天气主体, 提醒1, 提醒2, …]`（提醒来自 `WeatherView.widgetHints`，
  本地判断、非官方预警）：无提醒时静态显示天气主体；有提醒时每 4.5s 在天气主体与提醒之间 fade 交替，
  多条提醒依次轮播，天气主体始终周期性恢复；只替换 root 内部 HTML，固定尺寸/根节点/click 监听不变；
  提醒集合不变的数据更新不重启定时器，`unmountWidget` / `releaseWidget` 清理定时器。

## 6. 生命周期

```text
initialize(anno)
  ├─（重复 initialize）先 teardown() 清上一轮
  ├─ 订阅 webview:page-ready / announcement-shell-ready / webview:reloaded（先订阅后检查）
  ├─ 创建 weather service → subscribe(onStateChange) → start()（读缓存 + 首次取数 + 定时器）
  └─ tryMount("init")：readyState.mountAllowed 为真才挂浮窗
webview:page-ready / announcement-shell-ready → tryMount(触发源)
  ├─ 未就绪 → 直接返回，等事件
  └─ 已就绪 → dom.getRoot → <style> + <div> → appendChild → click 订阅 → dom.querySelector 回读
webview:reloaded
  ├─ 丢弃浮窗引用（旧文档句柄已失效，不 remove）→ releaseWidget 停掉旧轮播定时器
  └─ modal.handlePageReload()（清 refs、open=false）；等下一轮就绪事件重挂
destroy()
  ├─ 退订主程序事件
  ├─ service.stop()（清自动刷新 + 重试定时器、清监听）
  ├─ modal.destroy()（宿主外壳移除）
  ├─ unmountWidget()（先 unsubscribe 再 remove 节点与 style）
  └─ 清挂载重试定时器、状态归零
```

## 7. UI 集成方式（负责人 HTML → Modal 内容容器）

负责人交付的是独立静态页（`ui/index.html` + `ui/styles.css` + `ui/assets/*`，749 宽画布）。
构建期 `scripts/build-ui-assets.js` 只做**机械转写**：

1. 从 `index.html` 抽出 `<svg class="svg-defs">`（天气图形符号）与 `<main class="weather-ui">`，
   包一层 `<div class="anno-weather-ui" id="anno-weather-ui">`；
2. `styles.css` 每个选择器加 `.anno-weather-ui` 前缀（`:root` / `html` / `body` → 作用域根），
   避免 `body{margin:0}`、`*{box-sizing}` 等污染公告页；
3. `@font-face` 的 `url("assets/...")` 换成 base64 data URL（字体内联进 CSS），
   字体族改名 `AnnoWeather Noto Sans SC` / `AnnoWeather Bootstrap Icons` 防冲突；
4. 追加少量**补充规则**（不改原样式）：
   - `.anno-weather-ui .bi::before { font-family: "AnnoWeather Bootstrap Icons" !important; }`
     （公告页自己的 Bootstrap Icons 规则会命中伪元素并覆盖字体）；
   - `@media` 断点对 `#anno-weather-ui-host` 做 `zoom` 缩放（小窗口下 749 画布放不进 Modal 内容区）；
   - 作用域根字体回退栈（补系统 Noto Sans SC 兜底）。

运行期：`container.createElement("style")` + `setTextContent(生成 CSS)`；
`container.createElement("div")` + `setInnerHTML(生成 HTML + 扩展 SVG 符号)`；
再用 `container.querySelector/All` 取句柄并写数据。负责人 HTML/CSS 的类名、结构、尺寸、配色和
视觉设计一处未改（`ui/` 源文件逐字节保留）。

### 7.1 详情分页（未来 / 趋势 / 空气 / 设置）

- 负责人交付的 `ui/` 只包含「今日」页；其余四页是插件侧**补充**的 DOM 与样式，
  全部放在 `src/ui/pages.ts`（`.awu-*` 前缀 + `.anno-weather-ui` 作用域），不改 `ui/` 源文件。
- 分页插入位置：`expandOwnerHtml()` 在负责人 HTML 的 `.footer-cap` 之前、页面主体滚动容器
  `.awu-scroll__inner` 内插入四个 `<section class="awu-page" data-page="…">`（与今日页四个
  section 同属一个纵向 flex 流）。
- 切换：`.tab` 按钮 click → `tab--active` / `aria-current` + 今日页四个 section 加 `.awu-hidden`
  + 对应 `.awu-page--visible`；两者总高相同（18px 上边距 + 696px = 714px），**只切 display**，
  不重建页面内容、面板尺寸不变（布局不跳动）。同时把宿主 Modal 标题同步为 `天气 · 今日/未来/趋势/空气/设置`，
  并把页面主体滚动位置复位到顶部（见 §7.2）。
- 导航文案：`tab--air` 的 span 运行时改为「空气」（只改文字，不改负责人 HTML）；五个标签宽度
  由补充 CSS 统一为 141px（原「空气质量」四字标签 176px 的回填）。
- 内容：
  - 未来：7 天列表（今天/明天/周X + 日期、天气图标、描述、降水概率、最低/最高）；
  - 趋势：逐小时温度（6 点折线）、每日最高/最低（7 天双线）、每日降水概率（柱状）；
    只画真实数据点，数据不足时给「暂无…」空状态，不伪造曲线；
  - 空气：AQI + 等级 + 首要污染物 + 6 项污染物浓度（PM2.5/PM10/O₃/NO₂/SO₂/CO）+ 6 段量表；
    缺失显示「—」，无数据给「暂无数据」；
  - 设置：天气更新间隔（10/30/60 分钟）、浮窗天气提醒（开/关）+ 当前位置/来源/更新时间/数据状态。
- 视觉沿用「今日」页：同一套配色（#fdfefe 卡片 / #eaeefa 边框 / #eef3fd 渐变块 / #142343 标题）、
  圆角（14 / 11）、阴影、字号字重与图标体系（Bootstrap Icons 字体 + 扩展 SVG 符号）。

### 7.2 详情 Modal 滚动布局（补充 Bug：上下滚动失效）

**根因（不是 `position: fixed` 本身）**：宿主 Modal 外壳的面板是固定 `height: 940px` +
`max-height: calc(100vh - 32px)` + `overflow: hidden`，内容槽 `[data-anno-modal-content]` 是
`flex: 1 1 auto; min-height: 0; overflow: auto; padding: 16px`。插件注入的
`#anno-weather-ui-host` / `.anno-weather-ui` 没有高度约束（`height: auto`），`.weather-ui` 是
固定 749px 宽、按内容自然高度（854px）的 `overflow: hidden` 画布——**高度链断在这一层**：

1. 窗口变矮时是**宿主内容槽**在滚动：`.topbar` 导航与底部信息条跟着内容一起滚出可视区；
2. `.weather-ui` 自身 `overflow: hidden`，画布内没有滚动容器，任何超过 854px 的内容都被裁掉、
   没有滚动出口（`.awu-page` 仍是固定 696px 高的 flex 盒子）；
3. 切换分页时滚动位置不复位（停在上一页的半截位置）。

**修复（不改负责人 `ui/`，不改宿主外壳）**：

- `src/ui/pages.ts` `expandOwnerHtml()`：在负责人 HTML 的 `</header>` 之后、`.footer-cap`
  之前包一层 `<div class="awu-scroll"><div class="awu-scroll__inner">…</div></div>`；
  导航 `.topbar` 与底部信息条留在滚动区之外。
- `src/ui/modal.ts` `MODAL_SCROLL_CSS`：补全高度链
  `内容槽 → #anno-weather-ui-host(height:100%) → .anno-weather-ui(100%) → .weather-ui(max-height:100%,
  min-height:0, flex: 0 1 auto)`；`.awu-scroll` 是唯一纵向滚动容器
  （`flex:1 1 auto; min-height:0; overflow-y:auto; overflow-x:hidden; overscroll-behavior:contain;
  touch-action:pan-y`）；`.awu-scroll__inner` 固定 749px 宽（8px 滚动条只占右侧 18px 外边距，
  不挤压画布、不出现横向滚动条）；用 CSS `order` 固定「导航 → 主体 → 底部」视觉顺序。
  内容不溢出时 `scrollHeight === clientHeight`，不出现滚动条；宿主内容槽不滚动 → 无双滚动条。
- `src/ui/modal.ts` `selectPage()`：切换分页时调用 `resetScroll()`——新建一个 `.awu-scroll`
  容器把同一内容包裹层搬进去（新容器 `scrollTop` 恒为 0；SDK v1 没有 scrollTop 读写接口，
  「摘除再挂回」依赖浏览器是否恰好在两次 IPC 之间完成布局，实测有竞态），再移除旧容器；
  页面节点 / 句柄 / 事件订阅全部保留，不重建内容 DOM。
- 验证：`scripts/devkit-e2e.js` 缩小视口到 768×541 后断言——唯一滚动容器是 `.awu-scroll`、
  宿主内容槽 `scrollHeight === clientHeight`（无双滚动条）、滚轮 / 触控板（deltaY=40）/ 触摸
  （touchMove）都能滚到底并回到顶部、滚轮事件 `defaultPrevented === false`（未被上层阻止）、
  导航与底部信息条保持可见且面板尺寸不变、五个分页切换后滚动位置归零；
  截图 `23–26-modal-scroll-*.png`。

## 8. 扩展点（后续协作者）

- 新增/替换数据来源：实现新的 `fetchWeather` 并保持 `WeatherSnapshot` 契约不变；
- 新增分析：在 `analysis.ts` 增加函数，`WeatherView` 增加字段即可；
- 新增 UI 字段：在 `modal.ts` 的 `collectRefs` / `applyData` 加一处映射；
- 变更公共契约（`types.ts`）需同步更新 `docs/weather-data-contract.md` 并通知 UI / 数据协作者。
