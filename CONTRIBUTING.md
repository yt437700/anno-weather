# Contributing — Anno Weather

欢迎参与 Anno Weather 的开发。开始前请先读 [`AGENTS.md`](./AGENTS.md) 与
[`docs/architecture.md`](./docs/architecture.md)；TypeScript 源码 / 编译产物 / DevKit 加载链路见
[`docs/dev-workflow.md`](./docs/dev-workflow.md)。

## 参与前

1. 阅读 `AGENTS.md`（硬性约束、命令、改动清单）。
2. 了解结构（`workspace/anno-weather/`）：`src/weather/*`（业务，不含 UI）、`src/ui/*`（界面）、`src/main.ts`（生命周期）。
   插件业务源码**一律 TypeScript**（`.ts`）；`scripts/*.js`、`tests/**/*.js` 是 Node 工具脚本；
   `workspace/plugins/anno-weather/` 是编译产物目录（DevKit 加载），不是源码。
3. 了解公共数据契约：`workspace/anno-weather/src/weather/types.ts` + [`docs/weather-data-contract.md`](./docs/weather-data-contract.md)。
4. UI 的事实来源是 `workspace/anno-weather/ui/`（项目负责人交付）。**不要**在 `src/ui/*` 里另起一套页面或改设计；
   需要改 UI 请先拿到负责人的新版 `ui/` 交付，再重新 `npm run build`。

## 开发流程

```bash
cd workspace/anno-weather
npm install
npm run typecheck           # tsc --noEmit
npm run build               # tsc → 独立产物目录 ../../workspace/plugins/anno-weather/
npm test                    # 单元测试（pretest 自动构建）
npm run test:build-guard    # 编译失败不留旧产物
npm run verify:devkit       # 真实 Electron 验证（需要 SDK 当前运行时 + Electron + 能连外网）
```

- 改动要走小步提交；提交信息说明「改了什么 / 为什么」。
- 不提交构建产物与本地杂物：`workspace/plugins/anno-weather/`（DevKit 加载的编译产物）、`.devkit/`、
  `src/ui/generated.ts`、`node_modules/`、`data/*`。编译产物一律由 `npm run build` 生成，不进 Git。
- 不在源码工程内生成 JS：不要新增 `dist/`，不要在 `src/` 放 `.js`；编译产物只写到独立产物目录。
- 编译失败时不要绕过去继续验证（`npm run build` / `verify:devkit` 会清空产物目录并停止）。
- 不要修改 SDK（`/data/projects/annoapp-electron/anno-elec`）、不要碰 `app.asar`。

## 协作约定

- 尊重已有代码和人工修改；不要用整文件重写覆盖别人的工作。
- 公共数据契约的字段/语义变更需先评审，并同步 `docs/weather-data-contract.md`。
- 避免为简单功能引入复杂架构、动画或第三方依赖。
- 涉及 UI 的改动要提供实际运行截图（`docs/screenshots/`）。
- 未经验证的功能不得在文档 / 代码注释里写成已完成。

## 需要外部依赖时

如果某个功能依赖尚未提供的数据接口或分析算法：

- 明确记录依赖（字段、来源、负责人），不要把临时数据或演示数据伪装成真实数据；
- 界面按「数据不完整 / 暂不可用」如实显示，并在 `docs/` 里写明缺口。

## 许可证

提交即表示同意以本仓库的 MIT License 发布。
