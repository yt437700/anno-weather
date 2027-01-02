# Anno Weather

A weather plugin for Anno.

---

为 Anno 提供天气信息展示与天气预报相关功能。

**开发交接**　先读 [维护者约束](HANDOFF.md) 和 [本阶段交接与审核清单](docs/34-development-handoff.md)。在 `workspace/anno-weather/` 运行 `npm ci`、`npm run build`，离线预览使用 `npm run preview:glass`。真实 Runtime 验收仍待完成。

## Overview

Anno Weather 是一个面向 Anno 的天气插件项目。

项目采用 TypeScript 开发，使用 Anno Plugin SDK 提供的能力实现插件功能。

主要设计目标：

- 简洁：提供必要的天气信息，避免无关装饰和复杂交互。
- 可维护：保持清晰的模块划分和代码结构。
- 可扩展：天气数据、分析算法与 UI 相互独立，方便后续协作开发。

## Features

当前开发版功能：

- 主页面天气浮窗。
- 点击浮窗打开天气详情 Modal。
- 天气数据展示。
- 未来六小时降水、七日预报、气温趋势、空气质量与气象预警。
- 设置页提供刷新间隔、浮窗提醒开关和「关于」入口。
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
| 入口 | `workspace/anno-weather/src/main.ts`（tsc 编译产物 → 独立产物目录 `workspace/plugins/anno-weather/main.js`，DevKit 直接加载） |
| 主页面浮窗 | 公告页右上角单卡片（宽度随内容自适应）：统一内容区交替显示天气主体（蓝色大字描述 + 温度）与本地提醒（fade 轮播），点击打开详情 |
| 天气详情 Modal | `anno.createModal()` 宿主 Modal + 负责人提供的 `ui/` HTML/CSS；五个分页：今日 / 未来 / 趋势 / 空气 / 设置（分页结构在 `src/ui/pages.ts`，不改 `ui/`）；导航与底部固定，页面主体 `.awu-scroll` 独立纵向滚动（滚轮/触控板/触摸，切换分页回顶部） |
| 数据来源 | Open-Meteo（预报 + 空气质量）、和风预警（可选直连，默认公共镜像）；缓存走 `anno.storage`，日志走 `anno.logger` |
| 设置 | 天气更新间隔（10/30/60 分钟）与浮窗天气提醒开关；`anno.storage` 键 `weather.settings.v1` 持久化 |
| 状态处理 | 初始化中 / 加载中 / 成功 / 失败 / 数据暂不可用 / 数据不完整 / 缓存降级 |

目录：

- `workspace/anno-weather/` — 插件 TypeScript 工程（`src/`、`ui/`、`tests/`、`scripts/`，**唯一源码位置**）
- `workspace/plugins/anno-weather/` — 编译产物目录（DevKit 实际加载；`npm run build` 生成，不进 Git）
- `.devkit/` — `verify:devkit` 的隔离沙箱（运行时副本 / 日志 / report，不进 Git）
- `README (1).md` / `docs/devkit-guide.md`（原 `agents.md`）/ `scripts/` / `data/` / `workspace/` — 工作区内的 DevKit 开发包（只读参考）

文档：

- [`docs/sdk-api-evidence.md`](./docs/sdk-api-evidence.md) — 实际使用的 SDK API → 源代码位置 / 差异记录
- [`docs/sdk-research.md`](./docs/sdk-research.md) — SDK 源码研究结论
- [`docs/class-rain-notes.md`](./docs/class-rain-notes.md) — class-rain 浮窗实现参考结论
- [`docs/architecture.md`](./docs/architecture.md) — 模块结构、数据流、浮窗↔Modal 连接、生命周期
- [`docs/dev-workflow.md`](./docs/dev-workflow.md) — TypeScript 源码规范、独立编译产物、DevKit 加载链路与文档修正
- [`docs/weather-data-contract.md`](./docs/weather-data-contract.md) — 天气数据公共契约
- [`docs/widget-redesign.md`](./docs/widget-redesign.md) — 常驻浮窗 UI 改造（布局、轮播条件与实现、截图）
- [`docs/verification.md`](./docs/verification.md) — 历史验证记录（当前版本验收见本阶段交接）
- [`docs/deliverables.md`](./docs/deliverables.md) — 交付物与文件清单
- [`docs/archive/README.md`](./docs/archive/README.md) — 历史设计、旧交接和一次性沟通文档归档索引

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

