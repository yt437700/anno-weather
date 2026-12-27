# Anno Weather

A weather plugin for Anno.

---

为 Anno 提供天气信息展示与天气预报相关功能。

## Overview

Anno Weather 是一个面向 Anno 的天气插件项目。

项目采用 TypeScript 开发，使用 Anno Plugin SDK 提供的能力实现插件功能。

主要设计目标：

- 简洁：提供必要的天气信息，避免无关装饰和复杂交互。
- 可维护：保持清晰的模块划分和代码结构。
- 可扩展：天气数据、分析算法与 UI 相互独立，方便后续协作开发。

## Features

当前规划的基础功能：

- 主页面天气浮窗。
- 点击浮窗打开天气详情 Modal。
- 天气数据展示。
- 天气预报及相关分析。
- 天气数据异常和不可用状态处理。

具体功能以实际代码实现为准。

## Technology

- TypeScript
- Anno Plugin SDK
- HTML / CSS
- Bootstrap Icons

## Project Status

`**Development**`

项目目前处于第一版 Base 开发阶段。

功能、接口和内部结构可能随着开发逐步调整。

尚未正式实现或验证的功能，不应视为已经可用。

## 当前实现（第一版 Base）

| 项 | 值 |
|---|---|
| 插件 ID / 版本 | `anno-weather` / `0.1.0` |
| 入口 | `workspace/anno-weather/src/main.ts`（编译产物 `dist/main.js` → 部署到 `workspace/plugins/anno-weather/`） |
| 主页面浮窗 | 公告页左上角轻量固定条（图标 + 温度 + 天气现象），点击打开详情 |
| 天气详情 Modal | `anno.createModal()` 宿主 Modal + 负责人提供的 `ui/` HTML/CSS |
| 数据来源 | Open-Meteo（预报 + 空气质量）；缓存走 `anno.storage`，日志走 `anno.logger` |
| 状态处理 | 初始化中 / 加载中 / 成功 / 失败 / 数据暂不可用 / 数据不完整 / 缓存降级 |

目录：

- `workspace/anno-weather/` — 插件 TypeScript 工程（`src/`、`ui/`、`tests/`、`scripts/`）
- `workspace/plugins/anno-weather/` — 部署产物（DevKit 加载的插件目录）
- `README (1).md` / `agents.md` / `scripts/` / `data/` / `workspace/` — 工作区内的 DevKit 开发包（只读参考）

文档：

- [`docs/sdk-api-evidence.md`](./docs/sdk-api-evidence.md) — 实际使用的 SDK API → 源代码位置 / 差异记录
- [`docs/sdk-research.md`](./docs/sdk-research.md) — SDK 源码研究结论
- [`docs/class-rain-notes.md`](./docs/class-rain-notes.md) — class-rain 浮窗实现参考结论
- [`docs/architecture.md`](./docs/architecture.md) — 模块结构、数据流、浮窗↔Modal 连接、生命周期
- [`docs/weather-data-contract.md`](./docs/weather-data-contract.md) — 天气数据公共契约
- [`docs/verification.md`](./docs/verification.md) — 测试与真实运行验证记录（含截图）
- [`docs/deliverables.md`](./docs/deliverables.md) — 交付物与文件清单

## Development

本项目基于 Anno Plugin SDK 开发。

开始开发前，请先确认：

1. 当前 Anno Plugin SDK 版本及其 API。
2. 当前项目的依赖和构建配置。
3. 项目中的开发文档及代码规范。

插件数据持久化和日志记录应优先使用 SDK 提供的能力：

- "anno.storage"
- "anno.logger"

不要绕过 SDK 权限边界直接操作宿主运行环境。

具体构建和运行方式以仓库内的开发配置及文档为准。

```bash
cd workspace/anno-weather
npm install        # 只装 typescript（devDependency）
npm run build      # ui/ → src/ui/generated.ts + tsc → dist/
npm test           # 单元测试
npm run verify:devkit   # 真实 Electron（DevKit 目录 + SDK 当前运行时）验证 + 截图
```

开发约束与部署方式见 [`AGENTS.md`](./AGENTS.md)。

## Contributing

欢迎对项目进行改进和协作开发。

参与前请阅读：

- "CONTRIBUTING.md" (./CONTRIBUTING.md)
- "AGENTS.md" (./AGENTS.md)

协作时请注意：

- 尊重已有代码和人工修改。
- 不要擅自改变已经确认的公共数据契约。
- 避免不必要的架构复杂化。
- UI 修改应提供实际运行截图。
- 不得将未经验证的功能标记为已完成。

## License

This project is licensed under the "MIT License" (./LICENSE).

Copyright (c) 2026 yt437700