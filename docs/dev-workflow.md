# TypeScript 开发、独立编译与 DevKit 加载链路

> 本文记录「源码语言 / 编译产物位置 / DevKit 实际加载方式」的调查结论与最终约定。
> 所有结论都来自原程序源码、SDK 类型与 DevKit 文档（只读参考），并标明依据位置。
> 本次没有修改原程序、SDK 开发包、DevKit 套件、`app.asar` 或负责人交付的 `ui/`。

## 1. 结论速览

| 环节 | 约定 | 位置 / 命令 |
|---|---|---|
| 业务源码 | 一律 TypeScript：入口、天气业务、生命周期、UI 数据绑定与事件 | `workspace/anno-weather/src/**/*.ts` |
| 类型检查 | `strict: true`，`noEmit` | `npm run typecheck` |
| 编译 | `tsc`（工程内 `typescript@5.9.3`，`module: commonjs`） | `npm run build` → `scripts/build-plugin.js` |
| 独立产物目录 | **DevKit 实际加载的外部插件目录**（不在源码工程内） | `workspace/plugins/anno-weather/` |
| 产物内容 | `main.js` + `weather/*.js` + `ui/*.js`（共 11 个 CommonJS 模块） | 由构建生成，`gitignore`、**不提交** |
| DevKit 加载 | 扫描 `<externalPluginsDir>/<插件ID>/main.js` → `require()` | 原程序 `src/plugin-system/external.ts` / `loader.ts` |
| 源码目录 | 没有 `dist/`、没有 `.js`、没有 `.devkit/` | 构建产物全部在独立产物目录 |

编译链路：

```text
workspace/anno-weather/src/**/*.ts
        │  （负责人 ui/ → scripts/build-ui-assets.js → src/ui/generated.ts，JS 中间代码不落盘）
        ▼  tsc（outDir = ../../workspace/plugins/anno-weather，noEmitOnError）
workspace/plugins/anno-weather/          ← 独立临时插件产物目录（DevKit 加载目录，gitignore）
        │  main.js + weather/*.js + ui/*.js
        ▼
Anno DevKit 运行时扫描 <externalPluginsDir>/<插件ID>/main.js 并 require 加载
```

## 2. 前置调查（改动前的事实）

### 2.1 Git 状态与人工修改

- `git status`：`On branch main`，`Your branch is ahead of 'origin/main' by 5 commits`，
  `nothing to commit, working tree clean` —— 没有未提交的人工修改，改动基于最近一次提交。
- 只读参考目录均未改动：`/data/projects/annoapp-electron/anno-elec`（原程序 + SDK）、
  `/data/projects/anno-plugin-devkit`（完整 DevKit 1.5.10034）、`/data/projects/dsh-workpace-…-dir/weather-ui/`（负责人 HTML）。

### 2.2 为什么工作区里会出现 JavaScript

事实（`git log --all --name-status -- '*.js'`）：仓库里从未提交过手写的 JS 业务源码；`src/` 从第一个
提交起就是 `.ts`。JS 只出现在三个「输出/工具」位置：

1. 旧的 tsc 输出目录 `workspace/anno-weather/dist/**`（工程内，`gitignore`）；
2. 旧流程复制出来的 `workspace/plugins/anno-weather/**/*.js`（**曾被提交进 Git**）；
3. Node 工具脚本 `scripts/*.js`、`tests/**/*.js`（不是插件业务源码）。

产生原因（都能在文档/模板里找到出处）：

- 原程序外部插件加载器只认 `<外部插件目录>/<插件ID>/main.js`，用 `require()` 加载 CommonJS，
  **不会执行 TypeScript**（`anno-elec/src/plugin-system/external.ts:140` `scanExternalPlugins`，
  只检查 `main.js`；`loader.ts:308-314` `loadExternalModule` → `require(resolved)`）。
- SDK 模板与示例的 `tsconfig.json` 都把 `outDir` 设为 `"dist"`；DevKit 的 `scripts/build-plugin.sh`
  也约定产物在 `<插件工程目录>/dist/main.js`（见 `README (1).md` §2.3、`docs/devkit-guide.md` §3.1）。
- DevKit 文档要求「把产物放到 `workspace/plugins/<插件ID>/main.js`」，于是上一版把 `dist/*`
  复制到 `workspace/plugins/anno-weather/` 并提交（AGENTS/README 把它写成「部署产物」）。