开发编译链路（**业务源码一律 TypeScript；不在源码目录生成 JS；产物输出到独立的 DevKit 加载目录**）：

```text
workspace/anno-weather/src/**/*.ts
        ↓ tsc（outDir = 独立产物目录，noEmitOnError）
workspace/plugins/anno-weather/        ← DevKit 实际加载（main.js + weather/*.js + ui/*.js）
        ↓
Anno DevKit 运行时扫描 `<externalPluginsDir>/<插件ID>/main.js` 并 require 加载
```

```bash
cd workspace/anno-weather
npm install        # 只装 typescript（devDependency）
npm run typecheck  # tsc --noEmit
npm run build      # ui/ → src/ui/generated.ts → tsc → workspace/plugins/anno-weather/
npm test           # 单元测试（pretest 自动构建）
npm run test:build-guard   # 编译失败时不会留下旧产物
npm run verify:devkit      # 先构建 → 真实 Electron（DevKit 目录 + SDK 当前运行时）验证 + 截图
```

** 考虑到安全和历史问题，此仓库不含运行程序，需要另外下载 **


AI开发约束与部署方式见 [`AGENTS.md`](./AGENTS.md)。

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

`本项目广泛使用了AI进行开发，部分功能可能存在潜在问题，若发现了问题，欢迎开 **issue** 反馈问题`

## 项目说明

本项目最初并不是以开发一个完整、标准化的天气插件为唯一目标而创建的。

项目的主要目的包括：

1. **SDK API 能力探索**：探索当前 SDK 已提供的 API，了解其实际能力、使用方式和适用范围。
2. **SDK API 验证与检测**：通过实际开发场景检验 SDK API 的可用性、稳定性及行为表现，发现文档与实际实现之间可能存在的差异。
3. **天气功能实现**：在上述探索和验证过程中，顺便实现一套具有实际使用价值的天气功能。

### 关于仓库结构与代码规范

由于项目具有上述探索性质，仓库中可能存在一些尚未完全遵循常规工程结构或代码组织规范的内容，例如：

- 部分目录和文件的组织方式可能是探索过程中逐步形成的。
- 部分代码可能主要用于验证 SDK API 的具体行为，而非作为最终功能实现。
- 某些构建产物、测试文件或临时性实现可能尚未完全整理。
- 部分实现可能反映了当前 SDK 的限制或特殊行为，不一定代表推荐的常规开发方式。

因此，**请不要默认仓库中现有的所有代码、目录结构和构建产物都代表推荐的插件开发规范。**

在参与开发时，应优先关注代码的实际用途、SDK API 的真实行为以及项目当前的维护要求，而不是机械地沿用仓库中已有的所有组织方式。

### 项目后续维护方向

随着项目逐步完善，我们希望在保留 SDK API 探索和验证价值的同时，逐步改善实际功能代码的可维护性。

后续开发应尽量遵循：

- 清晰、合理的代码与目录组织。
- 易于理解和维护的实现方式。
- 尽可能使用 SDK 正式提供的 API。
- 避免不必要的依赖和复杂抽象。
- 区分实际功能实现、API 验证代码和临时实验性内容。

对于新编写的代码，应尽量遵循项目当前约定的规范，而不是因为历史代码存在不规范之处就继续复制这些做法。

## License

This project is licensed under the "MIT License" (./LICENSE).

Copyright (c) 2026 yt437700
