# 常驻浮窗 UI 改造（统一内容区版本）

> 范围：只调整主页面常驻浮窗的内容布局、轮播实现、右上角定位与自适应宽度（`src/ui/widget.ts` 为主，沿用
> `src/ui/view.ts` 的浮窗描述 / 本地提示 / 缓存徽标字段与 `src/main.ts` 的轮播清理接线）。
> **未改**天气详情 Modal、天气数据层（`src/weather/**`）、负责人 `ui/` 静态资源、SDK / DevKit / 原程序。

## 1. 需求修正与最终布局

上一版理解成「天气主体固定第一行 + 提示第二行」，不符合需求；本版改为**统一内容区**：

```text
默认（天气主体）：        阴  11°C
有提醒时同一位置依次显示：  阴  11°C  →（fade）→  今天较冷  →（fade）→  今天有雨
                          →（fade）→  阴  11°C  … 循环
```

- 紧凑高度单卡片（`height: 64px`，上下 padding `8px`），**宽度按内容自适应**：
  `right: 14px; top: 12px; left: auto; width: max-content; max-width: min(240px, calc(100vw - 28px))`；
  内部只有一个居中的内容显示区 `.aw-stage`，**不上下两行**，不固定天气主体再加第二行提醒。
- 右上角定位：距右 `14px`、距顶 `12px`；`position: fixed` 保证页面尺寸变化后仍贴合右上角。
  若页面右上角存在已有可交互天气入口 `#cr-bar`（right 14 / top 30 / 240×68），浮窗自动顺延到其下方
  （`top: 110px`，窄屏 88px），保持右对齐与 12px 安全间距，不遮挡可点击区域。
- 宽度自适应：`width: max-content` 由当前内容驱动；`.aw-slide--sizer`（`visibility: hidden`）在
  同一网格内保留天气主体与全部提醒的测量宽度，使轮播时宽度取当前内容所需最大值、无明显横向跳动；
  设置 `max-width: 240px`（窄屏 `calc(100vw - 20px)`），异常长文本以省略号收尾，不换行、不撑开卡片。
- 天气主体：天气描述（1–2 个汉字，蓝色大字 32px `#3b82f6`）+ 温度（32px 深色 `#202124`）水平排列，
  居中显示；温度带 `°C`；描述与温度颜色明确区分。
- 提醒内容：与天气主体共用同一显示区、同一居中基准，不新增第二行、不横向滑动；内部水平排列
  `[提示图标] 提示文字`（图标 24px、文字 26px、垂直居中、gap 8px）：冷 = 蓝色雪花、热 = 橙色太阳、
  雨 = 蓝色云雨、风 = 中性灰风线（`prefers-reduced-motion` / 兜底信息图标同样支持）。
- 缓存态右上角保留 `缓存` 徽标；加载中 / 暂不可用使用紧凑字号在同一内容区展示。
- 保留原有点击行为：根节点 `#anno-weather-widget` 上仍只绑定一个 click 监听，点击打开原 Modal。

## 2. 内容序列与轮播条件

内容序列固定为：`[天气主体, 提醒1, 提醒2, …]`，所有内容共用同一个显示区域。

提示判断沿用现有数据（与上一版相同，纯本地启发式，不是官方预警）：

体感温度取 `apparentTemperature ?? temperature`（与 `analysis.ts` 体感分档一致）：

| 提醒 | 判据 |
|---|---|
| `今天较冷` | 体感温度 `< 12°C` |
| `今天较热` | 体感温度 `≥ 26°C` |
| `今天有雨` | 当天累计降水 `precipSum ≥ 0.1mm`，或当日 `precipProbabilityMax ≥ 50%`，或任一逐小时 `precipProbability ≥ 50%` / `precipMm > 0` |

轮播规则：

- 没有提醒：始终静态显示天气主体，不创建定时器；
- 只有 1 条提醒：天气主体 ↔ 该提醒 交替；
- 多条提醒：天气主体 → 提醒1 → 提醒2 → … → 天气主体，**默认天气主体始终周期性恢复显示**；
- 间隔 `WIDGET_CAROUSEL_INTERVAL_MS = 4500ms`。

## 3. 动画与实现

- 每次切换只替换 `#anno-weather-widget` 的 `innerHTML`（根节点、固定高度与右上角定位、click 监听不动）；
  当前内容区域仍是唯一的 `.aw-stage`，隐藏测量层保证轮播宽度稳定。
