# 13 · 校园晴天场景 SVG 素材说明与验收记录

日期：2026-12-27  
范围：新增独立素材 `assets/campus-scene/` 与可复现工具 `tools/campus-scene/`。**未修改插件运行时源码**（`main.ts`、`lib/*.ts`、`plugin.config.json`、版本号均未动）。

## 一、交付物

| 文件 | 用途 |
|---|---|
| [campus-sunny.svg](../assets/campus-scene/campus-sunny.svg) | 完整晴天校园矢量源文件，2,107,605 字节，`viewBox="0 0 1086 1448"` |
| [campus-sunny-preview.png](../assets/campus-scene/campus-sunny-preview.png) | 由 Electron 22.3.27 / Chromium 108 实际渲染的预览图，1086×1448 |
| [campus-sunny-vs-reference.jpg](../assets/campus-scene/campus-sunny-vs-reference.jpg) | 参考图（左）与矢量渲染（右）并排对照 |
| [campus-sunny-layers-overview.png](../assets/campus-scene/campus-sunny-layers-overview.png) | 12 个顶层图层单独渲染总览 |
| [assets/campus-scene/README.md](../assets/campus-scene/README.md) | 图层用途、后续天气扩展方法、规格与使用说明 |
| [tools/campus-scene/report.json](../tools/campus-scene/report.json) | 48 项自动验收的原始 JSON 结果 |
| [tools/campus-scene/trace_layers.py](../tools/campus-scene/trace_layers.py) | 从参考图重建分层 SVG 的生成器（开发期使用，不进入插件运行时） |
| [tools/campus-scene/inspect_layers.py](../tools/campus-scene/inspect_layers.py) | 逐层单独渲染检查工具 |
| [tools/campus-scene/verify_scene.py](../tools/campus-scene/verify_scene.py) | 静态 + 渲染 + Electron 报告验收脚本 |
| [tools/campus-scene/electron-smoke/](../tools/campus-scene/electron-smoke/main.js) | Electron 22 加载与截图测试壳，仅测试用 |

## 二、主要决策：以逐层描摹替代手工重绘

第一轮手工 SVG 方案在钟楼、入口、绿篱和透视上均被发现与参考图不吻合，用户指出“透视严重错误”“必须保证和参考图完全一致”。随后改为**以参考图为唯一轮廓来源的逐层矢量描摹**：

1. 用颜色与实测轮廓把参考图拆成 10 个有语义的像素蒙版（天空为纯色渐变底板，不描摹）。
2. 每个蒙版单独用 vtracer 描摹为原生 SVG `<path>`，以不透明白底或最近有效颜色作画布底色，避免透明通道串色。
3. 对树、绿篱和长椅遮挡的墙面与地面，做**作者期遮挡补全**：建筑按列补全、右翼按层重复补全、地面只用最近可见铺装色补全；仅在隐藏区域生效，不改变可见像素。
4. 将每层蒙版转为原生 SVG 1.1 `<clipPath>`（10 个），把每层放进同名顶层 `<g>`，顺序固定，输出单一自包含 SVG。

因此最终产物不是手工几何近似，而是直接以参考图坐标为准；这解决的是此前任何手工不一致问题，但也带来文件比手绘 SVG 大（约 2.1 MB）和 6,787 条描摹路径的代价。

## 三、图层清单与状态

| 顺序 | 顶层组 ID | 可绘制元素数 | 检查结论 |
|---:|---|---:|---|
| 1 | `background` | 1（渐变底板） | 可单独替换 |
| 2 | `clouds` | 849 | 与天空分离，可隐藏 / 移动 |
| 3 | `ground` | 193 | 可单独显示；被树、绿篱遮挡区域是补全的铺装色 |
| 4 | `clock-tower` | 354 | 屋顶、双钟面、檐口、塔身完整，遮挡处已按建筑自身颜色补全 |
| 5 | `left-building` | 513 | 与左浮雕墙、树木分离 |
| 6 | `right-building` | 1132 | 主楼与右翼独立成组；被树遮挡区为规则重复层补全 |
| 7 | `relief-walls` | 604 | 两座浮雕塔与红色台基 |
| 8 | `school-entrance` | 434 | 门楼、拱门、雨棚、连廊、旗杆独立于钟楼和浮雕墙 |
| 9 | `vegetation` | 2210 | 左右树群、绿篱、长椅 |
| 10 | `running-track` | 144 | 可独立替换 |
| 11 | `football-field` | 354 | 可独立替换 |
| 12 | `weather-effects` | **0** | 晴天母版为空；只有标题与说明，无雨/雾/闪电等效果 |

