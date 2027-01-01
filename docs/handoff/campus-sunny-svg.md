# 交接：校园晴天 SVG 基础素材（campus-sunny）

- 日期：2026-12-31
- 交付位置：`anno-weather-wip`（`feat/campus-scene`）的 `docs/handoff/campus-sunny-svg/`
- 素材来源：`C:\降水预报开发\公告栏-降水插件`（class-rain，只读素材库）中本次对话产出的 `assets/campus-scene/`、`tools/campus-scene/` 与验收记录；**原样复制**，未改素材内容。
- 本次改动范围：只新增 `docs/handoff/campus-sunny-svg.md` 与本目录；**没有改 `anno-weather-wip` 的 `src/`、`tests/`、`scripts/`、`ui/`，也没有动原仓库 `anno-weather`**。
- 验证状态：素材独立验证 48/48 通过，已用 Electron 22.3.27（Chromium 108.0.5359.215）实际打开并截图。**但素材还不能作为 `CAMPUS_SCENE_SVG` 直接替换现有占位 SVG**，接入前必须处理下面第四节的接口差异。

---

## 一、一句话结论

> 正式四中校园 SVG 已到位，可直接浏览、可编辑、可复现；  
> 下一步不是改画，而是**做一个插件侧变体**：去掉不透明天空（及按需去掉内置云层）、统一 viewBox / ID、补出独立夜窗层，然后改 `src/ui/scene.ts` 与对应测试。

---

## 二、交付文件

交接包根目录：`docs/handoff/campus-sunny-svg/`（共 27 个文件，约 5.55 MB；逐文件 SHA-256 见 [MANIFEST.sha256](campus-sunny-svg/MANIFEST.sha256)）。

| 文件（相对交接包） | 大小 | 用途 |
|---|---:|---|
| [assets/campus-scene/campus-sunny.svg](campus-sunny-svg/assets/campus-scene/campus-sunny.svg) | 2,107,605 B | **正式晴天基础矢量源文件**（SVG 1.1，`viewBox="0 0 1086 1448"`） |
| [assets/campus-scene/campus-sunny-preview.png](campus-sunny-svg/assets/campus-scene/campus-sunny-preview.png) | 343,794 B | Chromium 108 实际渲染预览（1086×1448） |
| [assets/campus-scene/campus-sunny-vs-reference.jpg](campus-sunny-svg/assets/campus-scene/campus-sunny-vs-reference.jpg) | 614,528 B | 参考图（左）/ 矢量成品（右）并排对照 |
| [assets/campus-scene/campus-sunny-layers-overview.png](campus-sunny-svg/assets/campus-scene/campus-sunny-layers-overview.png) | 177,004 B | 12 个图层单独显示总览 |
| [assets/campus-scene/README.md](campus-sunny-svg/assets/campus-scene/README.md) | 6,986 B | 图层 ID / 用途、规格、后续天气扩展方法 |
| [docs/13-校园晴天场景SVG素材说明.md](campus-sunny-svg/docs/13-校园晴天场景SVG素材说明.md) | 7,953 B | 原始验收记录（从 class-rain 原样复制） |
| [tools/campus-scene/report.json](campus-sunny-svg/tools/campus-scene/report.json) | 9,714 B | 48 项自动验收原始报告 |
| [tools/campus-scene/electron-smoke-report.json](campus-sunny-svg/tools/campus-scene/electron-smoke-report.json) | 1,543 B | Electron 22.3.27 / Chromium 108.0.5359.215 实测报告 |
| `tools/campus-scene/trace_layers.py`、`inspect_layers.py`、`verify_scene.py` | — | 生成 / 逐层渲染 / 验收脚本（开发期工具，不参与插件产物） |
| `tools/campus-scene/electron-smoke/` | — | Electron 22 测试壳（仅测试用，不打包） |
| `tools/campus-scene/reference.png` | 1,803,622 B | 用户提供的参考图（制作溯源；**不得放进 `ui/` 或源码**） |
| `tools/campus-scene/layer-checks/only-*.png` | 12 个 | 逐层单独渲染证据 |

关键校验值：

- `campus-sunny.svg` SHA-256：`39a151dd31a08097ab7d40297fc25e707687fc00f20cca64054c01c63f843347`
- `reference.png` SHA-256：`c17fcd1a3f36c38363d471c373a469acafc910d79f499995773763d2b2d7168f`
- 交付素材与源工作区文件逐字节一致（未重新保存）。

