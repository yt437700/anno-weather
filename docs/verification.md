# 验证记录（第一版 Base + TypeScript 开发链路修正）

> 所有命令都在 `workspace/anno-weather/` 下执行（`npm install` 只装 typescript devDependency）。
> E2E 在启动前会删除本插件的存储文件（`data/plugin-data/anno-weather.json`），使验证从冷启动开始；
> 等的是「本次实时取数成功」后的实时态，截图不展示缓存态。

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
- 产物即 DevKit 加载目录：`workspace/plugins/anno-weather/{main.js, weather/*.js, ui/*.js}`（11 个文件）。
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

- `tests/weather-core.test.js`：**18/18 通过** — WMO 码/图标、蒲福风力、风向、中国 AQI（PM2.5/PM10）、
  URL 参数、完整/不完整预报解析（`missing` 登记，不编造）、`fetchWeather` 编排（预报失败整体失败、
  空气质量失败只标 missing）、分析（降水/大风/极温/空气质量提醒、兜底、数据不完整）、视图状态。
- `tests/weather-plugin.test.js`：**8/8 通过**（假 AnnoAPI + 假 DOM + mock `node:https`）— 未就绪不挂载、
  就绪后挂载并渲染、重复 `initialize` 去重、点击打开 Modal（781×940，容器注入 CSS/HTML、数据绑定）、
  重复点击复用同一 Modal、状态热更新不重建 DOM、失败无缓存/有缓存降级、reload 重挂、destroy 清理。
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

结果：**31 项全部通过，0 失败**（明细 `docs/verification-report.json`）。节选：

```text
ok   插件构建成功（tsc → 独立产物目录）：workspace/plugins/anno-weather
ok   源码工程无 JS 业务源码 / 无工程内构建产物（src/*.js、dist/、.devkit/）
ok   产物目录在源码工程之外（独立产物目录，DevKit 加载目录）
ok   编译产物完整（入口 main.js + 全部模块；无 .ts 源码）：11 个文件
ok   DevKit 运行时加载并初始化插件（plugin.init）
ok   DevKit 实际加载的是独立产物目录的新编译产物（modulePath=anno-weather/main.js，构建后初始化）
ok   主页面浮窗已挂载到公告页（position:fixed，唯一一个） 101.8×34.0
ok   浮窗展示实时天气数据（温度 + 天气现象，非缓存）：15°晴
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
| 编译产物全在独立目录 | `npm run build`：11 个产物文件全在 `workspace/plugins/anno-weather/` | 通过 |
| 产物完整（依赖闭包 / 无类型泄漏 / 内联资源） | `scripts/build-plugin.js` 校验 | 通过（5 个字体 data URL、HTML/CSS 标记齐全） |
| `any` / `@ts-ignore` / `@ts-nocheck` | `grep -rn -E "\bany\b\|@ts-ignore\|@ts-nocheck" src` | 0 处（仅注释提到） |
| 编译失败守卫 | `npm run test:build-guard` | 6/6 通过：失败时 exit 1、产物目录无 `main.js`；恢复后重新成功 |
| 编译失败时 verify 停止 | 临时注入类型错误后 `node scripts/devkit-e2e.js` | exit 2；未启动 Electron；日志「tsc 编译失败；已清空产物目录，不会使用旧产物验证」；随后恢复源码重新构建成功 |

### 截图（真实运行）

| 文件 | 内容 |
|---|---|
| `docs/screenshots/01-main-page-widget.png` | 主页面（公告页）+ 左上角天气浮窗（整窗 880×1080 物理像素） |
| `docs/screenshots/01-main-page-widget-closeup.png` | 浮窗特写：图标 + `15°` + `晴` |
| `docs/screenshots/02-weather-modal.png` | 点击浮窗后的天气详情 Modal（整窗） |
| `docs/screenshots/02-weather-modal-panel.png` | Modal 面板特写（负责人 HTML + 真实数据） |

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
| 负责人 HTML 的标签页（未来/趋势/空气质量/设置）、「查看完整预报」、4 个详情卡 | 保持静态 | 负责人交付说明明确这些仅保留静态视觉、未接入页面/数据；Base 不擅自加页面 |
| 位置/城市设置、空气质量污染物扩展（O3/NO2/SO2/CO） | 未实现 | 默认海口美兰区；AQI 仅由 PM2.5/PM10 计算（契约已注明） |
| 宿主 Modal 外壳（标题栏/关闭按钮/遮罩） | 宿主提供 | 负责人 UI 红框外内容明确未实现，由 `anno.createModal` 外壳承担 |
| 完整 DevKit 套件运行时直接加载本产物 | **未验证** | 工作区 DevKit 缺 runtime；`verify:devkit` 使用 SDK 源码构建的 dev 运行时 + 等价 `devkit-config.json`（同一加载路径 `workspace/plugins/anno-weather/main.js`） |
