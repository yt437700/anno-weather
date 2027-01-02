# AGENTS.md — 开发与协作约定（Anno Weather）

本文件面向所有参与本仓库的人 / AI 编码工具。**动手前先读本文件。**

## 目录与事实来源

| 目录 / 文件 | 说明 |
|---|---|
| `workspace/anno-weather/` | **插件工程**（TypeScript 源码、构建脚本、测试、`ui/`、`sdk/index.d.ts`）。**只有这里放源码** |
| `workspace/anno-weather/src/**/*.ts` | 插件业务源码（唯一源码事实来源）：入口 `main.ts`、天气业务 `weather/*.ts`、界面 `ui/*.ts`（含 UI 数据绑定与事件处理） |
| `workspace/anno-weather/ui/` | 项目负责人提供的天气 UI（`index.html`、`styles.css`、`assets/*`）。**只读的事实来源**：不要手改、不要重新设计，改 UI 要先拿到负责人的新版交付 |
| `workspace/anno-weather/src/weather/` | 天气业务（数据获取/规范化/分析/状态机/缓存）。不依赖 UI |
| `workspace/anno-weather/src/ui/` | 界面（浮窗、详情 Modal、视图模型、图标）。只读 `WeatherState` / `WeatherView` |
| `workspace/anno-weather/src/main.ts` | 插件入口（生命周期、事件订阅、挂载调度） |
| `workspace/anno-weather/sdk/index.d.ts` | SDK 类型镜像（来自 SDK 的 `packages/anno-plugin-sdk/index.d.ts`）。**不要手改**，升级 SDK 时整份替换 |
| `workspace/anno-weather/scripts/` | Node 构建/验证**工具脚本**（JS，不进插件产物）：`build-plugin.js`、`build-ui-assets.js`、`devkit-e2e.js`、`build-guard-test.js` |
| `workspace/anno-weather/tests/` | Node 单元测试与假 AnnoAPI（JS 工具脚本；被测对象是编译产物） |
| `workspace/plugins/anno-weather/` | **编译产物目录**（DevKit 实际加载：`main.js` + `weather/*.js` + `ui/*.js`）。由 `npm run build` 生成，**不是源码**、不进 Git、不要手改；改源码后重新构建 |
| `.devkit/`（仓库根） | `npm run verify:devkit` 的隔离沙箱（SDK 运行时副本/日志/report），不进 Git |
| `README (1).md` / `docs/devkit-guide.md`（原 `agents.md`）/ `scripts/` / `data/` / `workspace/README.md` | 工作区内的 DevKit 开发包：**只读参考**（`workspace/plugins/` 与 `data/` 是 DevKit 允许的插件/数据目录） |
| `docs/` | 研究结论、架构、数据契约、开发链路、验证记录、截图 |
| `/data/projects/annoapp-electron/anno-elec` | 原程序与 SDK 源码（只读参考，API 的最终依据） |
| `/data/projects/dsh-workpace-…-dir/weather-ui/` | 负责人修改后的 HTML 原始交付（只读） |

## 源码语言规范（硬性）

1. **插件业务逻辑一律 TypeScript**：插件入口、天气业务、插件生命周期、UI 数据绑定与事件处理都用
   `.ts`（`src/main.ts`、`src/weather/*.ts`、`src/ui/*.ts`）。
2. **不保留与 TS 源码功能重复的手写 JS 业务文件**；`src/` 下不得有 `.js`。
3. **不在源码工程内生成/保留编译产物**：`tsconfig.json` 的 `outDir` 是独立产物目录
   `../../workspace/plugins/anno-weather`（DevKit 加载目录），不是 `dist/`。
4. **DevKit 必须加载独立编译产物目录**：原程序只加载 `<外部插件目录>/<插件ID>/main.js`
   （CommonJS，`require()`），不执行 `.ts`，也不读任何 manifest。不要手工复制/手改产物。
5. **编译失败立即停止**：`npm run build` 先清空产物目录再编译（`noEmitOnError`）；构建失败时
   产物目录为空，DevKit 扫描不到 `main.js`，不会误加载旧版本。`verify:devkit` 先构建，失败即退出。
6. **不盲目转换必要工具/资源**：Node 构建与测试脚本（`scripts/*.js`、`tests/**/*.js`）、负责人
   `ui/` 静态资源、`sdk/index.d.ts` 保持原形；它们不是插件业务源码，也不进插件产物。
7. **不得用 `any` / `@ts-ignore` / `@ts-nocheck` 绕过类型检查**（`strict: true`）。
8. **不提交编译产物**：`workspace/plugins/anno-weather/`、`.devkit/`、`src/ui/generated.ts`、
   `node_modules/`、`data/*`（保留 `data/README.md`）都不进 Git。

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
10. **所有 SDK API 以原程序实际实现为准**（`anno-elec/src/plugin-system/**` + `sdk/index.d.ts`）；
    文档与实现冲突时记录并修正文档，不得改原程序/SDK 开发包去迁就文档。

## 常用命令

```bash
cd workspace/anno-weather
npm install                  # 只装 typescript（devDependency；DevKit 的 tools/ 在当前离线环境缺失）
npm run typecheck            # tsc --noEmit（类型检查）
npm run build                # ui/ → src/ui/generated.ts → tsc → 独立产物目录 ../../workspace/plugins/anno-weather/
npm test                     # 单元测试（pretest 自动构建；core 18 + 插件生命周期 8）
npm run test:build-guard     # 编译失败守卫：失败后产物目录为空，不会误加载旧版本
npm run verify:devkit        # 先构建 → 真实 Electron 验证 + 截图（用 SDK 当前运行时 + DevKit 目录 data/、workspace/plugins/）
```

产物即加载目录：`npm run build` 直接输出到 `workspace/plugins/anno-weather/`（DevKit 的
`externalPluginsDir`），**不再需要手工 `cp`**。插件 `id` 是 `anno-weather`（目录名一致）；
`main.js` 依赖同目录的 `weather/`、`ui/` 模块（构建脚本会校验依赖闭包）。

开发链路与依据（源码位置、编译配置、产物组织、文档修正）见
[`docs/dev-workflow.md`](./docs/dev-workflow.md)。

## 改动检查清单

- 改 `ui/`（负责人交付）→ 重新 `npm run build`，并重跑 `npm run verify:devkit`、更新截图。
- 改 `src/weather/**` → 跑 `npm run typecheck` + `npm test`；确认 `docs/weather-data-contract.md` 仍然成立。
- 改 Modal / 浮窗 → 跑 `npm test` + `npm run verify:devkit`，确认 reload / destroy 仍清理干净。
- 改构建脚本 / tsconfig → 跑 `npm run typecheck`、`npm run build`、`npm run test:build-guard`、
  `npm run verify:devkit`，并确认源码工程里没有生成 JS / `dist/`。
- 任何“已完成”的结论都要有命令输出或截图作依据，不能只写代码就标 PASS。