---

## 三、素材规格与验证摘要

- 画幅 **1086×1448（严格 3:4）**，`viewBox="0 0 1086 1448"`，`width="1086" height="1448"`。
- 2,107,605 字节；6,787 条描摹路径 + 10 条裁剪路径 + 1 条天空底板矩形 + 1 个 11 色标渐变。
- 全部为原生 SVG 1.1 元素：`path / rect / g / defs / linearGradient / stop / clipPath / title / desc`；`image / script / text / style / filter / foreignObject` 均为 0。
- 12 个顶层语义组（由下到上）：
  `background`（天空）→ `clouds`（云）→ `ground`（广场铺地）→ `clock-tower`（钟楼）→ `left-building`（左楼）→ `right-building`（右楼+右翼）→ `relief-walls`（两座浮雕墙）→ `school-entrance`（入口与旗杆）→ `vegetation`（树木/绿篱/长椅）→ `running-track`（跑道）→ `football-field`（足球场）→ `weather-effects`（**空**，仅标题/说明）。
- 素材生成方式：按参考图逐层描摹（非嵌入位图）；树后被遮挡的墙面/地面在各层内做了最近自身颜色补全（只在隐藏植被或上层时可见，非原始参考细节）。
- 与参考图的差异：全局相关系数 0.976，平均绝对误差 4.74/255，任一通道误差 > 40 的像素占 2.415%；差异集中在边缘抗锯齿、细碎纹理与色阶量化。**高度一致，但不是像素级完全相同**。
- 自动验收：`48/48`（含 12 层逐一独立渲染检查：`weather-effects` 单显 = 纯天空）。详见 `tools/campus-scene/report.json`。
- Chromium 108 实测：Electron `22.3.27` / Chromium `108.0.5359.215` 成功打开并截图 1086×1448；DOM 统计 12 个顶层组、0 位图、0 脚本、0 文字元素。Electron 对裸 SVG 文件的通用 CSP 提示是测试壳层面的提示，不是 SVG 渲染错误。

---

## 四、接入前必读：与现有占位实现的差异

当前 `workspace/anno-weather/src/ui/scene.ts` 是按**占位校园 SVG**写的，不能直接套用本素材：

| 项 | 现有代码/测试期望 | 新素材现状 | 接入时必须处理 |
|---|---|---|---|
| 画幅 / viewBox | `900×1200`（`scene.ts:19`、`:140`、`:244`） | `1086×1448`，同为 3:4 | 方案 A：保留 1086×1448，把 `.awc-lights` 的 `viewBox` 与相关测试改为实际值（推荐，避免重算裁剪）；方案 B：插件变体统一输出 `0 0 900 1200`（所有几何与 `clipPath` 一起缩放，不能只改 viewBox 属性） |
| 天空 | 占位 SVG **天空透明**，`.awc-sky` / `.awc-stars` / `.awc-celestial` / `.awc-clouds` 是独立 HTML 层（`scene.ts:133-140`） | `background` 是不透明全幅渐变，`clouds` 也是实色 | 直接把整个素材内联进 `.awc-campus` 会盖住后面的 `.awc-sky`、`.awc-celestial`、`.awc-clouds`。插件变体应去掉 `background`；`clouds` 要么同时去掉以继续用现有 CSS 云动画，要么去掉 CSS 云层改用描摹云（不能两层叠着显示） |
| 图层 ID | `campus-far / campus-buildings / campus-windows / campus-ground / campus-props / campus-people / campus-front`；测试 `weather-core.test.js:1037` 起要求这 7 个 ID 都存在 | 12 个不同 ID（`clouds`、`ground`、`clock-tower` 等），并含 `sky-gradient`、`clip-clouds` 等通用 ID | 内联前统一加前缀（如 `awc-campus-*`）避免与页面其他 ID 冲突；测试需按真实素材的新图层契约重写，不要造 7 个空壳 `campus-*` 组来骗过旧测试 |
| 夜窗层 | `.awc-lights` 单独叠一份 `<svg viewBox="0 0 900 1200"><use href="#campus-windows"/></svg>`，夜里把 `#campus-windows` 填暖黄（`scene.ts:140`、`:246`） | 没有独立的“仅窗户”透明图层；窗户已经画在 `left-building` / `right-building` / `clock-tower` 的墙面路径里 | 必须新增一个**仅窗户的透明层**（从原素材提取窗形状，不能整栋建筑 `<use>`，否则整楼发光），并在夜景时叠到窗位置上；或明确禁用夜景窗灯并摘掉这段逻辑（需产品决策） |
| 人物层 | 占位有 `campus-people` | 按用户明确禁令**没有任何人物/学生** | 用真实素材契约替换测试期望；不要再加人物 |
| 夜空 / 云色 | CSS 天空与夜色罩可自由变色（`scene.ts:244` 起） | 云是照着原图蓝天描摹的封闭色块，云缘带原天空色 | 如果要叠加深色夜色罩（`.awc-night` 在校园层上方，可压暗），云缘在深色天空下可能需要重新着色；若用 CSS 天空 + 去掉内置云，则无此问题 |
| `aria-hidden` / `focusable` / `class` / `preserveAspectRatio` | `.awc-campus-svg`、`xMidYMid slice`、`aria-hidden="true"`、`focusable="false"` | 根节点带 `id`、`viewBox`、固定宽高、`xMidYMid meet`，无上述无障碍属性 | 插件变体根节点应补 `class="awc-campus-svg"`、`aria-hidden="true"`、`focusable="false"`、`preserveAspectRatio="xMidYMid slice"`，并去掉固定 `width`/`height`（由 CSS 控制） |
| 天气效应 | 现有 HTML 层：rain/snow/fog/flash/night 等 | `weather-effects` 为空；云与天空在素材内 | 既有 CSS 天气层可继续用；不要把雨/雾写回基础 SVG；`weather-effects` 可留给后续叠加或直接忽略 |