- 这三条叠加的结果：工作区里出现了一份与 TS 源码等价的 JS，既在源码工程内（`dist/`），
  又在 Git 里（`workspace/plugins/anno-weather/`），容易被误当成「JS 业务源码」并诱导直接改它。

结论：这些 JS **都是 tsc 编译产物或复制件，不是手写源码**；真正需要修正的是
「产物放哪（改成独立产物目录）」「产物是否进版本库（不进）」「源码语言约束是否写进文档（补上）」。

### 2.3 为什么编译脚本要求 TypeScript

- `workspace/anno-weather/tsconfig.json`：`strict: true`、`rootDir: src`、`module: commonjs`、
  `paths: { "@anno/plugin-sdk": ["sdk/index.d.ts"] }`；`package.json` 的 `build` 是
  `build-ui-assets.js + tsc`。
- SDK 只有类型（`sdk/index.d.ts`，与 `anno-elec/packages/anno-plugin-sdk/index.d.ts` `cmp` 一致），
  只允许 `import type`；`require("@anno/plugin-sdk")` 运行期会失败 → 源码必须由 TS 编译擦除类型。
- 负责人 UI 的 HTML/CSS/字体由 `scripts/build-ui-assets.js` 机械转写为 TypeScript 模块
  `src/ui/generated.ts` 后再参与 tsc（不是 JS 文件，`gitignore`）。

### 2.4 JS 文件分类（保留 / 迁移 / 删除）

| 路径 | 性质 | 本次处理 |
|---|---|---|
| `workspace/anno-weather/src/**/*.ts` | 插件业务源码（入口/天气业务/UI/生命周期） | 保持 TypeScript（唯一源码） |
| `workspace/anno-weather/dist/**/*.js`（旧） | 旧 `outDir` 的 tsc 产物（在工程内） | 删除该目录；`outDir` 改到独立产物目录 |
| `workspace/plugins/anno-weather/**/*.js` | 旧流程复制出的产物（曾被 Git 跟踪） | `git rm --cached` + `.gitignore`；改由 `npm run build` 直接生成 |
| `workspace/anno-weather/.devkit/**`（旧） | E2E 沙箱（SDK 运行时副本 / 日志 / report） | 移到仓库根 `.devkit/`（仍在源码工程之外），`.gitignore` |
| `workspace/anno-weather/scripts/build-plugin.js` | Node 构建脚本（新增） | 保留 JS（工具脚本，不进产物） |
| `workspace/anno-weather/scripts/build-ui-assets.js` | Node 资源转换工具脚本 | 保留 JS（工具脚本，不进产物） |
| `workspace/anno-weather/scripts/devkit-e2e.js` | Node 真实 Electron 验证脚本 | 保留 JS（工具脚本，不进产物） |
| `workspace/anno-weather/scripts/build-guard-test.js` | Node 编译失败守卫测试（新增） | 保留 JS（工具脚本，不进产物） |
| `workspace/anno-weather/tests/*.test.js`、`tests/helpers/fake-anno.js` | Node 单元测试与假 AnnoAPI | 保留 JS（测试工具；被测对象是编译产物） |
| `workspace/anno-weather/ui/**` | 负责人交付的静态资源（HTML/CSS/字体/许可） | 原样保留；构建期内联，不复制进产物 |
| `workspace/anno-weather/sdk/index.d.ts` | SDK 类型镜像（只读） | 保留 `.d.ts`（不是插件业务 JS） |

## 3. 源码语言规范（硬性约束）

- 插件入口 `.ts`、天气业务模块 `.ts`、插件生命周期逻辑 `.ts`、UI 数据绑定与事件处理逻辑 `.ts`：
  现状为 `src/main.ts`、`src/weather/*.ts`、`src/ui/*.ts`（`src/ui/widget.ts` 的浮窗事件、
  `src/ui/modal.ts` 的 Modal 数据绑定都是 TS）。
- 不保留与 TS 源码功能重复的手写 JS 业务文件；`src/` 下 `*.js` 数量为 0（见 §7 验证）。
- 不在源码目录内保留编译生成的 JS：`tsconfig.json` 的 `outDir` 是独立产物目录；工程内没有 `dist/`。
- 必要的构建工具脚本、静态资源与 SDK 特殊文件不盲目转换（见 §2.4）。
- 不得用 `any` / `@ts-ignore` / `@ts-nocheck` 绕过类型检查：本次把 `src/weather/client.ts` 里
  3 处 `any`（`node:https` 的最小类型声明）换成了具体结构类型（`HttpsResponseLike` /
  `HttpsRequestLike` / `HttpsModuleLike`）；`src/` 中已无 `any`、无 `@ts-ignore`/`@ts-nocheck`。