- fade：切换时同时渲染旧内容 `.aw-slide--leave` 与新内容 `.aw-slide--enter.aw-slide--visible`
  两层叠加（`grid-area: 1 / 1`），CSS 动画 `anno-weather-slide-out` / `anno-weather-slide-in`
  （280ms ease，opacity 1↔0）；静态态只渲染当前一条 `.aw-slide--visible`。
  `prefers-reduced-motion` 下关闭动画并直接显示新内容。
- 内容居中：`.aw-stage { display:grid; place-items:center }` + 各 slide `grid-area:1/1`，
  共用同一居中基准，避免视觉跳动；根节点 `width:max-content; max-width:240px` 自适应内容宽度。
- 生命周期：
  - 轮播定时器保存在 `mountWidget` 的运行时对象中（`WeakMap<WidgetHandles, WidgetRuntime>`），
    渲染操作串行队列化；
  - `updateWidget`：提醒集合（key）不变 → 不重启定时器、保留当前轮播位置；集合变化 → 回到天气主体
    并按是否有提醒启动/停止定时器；
  - `unmountWidget` / `destroy` → `releaseWidget` 清理定时器；
  - `webview:reloaded` → `main.ts` 调用 `releaseWidget` 停掉旧文档定时器，新会话重挂后只建一个新定时器；
  - 根节点 click 监听只在挂载时绑定一次，轮播 / 数据更新都不重建根节点，不重复监听或叠加定时器。

## 4. 验证结果

| 项目 | 结果 |
|---|---|
| `npm run typecheck` | 通过（exit 0） |
| `npm test` | weather-core **20/20**、weather-plugin **12/12** |
| `npm run test:build-guard` | 全部通过 |
| `npm run verify:devkit` | **49 项全部通过，0 失败**（真实 Electron + 真实 Open-Meteo 数据） |

新增 / 更新的单元测试：

- 内容序列轮播：初始只显示天气主体；tick1 → 今天较冷；tick2 → 今天有雨；tick3 → 恢复天气主体
  （并显示刷新后的温度）；提醒集合不变刷新不叠加定时器、保留当前位置；提醒变单条仍交替；
  无提醒停止定时器；
- 单条提醒在天气主体与提醒之间交替，天气主体周期性恢复；
- 页面 reload 停旧定时器、新挂载仅一个定时器、`destroy` 后归零；
- 既有 8 项插件生命周期测试与 20 项 core 测试保持通过。

真实 Electron E2E 新增 / 更新断言：

- 浮窗 `position: fixed`、唯一、位于页面右上角：`rightGap≈14px`、`left > viewport/2`；
  统一内容区 `.aw-stage` 只有一个；卡片高度 `64px`；
- 宽度按内容自适应（实测约 `170px`，不再固定 224）：`width = stageWidth + paddingX + 2px`，
  内容 `scrollWidth <= clientWidth` 不裁切；长文本夹具限制在 `240px` 内并省略号收尾；
- 不遮挡右上角已有交互卡片 `#cr-bar`（存在时顺延到其下方；当前运行环境无 `#cr-bar` 时不重叠）；
- 窗口缩放到 520 宽仍右贴（right gap 约 14px、位于右半区）；放大到 1024 宽仍右上角定位
  （截图 `13-main-page-widget-resized.png`）；两次视口切换后恢复原视口，后续 Modal 断言不受影响；
- 天气主体描述 32px 蓝色 `rgb(59,130,246)`、温度 32px 深色 `rgb(32,33,36)`、1–2 个汉字、
  `sameRow=true`（水平排列），上下 padding `8px`；
- 真实数据运行时：天气主体（`晴 14°C`）→ 轮播到提醒（`今天较冷`）→ 周期性恢复天气主体，
  切换前后卡片高度均 64px、右边缘固定、宽度自适应；提醒图标 24px、文字 26px、图标与文字 `sameRow=true`；
- UI 夹具（编译产物真实 `WIDGET_CSS` + `widgetHtml`）：天气主体 / 提醒较冷 / 提醒有雨 /
  提醒较热 / 提醒风大 / 缓存 / 不可用 / 加载中 / 长文本 / fade 中间帧，所有内容卡片高度均 64px、
  右边缘不变、宽度随内容自适应（≤240），
  冷/雨图标蓝、热图标橙、风图标灰，图标与文字水平居中；
- fade 中间帧两层动画名 `anno-weather-slide-out` / `anno-weather-slide-in`，暂停 80ms 时
  opacity 约 0.48 / 0.52；
- 真实鼠标点击仍打开原天气详情 Modal；reload 重挂、destroy 清理、运行期无 warn/error。

## 5. 实际运行截图