> **不要**直接改 `campus-sunny.svg`（它是参考一致性的母版，改动后校验值和对比图都失效）。插件适配应通过**构建期转换脚本/生成器输出插件变体**，或由产品负责人确认后再正式改 `scene.ts`。

---

## 五、建议的后续实施步骤（本次未执行）

1. **产品决策（一个）**：插件里是沿用 `scene.ts` 现有的 CSS 天空 + CSS 云，还是使用本素材描摹的云？
   - 推荐：**沿用现有 CSS 天空/云/日夜系统**，只把校园本体（去掉 `background` 与 `clouds` 的变体）嵌入；这样可以保留云动画、夜色罩与 12 档天气表现，也避开云缘偏蓝的问题。
   - 若要用描摹云：去掉 `.awc-cloud` DOM 的显示，只保留 `clouds` 组并为其加动效，同时评估深色天气下的重着色。
2. **生成插件变体**：在素材交接包或后续的构建期脚本中，从 `assets/campus-scene/campus-sunny.svg` 机械生成一个 TS 字符串模块（例如 `src/ui/campus-sunny.generated.ts`，遵守项目 TypeScript 规范、不要 `any`）。至少完成：
   - 删 `background`（以及按决策删 `clouds`）；保留校园/浮雕/入口/植被/地面/跑道/球场；
   - 所有 `id` 统一前缀，重写 `clip-path`、`fill="url(#...)"` 引用；裁剪蒙版/渐变一并改名；
   - 确定 viewBox 策略（推荐改成 `0 0 1086 1448` 并同步 `.awc-lights` 与外层 CSS/测试）；
   - 若保留夜景窗灯：从母版额外导出透明 windows-only 层（新组，不显示在晴天地图可见层之外的别处）；若不做，删除 `.awc-lights` 的 `use` 与 `#campus-windows` 样式；
   - 根节点补 `.awc-campus-svg`、`aria-hidden="true"`、`focusable="false"`、`preserveAspectRatio="xMidYMid slice"`，移除固定 `width/height`。
3. **替换占位并改代码**：`src/ui/scene.ts` 的 `CAMPUS_SCENE_SVG`、`SCENE_MARKUP` 中 `.awc-lights` 的 viewBox、`SCENE_CSS` 的 `#campus-*` 规则与图层切换；**不要修改 `ui/`（负责人只读交付）**，不要改 `scripts/build-ui-assets.js` 去处理这个 SVG（应作为独立的 TS 模块/构建步骤，避免影响负责人 UI 产物的字节一致性）。
4. **更新测试**：`workspace/anno-weather/tests/weather-core.test.js` 从第 1037 行起的“7 个校园图层组与灯光 use”测试须按真实接入后的契约更新；如保留夜窗层，保留 `use href="#..."` 断言；如不保留，删掉对应断言并记录原因。不要为了让旧测试通过而在素材里造假图层/人物。
5. **实跑验证**（在 `workspace/anno-weather` 下）：
   ```bash
   npm run typecheck
   npm run build
   npm test
   npm run test:build-guard
   npm run verify:devkit   # 有 DevKit 运行时/真机环境时必跑，并留截图
   ```
   另确认：源码工程内无手写重复 JS、无 `any` / `@ts-ignore` / `@ts-nocheck`；`ui/` 源文件逐字节未改。
