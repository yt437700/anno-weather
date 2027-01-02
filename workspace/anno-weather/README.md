# Anno Weather 插件工程（`workspace/anno-weather/`）

这是 Anno Weather 插件的 **TypeScript 源码工程**（唯一源码位置）。完整开发约定见仓库根
[`AGENTS.md`](../../AGENTS.md)，开发链路与依据见 [`docs/dev-workflow.md`](../../docs/dev-workflow.md)。

## 源码语言与产物约束

- **业务源码一律 TypeScript**：插件入口 `src/main.ts`、天气业务 `src/weather/*.ts`、界面与事件
  `src/ui/*.ts`。不在 `src/` 放 `.js`，不保留与 TS 重复的手写 JS。
- `scripts/*.js`、`tests/**/*.js` 是 Node 构建/验证工具脚本（不参与插件产物，保留 JS 是必要的）。
- **编译产物只输出到独立产物目录**：`../../workspace/plugins/anno-weather/`（DevKit 实际加载目录，
  `tsconfig.json` 的 `outDir`）。不在本工程内生成 `dist/` 或其他 `.js`。
- 原程序插件规范**没有 manifest**（只加载 `<外部插件目录>/<插件ID>/main.js`）；负责人 `ui/` 的
  HTML/CSS/字体在构建期内联到 `src/ui/generated.ts`（gitignore）→ `ui/generated.js`。
- 编译失败会先清空产物目录（`noEmitOnError`）→ DevKit 扫不到 `main.js`，不会误加载旧版本。
- SDK API 以原程序实际实现为准（`/data/projects/annoapp-electron/anno-elec`）。不得修改 SDK / DevKit /
  原程序 / `app.asar`；SDK 只有类型，只允许 `import type`。
- 不得用 `any` / `@ts-ignore` / `@ts-nocheck` 绕过类型检查。

## 命令

```bash
npm install
npm run typecheck          # tsc --noEmit
npm run build              # ui/ → src/ui/generated.ts → tsc → ../../workspace/plugins/anno-weather/
npm test                   # pretest 自动构建；核心与插件测试数量以本次输出为准
npm run test:build-guard   # 编译失败不会留下旧产物
npm run verify:devkit      # 先构建 → 真实 Electron 验证 + 截图（沙箱在仓库根 .devkit/）
npm run with:qweather -- <命令>   # 可选：把 gitignore 的 qweather.local.json 注入 QWEATHER_API_HOST/KEY 再运行
npm run preview:glass            # 构建后运行，生成 16 个离线样例及截图（docs/preview-glass/，gitignore）
```

不需要任何 Key 也能跑：气象预警默认走公告栏方的公共镜像（免 Key，按中文城市名，见
[`docs/weather-data-contract.md`](../../docs/weather-data-contract.md) §8）。有 Key 时自动直连和风。
可配环境变量：`QWEATHER_API_HOST`、`QWEATHER_API_KEY`、`WEATHER_ALARM_SOURCE`（qweather|mirror）、
`WEATHER_ALARM_MIRROR_BASE`、`WEATHER_ALARM_MIRROR_CACHE_BUST`。当前交接见 [阶段交接与审核清单](../../docs/34-development-handoff.md)。

不要手工复制/修改 `workspace/plugins/anno-weather/`（它由 `npm run build` 生成，不进 Git）。