| 截图 | 内容 |
|---|---|
| `docs/screenshots/before-main-page-widget*.png` | 最初 Base 版本（保留） |
| `docs/screenshots/before-unified-main-page-widget*.png` | 上一版「两行」理解（保留对比） |
| `docs/screenshots/before-tune-*.png` | 本轮视觉微调前（224×100、上下留白偏大、无提醒图标） |
| `docs/screenshots/before-position-*.png` | 本轮定位/宽度调整前（左上角、固定宽 224） |
| `docs/screenshots/01-main-page-widget.png` / `-closeup.png` | 真实运行：统一内容区天气主体 `晴 14°C` |
| `docs/screenshots/01-main-page-widget-reminder.png` / `-closeup.png` | 真实运行：同一位置轮播提醒 `今天较冷` |
| `docs/screenshots/03-widget-weather-main.png` | 夹具：天气主体 `阴 11°C` |
| `docs/screenshots/04-widget-reminder-cold.png` | 夹具：提醒 `今天较冷` |
| `docs/screenshots/05-widget-reminder-rain.png` | 夹具：提醒 `今天有雨` |
| `docs/screenshots/06-widget-reminder-hot.png` | 夹具：提醒 `今天较热`（橙色太阳） |
| `docs/screenshots/07-widget-reminder-wind.png` | 夹具：提醒 `今天风大`（灰色风） |
| `docs/screenshots/08-widget-cache.png` | 夹具：缓存徽标 |
| `docs/screenshots/09-widget-unavailable.png` | 夹具：不可用（同一内容区） |
| `docs/screenshots/10-widget-loading.png` | 夹具：加载中（同一内容区） |
| `docs/screenshots/11-widget-carousel-fade.png` | 夹具：天气主体 → 提醒 fade 中间帧（80/280ms） |
| `docs/screenshots/12-widget-long-text.png` | 夹具：异常长文本（最大宽度 240、省略号收尾） |
| `docs/screenshots/13-main-page-widget-resized.png` | 窗口放大到 1024 宽后仍贴右上角（真实运行） |

## 6. 环境说明（验证脚本）

当前 SDK `dist/main.js` 内置了一份环境遗留的旧 `anno-weather`（`src/plugins/anno-weather` 的内置构建），
加载器会按 duplicate-id 拒绝同 ID 的外部产物。`scripts/devkit-e2e.js` 只在**隔离沙箱的运行时副本**
（`.devkit/dist/main.js`，gitignore）里清空内置插件注册表后再启动，从验证本次外部产物；
**SDK 仓库本身未改动**，日志中 `modulePath=anno-weather/main.js`。

## 7. 交付与提交

- 未提交 Git，等待人工验收。
- 修改文件清单见 `git status`；`ui/`、`src/weather/**`、Modal、SDK / DevKit / 原程序均未改。

## 8. 2026-12-31 尺寸规范定稿（固定 240×64）

> 变更：宽度由 `max-content`（内容自适应，实测约 170px）改为**定值 240px**；高度 64px 不变；
> 删除不再需要的 `.aw-slide--sizer` 隐藏测量层（宽不再由内容决定）；内容仍居中。
> 依据与跨尺寸实测见 `docs/20-2026-12-31-多尺寸实测与浮窗尺寸规范.md`。

| 项 | 规范值 | 出处（`src/ui/widget.ts`） |
|---|---|---|
| 宽 × 高 | **240 × 64** | `WIDGET_WIDTH = 240`、`WIDGET_HEIGHT = 64` |
| 定位 | `position: fixed; top: 12px; right: 14px; left: auto` | `WIDGET_CSS` |
| 右侧已有 `#cr-bar`（240×68） | 顺延 `top: 110px` | `body:has(#cr-bar) #anno-weather-widget` |
| 窄屏 ≤ 520px | `right: 10px`、`max-width: calc(100vw - 20px)`；有 `#cr-bar` 时 `top: 88px` | `@media (max-width: 520px)` |
| 极窄下的宽度上限 | `max-width: min(240px, calc(100vw - 28px))` | 根规则 |
| 外观 | 圆角 18px、`padding: 8px 16px`、1px 边框 | 根规则 |
| 长文本 | 单行、`text-overflow: ellipsis`、不撑开卡片 | `.aw-desc` / `.aw-reminder-text` |

- 与 `#cr-bar` 同宽（240）后，公告栏右上角两块的左右边缘对齐，不再随轮播内容宽度浮动。
- 测试：`tests/weather-plugin.test.js` 断言 `WIDGET_WIDTH/WIDGET_HEIGHT` 与上面各值；`weather-plugin` 15/15 通过。
