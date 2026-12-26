# 验证记录（第一版 Base）

## 1. 单元测试（Node，无 Electron）

```bash
npm run build      # 生成 src/ui/generated.ts 并 tsc → dist/
npm test           # node tests/weather-core.test.js && node tests/weather-plugin.test.js
```

- `tests/weather-core.test.js`：**18/18 通过**
  - WMO 天气码 / 图形类别 / 蒲福风力 / 风向 / 中国 AQI 计算
  - 请求 URL 参数、完整预报解析、逐小时起点（当前小时起 6 个）、每日预报
  - 缺失字段 → `missing` 登记（不编造数值）、无效响应返回 null
  - `fetchWeather` 编排：预报失败整体失败；空气质量失败 → 预报仍可用 + `missing`
  - 分析：降水/大风/极端温度/空气质量提醒、兜底提醒、数据不完整说明
  - 视图：初始化中 / 失败无数据 / 成功 / 缓存 / 数据不完整
- `tests/weather-plugin.test.js`：**8/8 通过**（假 AnnoAPI + 假 DOM + mock `node:https`）
  - 未就绪不挂载；`webview:page-ready` + `announcement-shell-ready` 后挂载浮窗并渲染数据
  - 重复 `initialize` 不叠加订阅、不重复挂载（始终一个浮窗）
  - 点击浮窗 → `anno.createModal(781×940)` + 容器注入负责人 CSS/HTML + 数据绑定；
    重复点击复用同一 Modal（只 `show()`，不重复 `createModal`、不重建内容）
  - 状态变化热更新已打开 Modal 的文字（不重建 DOM）
  - 取数失败无缓存 → `天气暂不可用`；有缓存 → 降级展示并标注「缓存」
  - `webview:reloaded` 丢弃旧引用、下一轮就绪重挂（只绑一次 click）
  - `destroy` 清理：事件订阅归零、取消 click 订阅、移除节点与样式、销毁 Modal、卸载后不再挂载

## 2. 真实 Electron / DevKit 环境验证

```bash
npm run build
npm run verify:devkit     # = node scripts/devkit-e2e.js
```

**环境**：Linux 容器；Electron 22.3.27；纯 JS X server（`node_modules/x11`）2200×1080；
真实公告页（`https://static-ir4-in6.yt437700.top/...`）；真实 Open-Meteo HTTPS 请求。
运行时用的是 **SDK 仓库当前源码构建出来的 dev 渠道运行时**（`<SDK>/dist/main.js`，1.5.10041，
含 `anno.createModal`），按 DevKit 同款方式配置（`plugin-config.json` dev + externalPlugins、
私有 `devkit-config.json` 指向独立 `data/` 与 `plugins/` 目录、插件部署在
`plugins/anno-weather/{main.js,weather/,ui/}`）。

结果：**26 项全部通过，0 失败**（明细见 `docs/verification-report.json`，同名文件也在
`.devkit/artifacts/report.json`）。节选：

```text
ok   DevKit 运行时加载并初始化插件（plugin.init）
ok   主页面浮窗已挂载到公告页（position:fixed，唯一一个） size 125.8×34.0
ok   浮窗展示真实天气数据（温度 + 天气现象）：15°基本晴
ok   未污染公告页样式（body min-width=0px / background 未被负责人 CSS 改写）
ok   点击浮窗打开宿主 Modal（display=flex, title=天气 · 今日, 面板 736×910）
ok   Modal 内是负责人提供的 HTML（.weather-ui 已渲染、数值已填）
ok   未来 6 小时数据绑定：labels 现在/3时/4时/5时/6时/7时，temps 15°/15°/14°/14°/14°/13°
ok   更多详情 4 项：今天无明显降水（0%）/ 最高 15°，最低 13° / 东北风 4级，阵风 6级 / 优（AQI 44）
ok   主卡结论 / 提醒：天气偏冷，/降水可能性较小。· 体感 11° · 最高 15° · 最低 13° · 1 项（阵风可达 6 级）
ok   底部：数据来源：Open-Meteo / 更新时间：12月27日 02:42
ok   折线图按真实温度重算（6 点 cy = 148.00 .. 172.00）
ok   负责人字体生效（Noto Sans SC / Bootstrap Icons loaded）
ok   SVG 符号解析成功；画布在容器内不滚动（zoom 0.94）
ok   Bootstrap Icons 字形由 AnnoWeather 命名空间字体渲染
ok   点击宿主关闭按钮可关闭 Modal；再次点击复用同一 Modal
ok   公告页 reload 后重挂浮窗（新 session）；旧 Modal 外壳不残留；再点击可重建内容
ok   退出：plugin.destroy + “weather 插件已卸载”；SIGTERM 下 exitCode=0
ok   运行期间没有未处理的插件异常（anno-weather 的 warn/error 为 0 条）
```

