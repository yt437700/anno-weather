# 交付物与文件清单

## 1. 插件工程（`workspace/anno-weather/` — 唯一源码位置）

| 路径 | 说明 | 来源 |
|---|---|---|
| `package.json` / `package-lock.json` | 工程脚本（`typecheck` / `build` / `test` / `test:build-guard` / `verify:devkit`）与 typescript devDependency | 更新（本次） |
| `tsconfig.json` | `module: commonjs`、`types: []`、`@anno/plugin-sdk` 路径映射、独立 `outDir: ../../workspace/plugins/anno-weather`、`noEmitOnError` | 更新（本次） |
| `sdk/index.d.ts` | SDK 类型镜像（`anno-elec/packages/anno-plugin-sdk/index.d.ts`，未改） | 复制 |
| `ui/index.html`、`ui/styles.css`、`ui/assets/*` | 项目负责人提供的正式天气 UI（逐字节原样） | 复制自 `…/weather-ui/`，未改 |
| `src/main.ts` | 插件入口：生命周期、事件订阅、挂载/卸载调度、浮窗↔Modal 连接 | Base |
| `src/globals.d.ts` | 最小 Node / 定时器环境声明 | Base |
| `src/weather/types.ts` | 公共数据契约（WeatherSnapshot / WeatherState 等） | Base |
| `src/weather/codes.ts` | WMO 码/图标、蒲福风力、风向、中国 AQI 纯算法 | Base |
| `src/weather/client.ts` | Open-Meteo 请求与解析（`node:https`，缺失项登记）；`node:https` 最小结构类型（无 `any`） | Base + 本次类型收紧 |
| `src/weather/analysis.ts` | 天气分析（结论/提醒/详情文案） | Base |
| `src/weather/service.ts` | 状态机 + `anno.storage` 缓存 + 定时刷新 + 失败退避 | Base |
| `src/ui/view.ts` | `WeatherState` → `WeatherView`（全部展示文本） | Base |
| `src/ui/icons.ts` | 扩展天气 SVG 符号 + 浮窗小图标 | Base |
| `src/ui/widget.ts` | 主页面浮窗（挂载 / 更新 / 卸载；点击事件） | Base |
| `src/ui/modal.ts` | 详情 Modal（宿主 Modal + 负责人 HTML/CSS + 数据绑定） | Base |
| `src/ui/generated.ts` | 构建期生成的 TypeScript 中间模块（`ui/` → 作用域化 CSS/字体内联/HTML），gitignore | 生成（不进 Git） |
| `scripts/build-plugin.js` | **构建脚本**：清空产物目录 → `build-ui-assets` → `tsc --outDir <产物目录>` → 产物完整性校验 | 新增（本次） |
| `scripts/build-ui-assets.js` | `ui/` → `src/ui/generated.ts` 的机械转写脚本（Node 工具） | 原有 |
| `scripts/devkit-e2e.js` | 真实 Electron 验证 + 截图（先构建；沙箱移到仓库根 `.devkit/`；校验加载的是新产物） | 更新（本次） |
| `scripts/build-guard-test.js` | 编译失败守卫测试（失败时产物目录无 `main.js`，不会误加载旧版本） | 新增（本次） |
| `tests/weather-core.test.js`、`tests/weather-plugin.test.js`、`tests/helpers/fake-anno.js` | Node 单元测试与假 AnnoAPI（从独立产物目录加载编译产物） | 更新（路径，本次） |

## 2. 编译产物目录（`workspace/plugins/anno-weather/`）

- **DevKit 实际加载的目录**，由 `npm run build` 直接输出（不再手工复制），`gitignore`、**不进入 Git**。
- 内容：`main.js`、`weather/*.js`（5）、`ui/*.js`（5）——共 11 个 CommonJS 模块。
- 原程序没有插件 manifest（`external.ts` 只检查 `<插件ID>/main.js`）；负责人 `ui/` 静态资源已内联进
  `ui/generated.js`，无需复制外部静态文件。
- 旧的 `workspace/anno-weather/dist/`、`workspace/anno-weather/.devkit/` 已删除；旧提交里的
  `workspace/plugins/anno-weather/**` 已 `git rm --cached`，并加入 `.gitignore`。

## 3. 工作区内的 DevKit 开发包（原样保留，未改动）

`README (1).md`、`agents.md`、`scripts/*.sh|bat`、`data/README.md`、`workspace/README.md`、
`workspace/plugins/README.md`。

## 4. 文档（`docs/`）

| 文件 | 内容 |
|---|---|
| `dev-workflow.md` | **新增**：TypeScript 源码规范、独立编译产物、DevKit 加载链路、编译配置依据、文档缺陷与修正、已知问题 |
| `sdk-api-evidence.md` | 实际使用的 SDK API → 源码位置（file:line）；文档/类型与实现的差异；SDK 未提供能力的处理 |
| `sdk-research.md` | SDK 源码研究结论；参考材料可用性与环境事实；参考过的示例/指南 |
| `class-rain-notes.md` | class-rain 浮窗实现参考结论（借鉴 / 未借鉴） |
| `architecture.md` | 目录布局、模块结构、数据流、状态、浮窗↔Modal 连接、生命周期、UI 集成方式 |
| `weather-data-contract.md` | 天气数据公共契约与缺失策略 |
| `verification.md` | 构建与开发链路、单元测试、真实 Electron 验证与限制 |
| `verification-report.json` | E2E 31 项逐条结果（机器可读，`verify:devkit` 自动写出） |
| `screenshots/*.png` | 主页面浮窗 / 详情 Modal 真实运行截图 |

## 5. 仓库根文件

`README.md`、`AGENTS.md`、`CONTRIBUTING.md`、`.gitignore`（本次更新：忽略编译产物/沙箱）、
`LICENSE`（原有，未改）。
