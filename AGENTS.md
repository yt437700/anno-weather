# AGENTS.md — 开发与协作约定（Anno Weather）

本文件面向所有参与本仓库的人 / AI 编码工具。**动手前先读本文件。**

## 目录与事实来源

| 目录 / 文件 | 说明 |
|---|---|
| `workspace/anno-weather/` | **插件工程**（TypeScript 源码、构建脚本、测试、`ui/`、`sdk/index.d.ts`） |
| `workspace/anno-weather/ui/` | 项目负责人提供的天气 UI（`index.html`、`styles.css`、`assets/*`）。**只读的事实来源**：不要手改、不要重新设计，改 UI 要先拿到负责人的新版交付 |
| `workspace/anno-weather/src/weather/` | 天气业务（数据获取/规范化/分析/状态机/缓存）。不依赖 UI |
| `workspace/anno-weather/src/ui/` | 界面（浮窗、详情 Modal、视图模型、图标）。只读 `WeatherState` / `WeatherView` |
| `workspace/anno-weather/src/main.ts` | 插件入口（生命周期、事件订阅、挂载调度） |
| `workspace/anno-weather/sdk/index.d.ts` | SDK 类型镜像（来自 SDK 的 `packages/anno-plugin-sdk/index.d.ts`）。**不要手改**，升级 SDK 时整份替换 |
| `workspace/plugins/anno-weather/` | 部署产物（DevKit 实际加载的插件目录：`main.js` + `weather/` + `ui/`） |
| `README (1).md` / `agents.md` / `scripts/` / `data/` / `workspace/README.md` | 工作区内的 DevKit 开发包：**只读参考**（`workspace/plugins/` 与 `data/` 是 DevKit 允许的插件/数据目录） |
| `docs/` | 研究结论、架构、数据契约、验证记录、截图 |
| `/data/projects/annoapp-electron/anno-elec` | 原程序与 SDK 源码（只读参考，API 的最终依据） |
| `/data/projects/dsh-workpace-…-dir/weather-ui/` | 负责人修改后的 HTML 原始交付（只读） |

## 硬性约束

1. **SDK / DevKit / 原程序只读**：不得修改 SDK 仓库、DevKit 套件、class-rain、负责人 HTML；
   不得修改/重新打包 `app.asar`；不得用 `require("electron")`、`fs` 绕过 SDK 权限边界
   （`node:https` 取数是 SDK 无网络 API 下的既定做法，除此之外不要扩）。
2. **只 `import type`**：`import type { AnnoAPI } from "@anno/plugin-sdk"`。SDK 没有运行时代码，
   运行期 `require("@anno/plugin-sdk")` 会失败。
3. **插件产物是 CommonJS**（`tsconfig.json` 的 `module: commonjs`），入口默认导出插件对象。
4. **不要用 `AnnoElement.querySelector/querySelectorAll`**（SDK v1 缺陷，恒返回 null/[]）；
   用 `dom.querySelector` 或 Modal 的 `container.querySelector(All)`。
5. **DOM 操作前看 `readyState.mountAllowed`**（两层就绪 + 同一 pageGeneration）；不要只凭
   `webview:page-ready` 就挂载。`app:ready` 永远收不到，不要依赖。
6. **不要用 `container.html()` 注入负责人 HTML**：清洗白名单会删掉 `<svg>` / `<style>` / `<link>`。
   用 `container.createElement("style"/"div")` + `setInnerHTML` + `appendChild`（详见
   `docs/architecture.md` §7）。
7. **公共数据契约**（`src/weather/types.ts` + `docs/weather-data-contract.md`）不得擅自改结构。
8. **不得伪造数据**：字段缺失 → `null` + `missing`，界面显示 `—`；失败/缓存状态必须如实标注。
9. **保留人工修改**：不要整体重写文件覆盖已有工作；冲突时先分析再用最小改动处理。
10. **不提交**构建与本地杂物：`node_modules/`、`dist/`、`.devkit/`、`src/ui/generated.ts`、`data/*`（保留 `data/README.md`）。

## 常用命令

```bash
cd workspace/anno-weather
npm install                 # 只装 typescript（devDependency；DevKit 的 tools/ 在当前离线环境缺失）
npm run build               # scripts/build-ui-assets.js（ui/ → src/ui/generated.ts）+ tsc → dist/
npm test                    # 单元测试（core + 插件生命周期）
npm run verify:devkit       # 真实 Electron 验证 + 截图（用 SDK 当前运行时 + DevKit 目录 data/、workspace/plugins/）
```

部署（`verify:devkit` 会自动做一次；手工等价命令）：

```bash
cd workspace/anno-weather
rm -rf ../plugins/anno-weather && mkdir -p ../plugins/anno-weather
cp -r dist/* ../plugins/anno-weather/
```

插件 `id` 是 `anno-weather`（目录名一致）；`main.js` 依赖同目录的 `weather/`、`ui/` 模块。

## 改动检查清单

- 改 `ui/`（负责人交付）→ 重新 `npm run build`，并重跑 `npm run verify:devkit`、更新截图。
- 改 `src/weather/**` → 跑 `npm test`；确认 `docs/weather-data-contract.md` 仍然成立。
- 改 Modal / 浮窗 → 跑 `npm test` + `npm run verify:devkit`，确认 reload / destroy 仍清理干净。
- 任何“已完成”的结论都要有命令输出或截图作依据，不能只写代码就标 PASS。
