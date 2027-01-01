# 校园晴天场景 · class-rain 校园天气基础素材

依据海口市第四中学校园参考插画逐层描摹的晴天基础场景。成品是**独立 SVG 1.1 矢量文件**：无位图嵌入、无 JavaScript、无外部字体/CSS、无滤镜，可直接用浏览器或 Electron 22 / Chromium 108 打开。

| 交付物 | 说明 |
|---|---|
| [campus-sunny.svg](campus-sunny.svg) | 完整矢量源文件（`viewBox="0 0 1086 1448"`） |
| [campus-sunny-preview.png](campus-sunny-preview.png) | Electron 22.3.27 / Chromium 108 实际渲染的预览图（1086×1448） |
| [campus-sunny-vs-reference.jpg](campus-sunny-vs-reference.jpg) | 左侧参考图 / 右侧矢量渲染的并排对照 |
| [campus-sunny-layers-overview.png](campus-sunny-layers-overview.png) | 12 个顶层图层分别单独显示的总览 |

## 1. 文件规格

- 画布：`viewBox="0 0 1086 1448"`，`width="1086" height="1448"`，与原图同为 3:4。
- 大小：2,107,605 字节（约 2.01 MiB）。
- 组成：6,787 条描摹路径 + 10 条图层裁剪路径 + 1 条天空底板矩形 + 1 个天空渐变（11 个色标）。
- 图形元素统计：`path` 6797、`rect` 1、`linearGradient` 1、`stop` 11、`clipPath` 10、`g` 22；`image` / `script` / `text` / `style` / `filter` 均为 0。
- 所有可见颜色为封闭色块，路径由 vtracer 从参考图逐层描摹；**源文件本身不含参考图位图**。

## 2. 顶层图层 ID 与用途（由下到上）

| 顺序 | 图层 ID | 用途 | 可单独控制的内容 |
|---:|---|---|---|
| 1 | `background` | 晴空天空背景（`#sky-base` 渐变矩形） | 替换整层即可换天空；也可只改 `sky-gradient` 的色标 |
| 2 | `clouds` | 白色积云、卷云与飘带云（含左上、右上、中部、右侧低云） | 平移、缩放、隐藏、替换云形 |
| 3 | `ground` | 广场铺装、台阶周边、步道（树后被遮挡部分按最近可见铺装色补全） | 铺地颜色、阴影、潮湿可叠加于此 |
| 4 | `clock-tower` | 钟楼：四坡屋顶、挑檐、双钟面（10:10）、叠涩檐口、塔身、窗 | 钟面、屋顶、塔身高光可独立调整 |
| 5 | `left-building` | 左侧外廊式教学楼：屋顶、4 层外廊与栏板、立柱、底层 | 外廊灯、窗光、雨棚等 |
| 6 | `right-building` | 右侧主教学楼（斜屋顶、4 列窗、空调外机）与右翼连廊楼 | 窗光、连廊、立面材质 |
| 7 | `relief-walls` | 左右两座浮雕墙：塔身、通风窗、体育主题浮雕、左侧红色台基 | 浮雕主体与台基 |
| 8 | `school-entrance` | 入口主门楼、拱形门洞、几何纹饰、雨棚、连廊、台阶与国旗旗杆 | 入口灯光、旗帜飘动 |
| 9 | `vegetation` | 左右两侧六组树冠、树干、三组绿篱与长椅 | 风中摆动、雨打叶面、枯荣变化 |
| 10 | `running-track` | 红色塑胶跑道与白色分道线 | 积水、反光、雨滴涟漪 |
| 11 | `football-field` | 条纹草坪、边线、中圈、禁区线与左下角树影 | 草色、湿滑反光、积雪 |
| 12 | `weather-effects` | **晴天母版中为空**：仅含 `<title>` / `<desc>`，无任何可绘制子元素 | 后续雨、雾、雷电、雪、霾等效果挂载点 |

