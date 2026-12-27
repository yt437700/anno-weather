# 交付物与文件清单

## 1. 插件工程（`workspace/anno-weather/`）

| 路径 | 说明 | 来源 |
|---|---|---|
| `package.json` / `package-lock.json` | 工程脚本（build / test / verify:devkit）与 typescript devDependency | 新增 |
| `tsconfig.json` | `module: commonjs`、`types: []`、`@anno/plugin-sdk` 路径映射 | 新增 |
| `sdk/index.d.ts` | SDK 类型镜像（`anno-elec/packages/anno-plugin-sdk/index.d.ts`，未改） | 复制 |
| `ui/index.html`、`ui/styles.css`、`ui/assets/*` | 项目负责人提供的正式天气 UI（逐字节原样） | 复制自 `…/weather-ui/`，未改 |
| `src/main.ts` | 插件入口：生命周期、事件订阅、挂载/卸载调度、浮窗↔Modal 连接 | 新增 |
| `src/globals.d.ts` | 最小 Node / 定时器环境声明 | 新增 |
| `src/weather/types.ts` | 公共数据契约（WeatherSnapshot / WeatherState 等） | 新增 |
| `src/weather/codes.ts` | WMO 码/图标、蒲福风力、风向、中国 AQI 纯算法 | 新增 |
| `src/weather/client.ts` | Open-Meteo 请求与解析（`node:https`，缺失项登记） | 新增 |
| `src/weather/analysis.ts` | 天气分析（结论/提醒/详情文案） | 新增 |
| `src/weather/service.ts` | 状态机 + `anno.storage` 缓存 + 定时刷新 + 失败退避 | 新增 |
| `src/ui/view.ts` | `WeatherState` → `WeatherView`（全部展示文本） | 新增 |
| `src/ui/icons.ts` | 扩展天气 SVG 符号 + 浮窗小图标 | 新增 |
| `src/ui/widget.ts` | 主页面浮窗（挂载 / 更新 / 卸载） | 新增 |
| `src/ui/modal.ts` | 详情 Modal（宿主 Modal + 负责人 HTML/CSS + 数据绑定） | 新增 |
| `src/ui/generated.ts` | 构建产物（`ui/` → 作用域化 CSS/字体内联/HTML），gitignore | 生成 |
| `scripts/build-ui-assets.js` | `ui/` → `src/ui/generated.ts` 的转换脚本 | 新增 |
| `scripts/devkit-e2e.js` | 真实 Electron 验证 + 截图（DevKit 目录 + SDK 当前运行时） | 新增 |
| `tests/weather-core.test.js`、`tests/weather-plugin.test.js`、`tests/helpers/fake-anno.js` | 单元测试与假 AnnoAPI | 新增 |

## 2. 部署产物（`workspace/plugins/anno-weather/`）

`main.js` + `weather/*.js` + `ui/*.js`（与 `workspace/anno-weather/dist/` 一致；DevKit 实际加载的目录）。

## 3. 工作区内的 DevKit 开发包（原样保留，未改动）

`README (1).md`、`agents.md`、`scripts/*.sh|bat`、`data/README.md`、`workspace/README.md`、
`workspace/plugins/README.md`。

## 4. 文档（`docs/`）

| 文件 | 内容 |
|---|---|
| `sdk-api-evidence.md` | 实际使用的 SDK API → 源码位置（file:line）；文档/类型与实现的差异；SDK 未提供能力的处理 |
| `sdk-research.md` | SDK 源码研究结论；参考材料可用性与环境事实；参考过的示例/指南 |
| `class-rain-notes.md` | class-rain 浮窗实现参考结论（借鉴 / 未借鉴） |
| `architecture.md` | 目录布局、模块结构、数据流、状态、浮窗↔Modal 连接、生命周期、UI 集成方式 |
| `weather-data-contract.md` | 天气数据公共契约与缺失策略 |
| `verification.md` | 构建、单元测试、真实 Electron 验证与限制 |
| `verification-report.json` | E2E 26 项逐条结果（机器可读） |
| `screenshots/*.png` | 主页面浮窗 / 详情 Modal 真实运行截图 |

## 5. 仓库根文件

`README.md`（追加“当前实现 / 目录 / 命令 / 文档索引”）、`AGENTS.md`、`CONTRIBUTING.md`、
`.gitignore`、`LICENSE`（原有，未改）。