## 4. 编译配置与依据

`workspace/anno-weather/tsconfig.json`（关键项）：

| 配置 | 值 | 依据 |
|---|---|---|
| `target` | `ES2020` | 运行时是 Electron 22.3.27（`anno-elec/package.json`：`electron: 22.3.27`，Node 16 / Chromium 108），支持 ES2020 语法；SDK 模板/示例 tsconfig 也是 `ES2020` |
| `module` | `commonjs` | 加载器用 `require()`（`loader.ts:308-314`）；SDK 文档要求 CommonJS，ESM 会在 `require` 阶段失败 |
| `moduleResolution` | `node` | 与 SDK 模板一致（TS 5 + commonjs 的默认解析） |
| `lib` / `types` | `["ES2020"]` / `[]` | 不引入 `@types/node` / DOM；`src/globals.d.ts` 只声明用到的 `require` 与定时器，SDK 类型来自 `sdk/index.d.ts` |
| `paths` | `@anno/plugin-sdk` → `./sdk/index.d.ts` | SDK 类型镜像（`packages/anno-plugin-sdk/index.d.ts` 逐字节一致）；只 `import type` |
| `strict` 等 | `strict`、`esModuleInterop`、`skipLibCheck`、`forceConsistentCasingInFileNames` | 与 SDK 模板一致 |
| `rootDir` | `src` | 保持 `weather/*.js`、`ui/*.js` 相对结构与源码一致 |
| `outDir` | `../../workspace/plugins/anno-weather` | **独立产物目录**（DevKit 的 `externalPluginsDir` + 插件 ID）；不在 `workspace/anno-weather/` 内 |
| `noEmitOnError` | `true` | 编译失败不产出；配合构建脚本「先清空产物目录」确保失败后没有旧产物 |
| 入口 | `src/main.ts` → 产物 `main.js` | 加载器默认导出插件对象（`loader.ts:82` `extractEntry` 取 `module.exports.default`，tsc 的 `__esModule` 已处理） |
| 输出结构 | `<产物目录>/main.js`、`weather/*.js`、`ui/*.js` | 产物内相对 `require("./weather/...")` 必须在产物目录内闭合（`build-plugin.js` 校验） |

TypeScript 版本：沿用工程已有依赖 `typescript@^5.9.3`（`node_modules/typescript`，实测 5.9.3）；
没有新增编译工具链、没有引入 `@types/node`。

## 5. 独立产物目录的组织方式

- **位置**：`workspace/plugins/anno-weather/`（仓库根 = DevKit 套件根）。
  依据：原程序扫描 `<外部插件目录>/<插件ID>/main.js`（`external.ts:140-173`）；DevKit 的
  `scripts/write-runtime-config.sh` 把 `externalPluginsDir` 写成 `../../workspace/plugins`
  （相对 `runtime/anno/`，即 `<kit>/workspace/plugins`）；本仓库 DevKit 根是 `/data/projects/anno-weather`，
  所以外部插件目录是 `workspace/plugins`，`id = anno-weather` → 产物目录 `workspace/plugins/anno-weather/`。
  `scripts/build-plugin.js` 会优先读取套件里已有的 `devkit-config.json`（`externalPluginsDir`，按
  `devkit.ts:199` `resolveDevkitPaths` 的相对基准 `runtime/anno/` 解析），没有时用同一默认布局。
  它不是 `workspace/anno-weather/`（源码工程）的子目录，因此不会污染源码目录。
- **产物内容**（11 个文件，构建后 `find` 实测）：
  `main.js`、`weather/{analysis,client,codes,service,types}.js`、`ui/{generated,icons,modal,view,widget}.js`。
  `scripts/build-plugin.js` 校验：每个 `src/**/*.ts`（非 `.d.ts`）都有对应 `.js`；每个
  `require("./…")` 都能在产物目录内解析；产物里没有 `.ts`；没有 `require("@anno/plugin-sdk")` /
  `require("electron")`。
- **manifest**：**原程序没有插件 manifest**。`scanExternalPlugins` 只检查 `<id>/main.js` 是否存在
  （`external.ts:140-173`）；DevKit 官方示例产物目录也只有 `main.js`
  （`/data/projects/anno-plugin-devkit/workspace/plugins/hello-anno/main.js`）。SDK 模板里的
  `package.json` 是工程元数据（`scripts`/`devDependencies`），运行期不读，不复制进产物。