除 `background` 内的 `#sky-base` 底板外，每个顶层组内部为逐层描摹的原生 `<path>` 列表（无额外嵌套子组）；12 个顶层组均带中文 `<title>` 与 `<desc>`，可直接按 ID 定位、隐藏或追加新的手绘子分组。

## 3. 后续接入天气效果

```xml
<!-- 示例：仅在雨天复制进 weather-effects，晴天母版不包含这些节点 -->
<g id="weather-effects">
  <g id="rain">
    <!-- 原生 SVG 线条/路径 -->
  </g>
</g>
```

- 单独显示或隐藏图层：给对应顶层 `<g>` 增加/移除 `display="none"`，或通过 CSS `#clouds { display:none }`。图层是独立顶层组，不依赖位图或脚本。
- 替换天空：改 `background` 里的底板颜色，或整体替换 `background` 内容；`clouds` 层独立保留。
- 全场景调光/夜色：优先在 `weather-effects` 顶层加半透明 `rect`（如晚霞 / 雷雨暗角），再叠加降水，避免改动建筑本体的颜色。
- 说明：云层颜色取自参考图的蓝天空背景，若把天空换成差异极大的深色（如深夜），云缘可能需要重新着色或降低对比度；这一点是后续深色天气主题需要的美术处理，不属于晴天母版问题。

## 4. 与参考图的保真度

按“必须保证和参考图完全一致”的最终要求，本版采用**逐层自动描摹**，不手工重画建筑，因此：

- 钟楼、左右两侧教学楼、右翼连廊、两座浮雕墙、入口门楼与拱门、绿篱、跑道、足球场、云层的位置、尺寸、倾斜关系与参考图一致。
- 建筑透视不再由手工近似，所有窗列、楼板、屋顶轮廓直接来自参考图坐标。
- **不是像素级完全一致**：矢量重着色与抗锯齿导致细小差异。实测 1086×1448 渲染与参考图对比：
  - 全局相关系数（归一化）：0.976
  - 平均绝对像素误差：4.74 / 255
  - 单像素任一通道误差 > 40 的比例：2.415%
  - 差异集中在极细的边缘抗锯齿、细小纹理、低频阴影过渡与色阶量化；并排图可见整体高度一致。

若需要逐像素零差异，只能嵌入原 PNG，但这与“纯 SVG 矢量、可编辑”的要求冲突；当前版本是在两个约束下的成品。

## 5. 验收结果

**48 / 48 项通过**，完整机器可读报告：[../../tools/campus-scene/report.json](../../tools/campus-scene/report.json)；项目验收记录：[../../docs/13-校园晴天场景SVG素材说明.md](../../docs/13-校园晴天场景SVG素材说明.md)。

- 已实际用 **Electron 22.3.27 / Chromium 108.0.5359.215** 打开并截图（`campus-sunny-preview.png`，1086×1448）。
- Chromium 108 识别 12 个顶层组，DOM 中 `image=0`、`script=0`、`text=0`、`filter=0`、`style=0`。
- 12 个图层分别单独渲染成功；单独显示 `weather-effects` 时画面与纯天空底板逐像素相同（空层）。
- 全部 `clip-path`、渐变引用均可解析；无重复 ID；无外部链接。

## 6. 重新生成与复验（仅开发时需要）

成品运行不需要任何 Python/Node 依赖。重新生成需要本机 Python 3 与下列**仅开发期**依赖（放临时目录，不加入插件）：

```powershell
python -m pip install --target "$env:TEMP\campus-trace-deps2" vtracer numpy opencv-python-headless
python tools/campus-scene/trace_layers.py
```

验证工具：

```powershell
python tools/campus-scene/inspect_layers.py      # 逐层单独渲染（需要本机 Chromium/Edge）
python tools/campus-scene/verify_scene.py        # 48 项静态 + 渲染 + Electron 报告检查
```

**不要直接手改自动描摹的大段 `path`**：可改 `trace_layers.py` 的蒙版 / 调色板后重新生成，或在对应顶层 `<g>` 内追加手绘的 `<g>` / `<path>` 子分组并改填色。