### 截图（真实运行，非合成）

| 文件 | 内容 |
|---|---|
| `docs/screenshots/01-main-page-widget.png` | 主页面（公告页）+ 左上角天气浮窗（窗口全屏 880×1080 物理像素） |
| `docs/screenshots/01-main-page-widget-closeup.png` | 浮窗特写：图标 + `15°` + `基本晴` |
| `docs/screenshots/02-weather-modal.png` | 点击浮窗后的天气详情 Modal（整窗） |
| `docs/screenshots/02-weather-modal-panel.png` | Modal 面板特写（负责人 HTML 渲染 + 真实数据） |

### 与负责人 UI 设计的一致性

- 负责人 HTML 的顶栏/当前天气/提醒卡/未来 6 小时/更多详情/底部信息条全部保留，类名、尺寸、
  配色、字体、SVG 图形原样使用；`ui/` 下源文件逐字节未改。
- 数据驱动替换的只有「值」：温度/天气描述/体感·高低温/结论/提醒文案/6 小时标签·温度·图标/折线图
  路径与圆点/4 个详情文案/数据来源/更新时间。图标按天气码在负责人图形语言下切换（见 `src/ui/icons.ts`）。
- `数据来源：中国天气网` → `数据来源：Open-Meteo`（真实数据来源，不能写假的）。
- 负责人最新 `styles.css` 排版高度实测为 **749×854**（其 `deliverables/actual_weather_ui_749x800.png`
  是更早一版 CSS 的 749×800 截图；`ui/` 文件时间戳 04:23 晚于该截图 02:18）。本插件按**当前交付的 CSS**
  原样渲染（854 高），Modal 高度按此计算（940）。
- 窗口实测视口 768×942（物理 880×1080，DPR≈1.146）。宿主 Modal 的 `max-width: calc(100vw - 32px)`
  把面板夹到 736×910，749 宽画布放不下：插件侧用 CSS `@media` 断点 + `zoom: 0.94` 整体缩放画布
  （不改负责人 HTML 的任何尺寸），截图中无滚动条。

## 3. 未验证 / 已知限制（如实记录）

| 项 | 状态 | 原因 / 说明 |
|---|---|---|
| 预装的 DevKit 套件（`/data/projects/anno-plugin-devkit`，1.5.10034） | **未用它验证** | 该套件 SDK 为 1.1.0（无 `anno.createModal`）。本次验证用 SDK 仓库当前源码构建的 dev 运行时（同样走 devkit-config 的三道闸门）。若要在那个套件里运行本插件，需要先把套件运行时重新构建到含 Modal 的版本 |
| 真实教室分辨率（如 1920×1080 → 窗口 768 宽） | 已覆盖 | 视口 768×942 与 1920 屏的窗口宽度一致；CSS 断点覆盖 ≤812 / ≤760 / ≤700 / ≤640 |
| 「数据不完整 / 取数失败 / 缓存降级」在真实 Electron 里的界面 | **仅单元测试覆盖** | E2E 无法稳定阻断外网；已用假 AnnoAPI + mock https 覆盖状态机与视图文案 |
| 公告正文内容 | 沙箱里为空 | 沙箱 `schoolCode=weather-e2e`、`zone=zone1` 是测试值，公告页显示「未找到区间 zone1 的公告记录」；不影响浮窗/Modal |
| 负责人 HTML 的标签页（未来/趋势/空气质量/设置）、「查看完整预报」、4 个详情卡 | 保持静态 | 负责人交付说明明确「标签、展开箭头、详情卡仅保留静态视觉，未接入其他页面或数据」；Base 不擅自加页面 |
| 位置/城市设置 | 未实现 | 默认海口美兰区（与宿主内置天气插件一致）；「设置」页属于后续版本 |
| 预报数据只有 3 天 / 6 小时 | 设计如此 | 负责人 UI 只展示未来 6 小时与 4 个详情；接口已取 3 天留在 Snapshot 里备用 |
| 空气质量只算 PM2.5 / PM10 | 第一版范围 | 中国 AQI 的其余污染物（O3/NO2/SO2/CO）未接入，文档已注明 |
| 宿主 Modal 的标题栏/关闭按钮 | 宿主提供 | 负责人 UI 红框外内容明确未实现（Modal 外壳/标题栏/关闭按钮由宿主渲染） |