- **静态资源**：负责人 `ui/` 的 HTML/CSS/字体在构建期由 `build-ui-assets.js` 作用域化 + 字体内联
  （`url(assets/...)` → base64 data URL）生成 `src/ui/generated.ts`，再编译进 `ui/generated.js`。
  插件运行期只有 `main.js` 模块、容器没有 `load(url)`（`docs/sdk-api-evidence.md` §6），所以
  **没有需要复制到产物目录的外部静态文件**；`build-plugin.js` 会校验 HTML 标记、CSS 作用域与
  5 个字体 data URL（4×ttf + 1×woff2）都完整内联。
- **不进 Git**：根 `.gitignore` 忽略 `workspace/plugins/*`（保留 `workspace/plugins/README.md`）、
  `.devkit/`、`**/dist/`；旧的 `workspace/plugins/anno-weather/**` 已 `git rm --cached`。
  编译产物一律由 `npm run build` 生成。
- **构建顺序 / 失败守卫**：`scripts/build-plugin.js` 先 `rm -rf` 产物目录，再生成 UI 资源，
  再执行 `tsc --outDir <产物目录>`（`noEmitOnError`）。任一步失败立即退出，产物目录保持为空 →
  DevKit 扫描不到 `anno-weather/main.js`，不会误加载旧版本。`verify:devkit` 第一步就执行构建，
  构建失败直接 `exit 2`，不会启动 Electron。
- 可用环境变量 `ANNO_WEATHER_PLUGIN_DIR` 覆盖产物目录（仅 `test:build-guard` 用；覆盖后的目录
  同样不允许位于源码工程内）。

## 6. DevKit 实际加载流程（依据源码）

1. **目录配置**：DevKit `scripts/start-dev.sh` 每次启动调用 `scripts/write-runtime-config.sh`
   写 `devkit-config.json`（`enabled: true`、`channel: "dev"`、`externalPluginsDir:
   "../../workspace/plugins"`，基准是 `process.execPath` 所在目录 `runtime/anno/`）。
   本仓库缺 `runtime/`，E2E 用 `scripts/devkit-e2e.js` 写等价配置，并通过原程序的 E2E 入口
   `ANNO_ELEC_E2E_DEVKIT_CONFIG` 传入（`devkit.ts`：仅未打包进程接受）。
2. **闸门**：`devkit.ts:185` `isDevkitActive` 要求 `config.enabled === true`、构建渠道 `dev`、
   `externalPlugins === true`；`index.ts:77/97` 的 `isPluginSdkAllowed(buildConfig)` 为真才会加载外部插件。
3. **扫描**：`external.ts:140` `scanExternalPlugins(dir)` 遍历子目录，取 `<dir>/<entry>/main.js`；
   缺 `main.js` 的目录跳过（记录原因），目录名即插件 ID。**不读 manifest，不执行 `.ts`。**
4. **加载**：`loader.ts:308` `loadExternalModule(mainFile)` → `require.resolve` → 清
   `require.cache` → `require(resolved)`（CommonJS）；`loader.ts:82` `extractEntry` 取
   `module.exports.default`；校验 `id`/`name`/`version`/`initialize`；`await initialize(anno)`（10s 超时）。
5. **记录**：`loader.ts:270` 写 `plugin.init` 日志，`modulePath` 脱敏为 `<插件ID>/main.js`。
6. **卸载**：SIGTERM 时 `destroy()` → `plugin.destroy` 日志。
7. 本次验证实际加载：产物目录 `workspace/plugins/anno-weather/` 的 `main.js`
   （E2E 断言日志 `modulePath = "anno-weather/main.js"`，且初始化时间晚于本次构建完成时间），
   并检查了「产物目录在源码工程之外」「源码工程无 `src/*.js` / `dist/` / `.devkit/`」。

## 7. 实际验证结果

全部命令在 `workspace/anno-weather/` 下执行（明细见 [`verification.md`](./verification.md)）：

