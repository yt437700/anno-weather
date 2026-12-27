# Contributing — Anno Weather

欢迎参与 Anno Weather 的开发。开始前请先读 [`AGENTS.md`](./AGENTS.md) 与
[`docs/architecture.md`](./docs/architecture.md)。

## 参与前

1. 阅读 `AGENTS.md`（硬性约束、命令、改动清单）。
2. 了解结构（`workspace/anno-weather/`）：`src/weather/*`（业务，不含 UI）、`src/ui/*`（界面）、`src/main.ts`（生命周期）。
3. 了解公共数据契约：`workspace/anno-weather/src/weather/types.ts` + [`docs/weather-data-contract.md`](./docs/weather-data-contract.md)。
4. UI 的事实来源是 `workspace/anno-weather/ui/`（项目负责人交付）。**不要**在 `src/ui/*` 里另起一套页面或改设计；
   需要改 UI 请先拿到负责人的新版 `ui/` 交付，再重新 `npm run build`。

## 开发流程

```bash
cd workspace/anno-weather
npm install
npm run build
npm test
npm run verify:devkit       # 真实 Electron 验证（需要 SDK 当前运行时 + Electron + 能连外网）
```

- 改动要走小步提交；提交信息说明「改了什么 / 为什么」。
- 不提交构建与本地杂物（`dist/`、`src/ui/generated.ts`、`.devkit/`、`node_modules/`、`data/*`）；
  `workspace/plugins/anno-weather/` 是 DevKit 加载的部署产物，随插件版本一起更新。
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