6. **更新文档**：完成后回写本交接文档（实际采用的变体方案、图层名、测试改动、截图路径），并更新 `docs/17`/`docs/18` 的“唯一等待项”为“已到位（已接入 / 待接入）”。

---

## 六、复验素材包（独立于插件代码）

在交接包根目录 `docs/handoff/campus-sunny-svg/` 下（开发期依赖可放临时目录，不进仓库）：

```powershell
python -m pip install --target "$env:TEMP\campus-trace-deps2" vtracer numpy opencv-python-headless
python tools/campus-scene/verify_scene.py
python tools/campus-scene/inspect_layers.py      # 需要本机 Chromium/Edge；重生成 layer-checks
```

- 说明文档：[assets/campus-scene/README.md](campus-sunny-svg/assets/campus-scene/README.md)
- 原始验收记录：[docs/13-校园晴天场景SVG素材说明.md](campus-sunny-svg/docs/13-校园晴天场景SVG素材说明.md)
- 复验期望：`48/48 checks passed | 2,107,605 bytes | 6,787 traced paths | 10 clipPaths`。
- Electron 22.3.27 本体不在仓库中；测试壳 `tools/campus-scene/electron-smoke/` 仅记录加载方式与报告，无需安装到插件依赖。

---

## 七、已知限制与风险

1. **不是像素级一致**：见第三节量化差异；如产品要求零差异，只能违反“纯矢量不嵌位图”要求，当前方案按纯矢量优先。
2. **树/绿篱遮挡区域是补全的**：隐藏植被后看到的墙面与地面是由最近自身像素重建的；可直接使用，但不宣称等同于原图被遮挡处的真实细节。
3. **体积**：内联进插件后，生成的 TS 字符串和 `ui/*.js` 会显著增大（SVG 约 2.1 MB，文本内联后相近或略大）；`npm run build` 后请实测产物大小/加载耗时，再决定是否压缩（不要引入运行期外部文件读取）。
4. **云/天空强耦合原图**：若做夜景或强色调天空，内置云需重新着色或改用 CSS 云；云边缘不要直接暴露在差异极大的深色背景上。
5. **夜窗**：当前素材没有单独窗层；夜景窗灯是接入阶段新增工作量，不是现成能力。
6. **原仓库 `anno-weather` 未同步**：按 docs/17、docs/18，实际后续开发在 `anno-weather-wip`；如需把素材并入原仓库，由负责人另行决定（原仓库当前工作区有未提交改动，不要覆盖）。

---

## 八、变更与权限边界

- 新增：`docs/handoff/campus-sunny-svg.md`、`docs/handoff/campus-sunny-svg/**`（仅文档与复制文件）。
- 未改：`workspace/anno-weather/src/**`、`tests/**`、`scripts/**`、`ui/**`、`package.json`、`docs/14`~`docs/18`、插件产物目录 `workspace/plugins/anno-weather/**`。
- 未动：原仓库 `C:\anno-weather工作区\anno-weather`（其既有未提交改动原样保留）。
- 素材来源仓库 `C:\降水预报开发\公告栏-降水插件` 为 class-rain（只读素材库）：本次只从其中复制，未改其运行时源码；其素材在更早的对话中已写入，本次没有重新生成或修改。
- 未执行 Git 提交；是否提交由后续工作流决定。

---

## 九、交接签收点

接手时只需要确认三件事：

- [ ] 素材包目录与 `MANIFEST.sha256` 一致（`Get-FileHash` 或 `sha256sum -c`；`campus-sunny.svg` 哈希见上）。
- [ ] 产品负责人确认天空方案（推荐沿用 CSS 天空/云，只嵌入去掉 `background` 与 `clouds` 的校园本体）与夜景窗灯取舍。
- [ ] 再按第五节改 `src/ui/scene.ts` 与测试，跑四条命令并更新截图/文档。