| 验证 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `npm run typecheck` | 通过（exit 0） |
| 编译 + 产物完整性 | `npm run build` | 通过；11 个产物文件全部在 `workspace/plugins/anno-weather/` |
| 源码无 JS / 无工程内产物 | `find src -name '*.js'`、`ls dist`、E2E 断言 | 0 个 JS、无 `dist/`、无工程内 `.devkit/` |
| 单元测试 | `npm test` | 18/18 + 8/8 通过（pretest 自动构建） |
| 编译失败守卫 | `npm run test:build-guard` | 通过：失败时非 0 退出、产物目录无 `main.js` |
| 真实 Electron 验证 | `npm run verify:devkit` | 31/31 通过（含上述产物/加载检查 + 浮窗/Modal/reload/卸载） |
| 编译失败时 verify 停止 | 临时给源码注入类型错误后 `node scripts/devkit-e2e.js` | exit 2，未启动 Electron，产物目录为空；恢复源码后重新构建成功 |

## 8. 文档缺陷与修正

| 文件 | 缺陷 | 修正 |
|---|---|---|
| `AGENTS.md` | 「目录与事实来源」表把编译产物目录 `workspace/plugins/anno-weather/` 列为事实来源，且没有「业务源码必须 TS / 不在源码目录生成 JS / 独立产物目录」硬约束；部署段写手工 `cp -r dist/*` | 该行改为「编译产物目录（不是源码、不进 Git、不要手改）」；新增「源码语言规范（硬性）」；更新命令与部署说明（`npm run build` 直接输出到加载目录） |
| `README.md` | 入口写「编译产物 `dist/main.js` → 部署到…」；命令注释 `tsc → dist/`；目录写「部署产物」 | 改为独立产物目录 `workspace/plugins/anno-weather/main.js`；补充编译链路图与新命令；文档索引加入 `docs/dev-workflow.md` |
| `CONTRIBUTING.md` | 「`workspace/plugins/anno-weather/` 是 DevKit 加载的部署产物，随插件版本一起更新」暗示提交产物；流程缺 `typecheck` / 守卫 | 改为「编译产物不进 Git，由 `npm run build` 生成」；补充 TS-only、产物隔离、失败即停的条目与命令 |
| `docs/architecture.md` | 目录布局写 `dist/` 式流程与已提交的 `workspace/plugins`；`generated.ts` 描述含糊 | 更新目录布局（`.devkit/` 沙箱、独立产物目录、新增脚本），补充构建链路与 `generated.ts` 的性质 |
| `docs/verification.md` | 构建章节 `cp -r dist/*`；结果 26 项未覆盖新链路 | 更新构建/产物说明与 31 项结果；新增源码语言、构建守卫、失败停止的验证记录 |
| `docs/deliverables.md` | 把 `workspace/plugins/anno-weather/` 列为「部署产物（与 dist 一致）」 | 改为编译产物目录（Git 忽略），并补充新增脚本/文档 |
| `scripts/build-ui-assets.js` | 顶部注释自相矛盾：一边说 `.gitignore`、一边写「这里**提交**生成文件」 | 改为「构建期生成的 TypeScript 中间模块，`.gitignore` 忽略，`npm run build` 每次重新生成」 |
| `workspace/README.md`（DevKit 只读） | 「程序加载 CommonJS `main.js`，不会执行 TypeScript 源码」是运行期事实，容易被误读为「所以直接写 JS」 | **未修改**（DevKit 只读文件）；在本文 §2.2 与 AGENTS 中说明：它说的是运行期加载机制，业务源码仍是 TS，JS 只是编译产物 |

没有发现任何文档明确要求「直接编写 JS 业务源码」；真正的缺陷是**缺少硬约束**以及把编译产物
写成了「事实来源 / 随仓库提交的部署产物」。

## 9. 已知问题 / 未验证事项

- 工作区内 DevKit 缺 `runtime/`、`sdk/`、`docs/`、`tools/`、`VERSION.json`，`scripts/start-dev.sh`
  与 `scripts/build-plugin.sh` 仍不能直接运行（与 Base 相同）；构建用工程内 TypeScript，真实运行
  验证用 SDK 源码仓库构建的 dev 运行时（`anno-elec/dist/main.js`，1.5.10041）。
- 完整 DevKit 套件（`/data/projects/anno-plugin-devkit`，1.5.10034，SDK 1.1.0）的运行时没有
  `anno.createModal`，未用它验证本插件（需升级套件运行时）。
- 未修改 / 未重新打包 `app.asar`；未修改 SDK / DevKit / 原程序任何文件。
- `verify:devkit` 依赖外网（Open-Meteo）与图形环境（脚本自带纯 JS X server）；离线时数据类断言
  会失败（与 Base 一致）。
- 「数据不完整 / 取数失败 / 缓存降级」的真实 Electron 界面仍只有单元测试覆盖（见
  [`verification.md`](./verification.md) §4）。