合计：6,787 条描摹路径 + 10 条裁剪路径 = 6,797 个 `<path>`；另有 1 个 `<rect>`（天空底板）、1 个 `<linearGradient>`（11 个 `<stop>`）、10 个 `<clipPath>`、22 个 `<g>`。

## 四、自动验收：48 / 48 通过

脚本：`python tools/campus-scene/verify_scene.py`，输出 [report.json](../tools/campus-scene/report.json)。分组结果：

| 检查组 | 结果 |
|---|---|
| XML / SVG 1.1 根元素 / viewBox / 画布尺寸 / ID 唯一 | 全部通过：`<svg>` 根、`version="1.1"`、`viewBox="0 0 1086 1448"`、`width=1086 height=1448`、无重复 ID |
| 元素净化 | 全部通过：仅 `svg,title,desc,defs,linearGradient,stop,clipPath,path,g,rect`；**无 `image`、`script`、`text`、`style`、`filter`、`foreignObject`、`use`** |
| 位图 / 外链 / 脚本 | 全部通过：无 `<image>`、`data:`、`base64`、无 `on*=` 属性、无外部字体 / CSS / URL（xmlns 命名空间除外）、无 NaN / Infinity |
| 语义图层 | 全部通过：12 个顶层 ID 齐全且顺序固定；11 个有内容，`weather-effects` 可绘制元素为 0 |
| 引用完整性 | 全部通过：10 个 `clip-path` 引用均指向真实 `clipPath`；`sky-gradient` 有定义；裁剪路径以 Z 闭合；所有 `<path>` 以 M/m 开头 |
| Electron 22.3.27 / Chromium 108 实机加载 | 通过：成功加载并截图 1086×1448；DOM 统计 `imageCount=0, scriptCount=0, textCount=0, filterCount=0, styleElementCount=0`；12 个顶层组可识别；SVG 自身无渲染错误（Electron 对裸 SVG 文件产生的通用 CSP 提示属于测试壳提示，已在统计中单独过滤） |
| 逐层独立渲染 | 全部通过：12 层单独渲染；除空层外每层相对天空底色均有大于 100 个变化像素；单独显示 `weather-effects` 与纯天空底板逐像素完全相同 |
| 与参考图对比 | 记录通过：见下节 |

### Electron 版本实测信息

来自 [electron-smoke-report.json](../tools/campus-scene/electron-smoke-report.json)：

- Electron `22.3.27`
- Chromium `108.0.5359.215`
- Node `16.17.1`
- V8 `10.8.168.25-electron.0`
- 截图输出：1086×1448，PNG（最终交付预览另存为不透明 RGB，343,794 字节）
- 用本机 Microsoft Edge（159）逐层渲染同样通过；Electron 108 与 Edge 159 的整图平均差约 0.11/255，属抗锯齿舍入级差异。

## 五、与参考图的量化对比及已知局限

在 1086×1448 整图像素上：

| 指标 | 数值 |
|---|---:|
| 平均绝对像素误差（RGB，0–255） | 4.738 |
| 均方根误差 RMSE | 10.951 |
| 任一通道误差 > 40 的像素占比 | 2.415% |
| 任一通道误差 > 15 的像素占比 | 9.411% |
| 全局归一化相关系数 | 0.976 |

结论：**主体构图、建筑轮廓、透视关系、窗户排布、钟楼结构、入口、浮雕、跑道与球场标线均与参考图对齐**，并排对照肉眼高度一致；但**不能宣称像素级完全一致**。差异主要来自：

1. 矢量描摹对细碎抗锯齿边缘、轻微颗粒和柔和阴影的量化；
2. 调色聚类带来的小幅色差；
3. 植被与长椅遮挡下的墙、地补全区域（单独隐藏植被时才可见）是按建筑规则重建的合理延续，并非参考图中可观察到的原始细节。

这些限制已写入素材 README，供后续替换天气层时参考（尤其云层沿用原天空蓝色，深色夜晚主题需重着色）。

## 六、备注

- 成品无任何运行时依赖，不依赖 Python、Node、Electron 测试文件或网络。
- 生成时使用临时目录中的开发期包 `vtracer 1.1.0`、`numpy`、`opencv-python-headless`、`Pillow`；未写入插件 `package.json` 或运行时代码。
- 参考图只作为 `tools/campus-scene/reference.png` 保存在制作工具目录，供重新生成与比对；成品 SVG 文件内不含任何位图数据。
- 后续若继续调美术：优先在 `trace_layers.py` 的分层蒙版或输出 SVG 的语义子组中局部调整，不建议手改整幅大段路径。
