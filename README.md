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