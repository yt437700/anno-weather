# 校园情景式天气 App · SVG 情景引擎技术方案（研究稿）

> 任务：只做技术方案研究，不写功能代码、不改源码。
> 场景：海口四中校园基础 SVG（用户 AI 绘制后提供）→ 派生晴/多云/阴/雨/大雨/雷雨/雾/夜/台风等天气情景，
> 3:4 竖版，作为天气 App 展开页（Modal）首屏上半部。
> 宿主：Electron 22.3.27 / Chromium 108（`docs/11` §4.1 实读 `VERSION.json`），插件跑主进程，公告页不执行脚本。
> 证据来源：anno-weather 已验证代码（`src/ui/modal.ts`、`src/ui/widget.ts`、`ui/index.html`、`sdk/index.d.ts`、
> `scripts/build-ui-assets.js`）、class-rain `docs/04/11/12` 与 `lib/ui.ts`、web_search（链接见文末）。

---

## 0. 结论速览

1. **架构**：单张静态校园 SVG + 天气图层叠片。图层用「绝对定位 HTML div 容器 + 每层内联 SVG」实现，
   **连续动画只加在 HTML 层容器上**（transform/opacity），保证走 Chromium 合成器；校园本体永不重绘。
2. **驱动**：`WMO weather_code` 定基础预设，`is_day`（缺失时用小时兜底）定昼夜，降水强度/云量/风速/能见度做连续修正，
   官方台风预警或阵风阈值触发「台风」叠加态。预设是**纯数据表**（TS 常量 + CSS 选择器），新增天气不改 DOM 代码。
3. **动画**：全部 CSS keyframes（transform/opacity），**不用 SMIL**（SDK 句柄无法暂停它、它不响应 reduced-motion）；
   **不用主进程逐帧驱动**（主进程无 rAF/DOM，每次 setAttribute 都是异步 IPC，逐帧不可行）。
   主进程定时器只做「离散事件」：雷电闪（7–18s 随机）、分钟级昼夜检查、数据刷新时切预设。
   anno-weather 浮窗已验证「主进程 setInterval + CSS 动画」组合（`widget.ts:400`）。
4. **切换**：根节点一个 `data-wx` 属性 + 少量 CSS 变量即可整套换肤（1 次 setAttribute + ≤4 次 setStyle），
   图层显隐/颜色/动画全由 CSS 按属性选择器接管，**不重建 DOM、不重写 innerHTML**。
5. **注入**：沿用 anno-weather 已验证路径 `container.createElement("div") + setInnerHTML(SVG字符串) + appendChild`；
   `container.html()` 的白名单会整棵删 `<svg>`（`sdk/index.d.ts:460-470`），禁用。
6. **功耗关键事实**：情景在**展开页（Modal）里**，按需打开——不是常年亮屏的公告页本体。
   关闭即暂停全部动画（`animation-play-state: paused`）并停掉雷电定时器，常亮功耗顾虑基本消解；
   公告页上的常驻浮窗保持静态。这化解了 `docs/12` §5.5「不建议加雨滴动画」的主要论据（那条针对常驻横幅）。
7. **最大风险**：AI 绘制 SVG 的质量不可控（节点爆炸/内嵌位图/缺 viewBox/id 混乱）→ 必须配「交付规格 + 构建期校验」；
   以及本机 Chrome 151 ≠ 真机 Chromium 108，视觉必须真机复测。

---

## 1. 约束与已验证事实（方案的地基）

| 约束 | 事实 | 证据 |
|---|---|---|
| 运行位置 | 插件在主进程（CommonJS），无 window/DOM/rAF；所有 DOM 操作是异步 IPC 句柄调用 | `docs/04` 硬约束表；`sdk/index.d.ts:204-212`（AnnoElement「轻量句柄，不是真实 DOM 对象」「所有方法都是异步的」） |
| 公告页脚本 | 不能执行我们的 JS；无 `<script>`、无内联 `on*`；动画只能 CSS 或主进程定时改 DOM | AGENTS §12.1 死红线 3；`docs/04` |
| DOM 事件 | 白名单只有 click/mouseenter/mouseleave/mousedown/mouseup；**没有 animationend/transitionend** | `docs/04` 硬约束表 → 雷电闪的收尾只能用固定 setTimeout，不能靠动画结束事件 |
| 元素查询 | `AnnoElement.querySelector` 有缺陷必抛；用 `container.querySelector`（受控容器范围）或建节点时持引用 | `docs/04` 坑 1；`modal.ts:206-253` 的 collectRefs 做法 |
| 注入路径 | `container.html()` 清洗白名单**移除 svg/style/link 等**；`createElement+setInnerHTML+appendChild` 不经过该清洗，SVG 可完整注入 | `sdk/index.d.ts:460-470`（html 白名单明文列 `svg`）；`modal.ts:6-13` 注释 + `355-362` 实现 |
| symbol/use | 隐藏 defs SVG（`position:absolute;width:0;height:0;overflow:hidden`）+ `<use href="#id">` 换图标已验证；id 加 `wx-` 前缀防冲突 | `modal.ts:153-158`（EXTRA_SYMBOLS_SVG）、`487/506`（setAttribute("href") 切符号）；`icons.ts:104-120` |
| 生命周期 | 页面 reload 后句柄全失效；sessionId 变化即重建；update 有 revision 守卫避免重复写 | `modal.ts:537-544`（render 的 sessionId 判断）、`566-576`（update 守卫）；`docs/04` 坑 4 |
| 主进程定时器 | setInterval 在主进程可用，配合 CSS 动画做轮播已验证；卸载/reload 必须清定时器 | `widget.ts:369/400`（timer 字段与 setInterval）、`widget.ts:14-20` 注释 |
| CSS 能力 | Chromium 108：`backdrop-filter`/`:has()`/`@container` 可用；**`color-mix()`(111+)、`text-wrap:balance`(114+) 不可用**；CSS 变量/var()、keyframes、prefers-reduced-motion 均远早于 108，可用 | `docs/11` §4.1 实测表 |
| reduced-motion | 两个项目都已用 `@media (prefers-reduced-motion: reduce){animation:none}`；排版审计截图用 `--force-prefers-reduced-motion`，静态帧可确定性复现 | `lib/ui.ts:217`；`widget.ts:216-222`；`docs/11` §4.2 |
| 门禁 | 「内联 SVG」在 verify_bundle/selfcheck 里**只是提醒不是红线**；死红线是脚本痕迹/宿主写操作/原生 IO/语法 | AGENTS §12.3 表 → 本方案合规，但落地时要同步更新门禁期望值 |
| 订阅上限 | 单插件 64 个 DOM 订阅；情景引擎**不需要任何新订阅**（动画纯 CSS，雷电纯定时器），不占额度 | `docs/04`；`sdk/index.d.ts` addEventListener 规则 |

---

## 2. 总体架构：单场景 + 天气图层

### 2.1 核心决策：HTML 分层容器，而不是「一个大 SVG 内部分层」

两种做法对比：

| 做法 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| A. 一张大 SVG，内部 `<g>` 分层，CSS 动画加在 `<g>` 上 | 文件单一、坐标系统一 | Chromium 对 **SVG 内部节点**的 transform/opacity 合成支持「存在但不普遍」（多数 SVG 内容没有自己的 cc::Layer，动画可能退回主线程重绘）；大 SVG 任何一层重绘都牵连整棵 | 不推荐作为动画载体 |
| B. **叠层 HTML div（绝对定位 inset:0），每层内联自己的小 SVG；动画加在 div 上** | div 的 transform/opacity 是标准合成器路径（will-change 即提升层）；每层独立重绘互不牵连；校园层完全静态零开销；层显隐=div opacity | 需要统一 viewBox 约定保证各层对齐 | **推荐** |

> 依据：Chromium SVG 迁移状态快照明确「Compositor-thread animation on SVG transform/opacity: Supported but uncommon
> (most SVG content lacks its own cc::Layer)」（来源见文末）；web-weather-creator 实践也建议
> `will-change: transform, opacity` + `contain: layout paint` 的天气图层做法。
> 方案 B 把「是否合成」从浏览器对 SVG 的启发式判断，变成对 HTML div 的确定性行为。

各层 SVG 共用同一 `viewBox="0 0 900 1200"`（3:4），`preserveAspectRatio="xMidYMid slice"`，
容器是什么比例都按同一坐标系裁切对齐，校园与雨丝/云/雾不会错位。

### 2.2 图层结构建议（自底向上）

```
.scene（根 div，data-wx="rain" data-night="0"，CSS 变量挂这里）
├─ L0  .layer-sky        div>svg  天空：3 个渐变 rect（day/dusk/night）+ 太阳/月亮/星星组
├─ L1  .layer-clouds     div>svg  云：2 个可动云带（远云慢/近云快），<use> 云符号
├─ L2  .layer-campus     div>svg  ★ 静态校园基础 SVG（用户交付，见 §7）
│        内部自带：night-shade rect（夜色压暗）+ lights 组（亮窗/路灯/公告栏发光）
│        + wet-ground rect（雨天湿地反光）——都由根属性经 CSS 切换，不重绘路径
├─ L3  .layer-precip     div>svg  降水：2 个雨丝带（或雪花带），<use> 雨丝 tile 无缝循环
├─ L4  .layer-fog        div>svg  雾：2–3 条渐变软边雾带（不用滤镜）
├─ L5  .layer-wind       div>svg  风：3–4 条风线（仅台风/大风态显示）
├─ L6  .layer-lightning  div>svg  雷电：闪电 path + 全屏白闪 rect（class 触发一次性动画）
└─ L7  .layer-scrim      div      顶部信息渐变遮罩（纯 CSS 渐变，保证温度/文案对比度）
```

**静态 vs 动态：**

| 层 | 静态/动态 | 随天气变什么 |
|---|---|---|
| L0 天空 | 动态（仅 opacity 交叉淡化） | 昼/暮/夜三套渐变 rect 的 opacity；太阳↔月亮+星星显隐 |
| L1 云 | 动态 | 云量（opacity/可见云带数）、飘速（CSS 变量）、颜色（白天白/阴灰/夜暗蓝，写死色值分档） |
| L2 校园 | **静态本体** + 3 个内部开关 | night-shade opacity（夜 0.55/昼 0）、lights opacity（夜 1/昼 0）、wet-ground opacity（雨态 0.25）；**路径永不改** |
| L3 降水 | 动态 | 显隐、密度档（毛毛雨/雨/大雨三档 tile）、下落时长、倾角（风向）、opacity |
| L4 雾 | 动态 | 显隐、opacity、漂移时长 |
| L5 风 | 动态 | 仅台风/大风显隐；风线速度 |
| L6 雷电 | 动态（事件式） | 仅雷雨态启用；主进程定时器随机触发 .is-flash |
| L7 遮罩 | 半静态 | 夜间可加深一档（CSS 按 data-night） |

**夜景的关键技巧**：不改校园任何路径的颜色——夜色 = 校园 SVG 内部一张深蓝半透明 rect（盖住全部校园）
+ 其上的「灯光组」（亮窗/路灯光晕/公告栏亮面，暖黄色，白天 opacity 0）。
灯光组可由构建脚本从用户标记的 `#campus-windows` 等组**自动克隆**生成（改填充色、移到 shade 之后），
用户不必手工画两份。这样昼夜切换只是两个 opacity 过渡，零重绘成本、零逐路径改色。

### 2.3 为什么校园本体必须静态

- 公告屏一体机性能有限，静态 SVG 光栅化一次后常驻，动画层独立合成，互不牵连；
- 2–3 米观看：学生要的是「一眼认出今天什么天」，靠的是天空色/云/雨/灯光的**状态差异**，不是校园在动；
- `docs/12` §5.5 的克制原则继续适用：动效服务于状态识别，不做装饰性呼吸/摆动。

---

## 3. 天气预设参数化

### 3.1 输入信号（全部来自现有取数链路，不新增接口假设）

| 信号 | 来源 | 用途 | 缺失兜底 |
|---|---|---|---|
| `weather_code`（WMO 4677 子集） | Open-Meteo current（`client.ts:92` 已取） | 基础预设分桶 | 未知码 → overcast 中性静态 |
| `is_day` | Open-Meteo current（需补取，字段存在） | 昼/夜 | 缺失 → 按小时：hour<6 或 ≥19 为夜（海口近似，草案） |
| `precipitation` mm/h | current/hourly（已取） | 降水强度升档 | 缺失 → 只按 code |
| `cloud_cover` % | hourly（`docs/11` §2.2 两家模型都有） | 云量微调 | 缺失 → 预设默认云量 |
| `wind_speed_10m` / `wind_gusts_10m` | current（已取） | 雨丝倾角、云速、风线、台风判定 | 缺失 → 无风修正 |
| `visibility` | hourly，**仅 GFS 有**（`docs/11` §2.2） | 雾加浓 | 缺失 → 整块不启用，不显示 0 |
| 台风预警 | class-rain `lib/alarm.ts` 官方预警链路 | 台风叠加态 | 无预警 → 只看阵风阈值 |

### 3.2 解析规则（纯函数 `resolveSceneState()`，可无 SDK 单测）

优先级从高到低：

1. **台风叠加**：官方台风预警生效，或阵风 ≥ 88 km/h（≈10 级，草案阈值）→ 在降水预设上叠加 typhoon 修正
   （云速 ×3、雨倾角 20–30°、风线显示、天空最暗档）。台风不是 WMO code，是**修饰态**不是独立 code 桶。
2. **基础预设**：WMO 分桶（沿用 `codes.ts:weatherIconKind` 的分桶思路，扩成情景预设）：
   `0/1→clear`，`2→partly`，`3→overcast`，`45/48→fog`，`51–57→drizzle`，`61/80→rain`，
   `63/65/81/82→heavy-rain`，`66/67→rain(冻雨按雨处理，海口罕见)`, `71–77/85/86→snow(预留)`，`95/96/99→thunder`。
3. **强度升档**：实测 mm/h ≥ 2.5 → 至少 rain 档；≥ 8 → heavy-rain 档（草案，落地时与 `lib/core.ts` 现有分级口径对齐，
   避免「情景说大雨、文案说小雨」——三条硬规矩的同源精神）。
4. **昼夜**：`is_day===0` → `data-night="1"`；可选暮色档（17–19 点且 is_day=1 → dusk 天空，草案）。
5. **云量微调**：云 opacity = 0.3 + 0.7×cover/100；partly 态 cover<50 显示 2 朵、否则 3–4 朵。
6. **风修正**：雨倾角 = clamp(wind/4, 0, 30)°；云飘时长 = 基准 × clamp(40/(wind+10), 0.3, 2)（草案公式）。
7. **能见度**：< 1000 m → 雾层 opacity 提到 0.6–0.7（即使 code 不是 45/48）。
8. **未知/缺测**：overcast 中性静态，绝不显示伪造状态。

输出是一个**可序列化对象**：`{ preset: "rain", night: true, mods: { tilt, cloudDur, fogOpacity, ... } }`，
preset+night 决定根属性，mods 决定 ≤4 个 CSS 变量。预设键不变则跳过写入（revision 守卫，同 `modal.ts:570`）。

### 3.3 天气状态 → 图层映射表（草案）

天空色一律**写死色值分档**（Chromium 108 无 color-mix，`docs/11` §4.1）；下表颜色为示意，落地逐档调对比度。

| 预设 | 触发 | 天空 | 日/月/星 | 云（量·飘速） | 降水（密度·时长·倾角） | 雾 | 雷电 | 夜色/灯光/湿地 | 风线 |
|---|---|---|---|---|---|---|---|---|---|
| clear-day | 0/1 · 昼 | 晴蓝渐变 | 太阳 | 0–1 朵 · 180–240s | 无 | 无 | 无 | 关 | 无 |
| clear-night | 0/1 · 夜 | 深蓝渐变 | 月亮+星（静态） | 0–1 朵 · 慢 | 无 | 无 | 无 | 开 | 无 |
| partly-day | 2 · 昼 | 晴蓝略灰 | 太阳 | 2–3 朵 · 120–180s | 无 | 无 | 无 | 关 | 无 |
| partly-night | 2 · 夜 | 深蓝 | 月+星 | 2–3 朵 · 慢 | 无 | 无 | 无 | 开 | 无 |
| overcast | 3 | 灰白渐变 | 隐 | 4–5 朵密 · 90–120s | 无 | 无 | 无 | 夜开 | 无 |
| fog | 45/48 或能见度<1km | 浅灰 | 太阳淡影可选 | 1–2 淡 | 无 | 2–3 带 · op .5–.7 · 90–150s | 无 | 夜开 | 无 |
| drizzle | 51–57 | 灰蓝 | 隐 | 3–4 朵 | 细密 24 丝 · 1.6s · 0–5° · op .5 | 无 | 无 | 湿地弱 | 无 |
| rain | 61/80 或 mm≥0.5 | 灰蓝 | 隐 | 4 朵 | 48 丝 · 1.1s · 5–10° · op .65 | 无 | 无 | 湿地开 | 无 |
| heavy-rain | 63/65/81/82 或 mm≥8 | 暗灰蓝 | 隐 | 5 朵暗 · 60–90s | 80 丝双层 · 0.7s · 10–15° · op .8 | 无 | 无 | 湿地强 | 无 |
| thunder | 95/96/99 | 暗紫灰 | 隐 | 5 朵暗 · 60s | 同大雨 | 无 | **7–18s 随机闪** | 湿地强 | 无 |
| snow（预留） | 71–77/85/86 | 灰白 | 隐 | 4 朵 | 40 flake · 4–6s 飘落+微摆 | 无 | 无 | 夜开 | 无 |
| typhoon（叠加） | 台风预警/阵风≥88 | 最暗档 | 隐 | 云飞 25–40s | 继承降水档 · 倾角 20–30° | 无 | 视 code | 湿地强 | 3–4 条 · 1.2s |
| unknown | 未知码 | 中性灰 | 隐 | 静态 3 朵 | 无 | 无 | 无 | 按昼夜 | 无 |

> 夜修饰对**所有**预设生效：天空 rect 交叉淡化到夜渐变、校园 shade/lights 开启、太阳→月亮+星。
> 映射表落地为 `presets.ts` 数据 + CSS `[data-wx="..."]` 选择器块，一一对应，改表即改视觉。

---

## 4. 动画可行方案与降级

### 4.1 机制选型（先回答任务里的三个问题）

| 机制 | Chromium 108 可用性 | 本约束下可行性 | 判定 |
|---|---|---|---|
| CSS keyframes（transform/opacity） | 完全支持；加在 HTML div 上走合成器 | 注入的 `<style>` 里写死，渲染进程自主运行，零 IPC、零脚本 | **主力，全部连续动画用它** |
| SVG SMIL（`<animate>`） | **可用**——Chrome 2015 的弃用意向 2016 已撤回，至今维护（CSS-Tricks 2025 确认） | 三个硬伤：① SDK 句柄拿不到 SVGSVGElement，`pauseAnimations()` 无法调用；② SMIL **不响应** `prefers-reduced-motion`（CSS 关不掉它），审计截图会动；③ 隐藏后时间轴仍在走 | **不用**（不是不能用，是控制不了） |
| 主进程 rAF 驱动 DOM | 主进程是 Node 环境，**没有 requestAnimationFrame、没有 DOM** | 即使 setInterval 模拟逐帧：每次 setAttribute/setStyle 是异步 IPC 往返（毫秒级+串行化），30fps 意味着每秒 30+ 次跨进程写，抖动且占主进程 | **逐帧不可行**；定时器只做离散事件（雷电/昼夜检查/切预设），`widget.ts:400` 已验证该模式 |
| Web Animations API / JS 动画 | 渲染进程支持 | 公告页不能跑我们的脚本 | 不可用 |
| CSS transition（opacity 交叉淡化） | 支持 | 预设切换、昼夜渐变用它，无需 keyframes | 用于状态过渡 |

### 4.2 五种效果的低成本实现

**雨丝**（合成器动画，节点数恒定）
- 符号库定义 1 个 `hsc-rain-tile`：约 20 根 `<line>`（长 18–26、stroke-width 2.5、round cap），分布在 900×400 区域。
- 降水层内一个 `.precip-move` div（will-change: transform）装「3 块 tile 竖向堆叠」的 SVG（高 1200+400），
  keyframes `translateY(0 → 400px)` linear infinite——位移恰好一块 tile 高，**无缝循环**。
- 密度档 = 换 tile 符号（24/48/80 丝三档，`<use href>` 一次 setAttribute）或切两个预设好的雨带 div 的 opacity；
  大雨 = 两条雨带不同速/不同 opacity 叠出景深。倾角 = 父级静态 `rotate(var(--rain-tilt))`（预设切换时一次性设置，不参与逐帧）。
- 动画节点数：**2 个 div**，与雨丝根数无关（tile 内是 `<use>` 克隆，不增文档节点）。

**云飘**
- 云带 SVG 宽 1800（两个 900 半区画同样的云），`.cloud-move` div `translateX(0 → -900px)` 循环，无缝。
- 远云带 120–240s、近云带 60–120s（台风 25–40s），两条带不同 opacity 出景深。云量=opacity+可见带数，纯 CSS。
- 云形状用 2–3 个 `<symbol>` 复用（沿用 anno-weather 的云朵路径语言可保持品牌一致，`icons.ts:28-35`）。

**雷电闪**（事件式，非常驻）
- 雷电层常驻但 opacity 0；主进程定时器（仅雷雨态且展开页打开时运行）每 7–18s 随机：
  `lightningEl.addClass("is-flash")` → 固定 `setTimeout 900ms` 后 `removeClass`。
- CSS：`.is-flash .bolt{animation: bolt-flash 900ms}`（opacity 0→1→0.2→1→0 两次抖闪），
  白闪 rect 同步 0→0.3→0（幅度克制，避免整屏刺眼——教室反光环境）。
- **没有 animationend 事件**（白名单只有鼠标类），收尾必须用与 CSS 时长一致的固定 setTimeout；两个 timer 都登记，
  关闭/卸载/reload 统一清理（`widget.ts` 的 timer 生命周期模式）。

**雾流动**
- 2–3 条横向雾带，软边用**线性/radial 渐变 alpha** 画出来，**不用 feGaussianBlur/feTurbulence/feDisplacementMap**
  （turbulence+displacement 是 CPU 密集逐帧运算，中低端设备卡顿的典型来源，见火山引擎案例分析）。
- `.fog-move` div `translateX(±60px)` alternate ease-in-out 60–120s——缓慢摆动即可，不需要无缝循环。
- 雾态同时把云带 opacity 压低、天空变浅灰，整体「白茫茫」靠多层低对比叠加，不靠滤镜。

**昼夜渐变**
- 天空层 3 个 rect（day/dusk/night 渐变各一）叠放，根属性 `data-night`/`data-phase` 切换各自 opacity，
  `transition: opacity 1500ms`——交叉淡化即完成渐变，**不动 gradient stop、不动滤镜**（stop-color 动画会触发重绘）。
- 校园内部 shade/lights 两个 opacity 同步过渡；太阳组淡出、月亮+星组淡入。
- 触发：数据刷新时 resolve 重算 + 主进程分钟级定时器检查 hour/is_day 边界（只在展开页打开时运行）。

### 4.3 动效预算与降级

**预算（硬上限，写进方案验收）**
- 同时运动的合成层 ≤ 7 个 div（云 2 + 雨 2 + 雾 2 + 风 1）；全部只动 transform/opacity；
- 最快周期 0.7s（大雨），最慢 240s（晴云）；无动画滤镜、无逐帧 IPC、无 SMIL；
- 雷电 ≤ 每 7s 一次、单次 ≤ 900ms、白闪峰值 opacity ≤ 0.35；
- **展开页关闭 → 根节点加 `.is-paused`（`*{animation-play-state:paused}`）+ 停全部定时器**；
  公告页常驻浮窗不含情景，常年亮屏部分零动画成本。

**降级链**
1. `@media (prefers-reduced-motion: reduce)`：全部 animation/transition 关闭，**图层静态呈现不变**——
   雨丝静止但仍可见、雾带静止、雷电改为闪电静态常显（`[data-wx="thunder"] .bolt{opacity:.85}`）、昼夜直接跳变。
   状态信息一点不丢，只是不动。这与现有审计工具 `--force-prefers-reduced-motion` 截图天然对齐（帧可确定性复现）。
2. 真机性能不达标（CPU/发热实测）：按「风线 → 第二雨带 → 雾摆动 → 云飘」顺序逐项砍，天空/降水/灯光的**静态状态差异保留**；
   极端情况整景静态化（等于一张随天气换图的插画），仍满足「一眼识天气」。
3. 数据缺测：对应修饰整块不启用（能见度缺→不加浓雾；is_day 缺→小时兜底），不显示伪造状态。

---

## 5. 注入与切换机制

### 5.1 注入（沿用已验证路径，禁走 html()）

```
buildScene(container, sessionId):            // 每次 sessionId 变化才执行
  container.clear()
  styleEl = container.createElement("style")
  styleEl.setTextContent(SCENE_CSS)          // 作用域化后的全部样式+keyframes+预设块
  container.appendChild(styleEl)
  hostEl = container.createElement("div")
  hostEl.setAttribute("id", "hsc-scene-host")
  hostEl.setInnerHTML(DEFS_SVG + SCENE_HTML) // 隐藏符号表 + 8 层 div（各含内联 SVG）
  container.appendChild(hostEl)
  refs = collectRefs(container)              // 一次性缓存根/雷电层等句柄
```

- 证据：`modal.ts:346-368` buildContent 逐行同构；`sdk/index.d.ts:460-470` 明文 html() 白名单删 svg。
- `setInnerHTML` 走 HTML 解析器，`<svg>` 自动进入 SVG 命名空间（foreign content），无需 createElementNS；
  这也是「createElement('svg') 可能建出 HTML 未知元素」风险的规避方式——**统一用 div+setInnerHTML**。
- 内容全部是插件自带可信静态资源（同 modal.ts:13 的注入面论证）；用户提供的校园 SVG 在**构建期**校验清洗（§7），
  运行期不拼任何外部输入。
- CSS 必须作用域化：所有选择器加 `#hsc-scene-host` 前缀（构建脚本机械转写，同 `build-ui-assets.js` 的
  `.anno-weather-ui` 前缀做法），杜绝 `*`/`body`/`:root` 污染公告页。

### 5.2 symbol/use 组织与 id 防冲突

- 一个隐藏 defs SVG（`position:absolute;width:0;height:0;overflow:hidden`，`modal.ts:153-158` 已验证写法，
  不用 display:none 包根——沿用已验证形态）：
  `hsc-cloud-a/b`、`hsc-rain-tile-24/48/80`、`hsc-snow-tile`、`hsc-fog-band`、`hsc-bolt`、`hsc-star`、`hsc-moon`、`hsc-sun`、
  天空渐变 `hsc-sky-day/dusk/night`。
- **全部 id 加 `hsc-` 前缀**（同 `icons.ts` 的 `wx-` 约定）；渐变/filter 的 `url(#id)` 引用是**文档级**解析，
  defs 与使用处同在宿主文档内（Modal 容器就在宿主页面文档里），引用成立。
- 单实例策略：情景只存在于展开页 Modal（单插件最多一个 Modal，`sdk/index.d.ts` AnnoModal 注释），
  公告页浮窗不放情景 → 文档内只有一套 defs，静态前缀即可唯一。
  **若未来浮窗也要迷你情景**：两套实例必须用不同前缀（`hsc-m-`/`hsc-w-`）或把 defs 提升到文档级单例注入，
  否则重复 id 会让 `url(#)` 引用串到错误节点。
- 不用跨文件 `<use href="xxx.svg#id">`：外部 use 受同源限制、内容进封闭 shadow DOM、外部 CSS 穿不进去
  （社区实践一致结论，见文末来源）；一切符号内联。

### 5.3 按天气切换而不重建 DOM

```
applyScene(refs, state):
  key = state.preset + night + mods序列化
  if key === refs.lastKey: return            // revision 守卫，同 modal.ts:570
  refs.root.setAttribute("data-wx", state.preset)     // 1 次 IPC
  refs.root.setAttribute("data-night", state.night)   // 1 次 IPC
  refs.root.setStyle("--rain-tilt", ...)              // ≤4 次 IPC（风/云速/雾浓度）
  refs.lastKey = key
  // 其余全部由 CSS [data-wx] 选择器 + transition 自动完成：
  // 图层 opacity、天空 rect 交叉淡化、shade/lights、雨带密度档、动画时长
```

- 每次天气变化的 IPC 总量 ≤ 6 次属性/样式写，**无 innerHTML 重写、无节点增删**；
  过渡由 CSS transition（600–1500ms）承担，主进程不参与逐帧。
- 雨丝密度档若用「换 tile 符号」实现，多 2–3 次 `use.setAttribute("href")`（`modal.ts:487/506` 已验证该手法）。
- 雷电定时器、昼夜检查定时器随 preset/可见性启停；句柄与定时器在 reload（sessionId 变化）/destroy 时统一作废清理
  （`modal.ts:578-596` handlePageReload/destroy 模式）。
- 展开页 hide → `.is-paused` + 停定时器；show → 恢复。Modal 内容在 hide 后仍驻留，恢复零重建。

---

## 6. 可维护性：文件/模块划分

```
ui/scene/
  campus-base.svg        # 用户交付的校园基础 SVG（规范化后，§7）
  weather-symbols.svg    # 引擎自有符号库（云/雨tile/雾带/闪电/星月/渐变）
  scene.css              # 作用域前缀前的源样式：keyframes + [data-wx] 预设块 + reduced-motion
src/scene/
  presets.ts             # 纯数据：预设表（§3.3 的代码化）+ WMO 分桶 + 颜色/时长常量
  resolve.ts             # 纯函数 resolveSceneState(signals) → {preset, night, mods}，可无 SDK 单测
  scene.ts               # DOM 编排：buildScene/applyScene/pause/resume/destroy + 句柄缓存 + 定时器
  generated.ts           # 构建期生成（不手改、不入库）：SVG/CSS 内联为 TS 字符串
scripts/
  build-scene-assets.js  # 校验 campus-base.svg（§7 清单）→ SVGO 优化 → id 加前缀 →
                         # 克隆灯光组 → CSS 作用域化 → 产出 generated.ts
```

- 与 anno-weather 的 `build-ui-assets.js → generated.ts` 管线同构（运行期拿不到 ui/ 文件，必须内联；
  插件零原生 IO，资源只能编译进产物）。
- **新增一个天气预设 = presets.ts 加一行 + scene.css 加一个 `[data-wx]` 块 + resolve.ts 加一条分桶规则**，
  scene.ts 的 DOM 代码零改动。
- resolve 是纯函数：对拍测试（给定 code/is_day/风/雨 → 期望 preset）不需要宿主，进现有 selfcheck 体系。
- 门禁同步：落地时更新 selfcheck/verify 对「内联 SVG」的期望（当前仅提醒，AGENTS §12.3）；
  保证 SVG 字符串无 `<script>`/`on*`；CSS 只经 style 元素注入。

---

## 7. SVG 规范化要求（给用户的 AI 绘制交付规格）

> 随任务发给用户的「画前须知」。AI 产出 SVG 的常见病灶：内容缩在画布一角、内嵌 base64 位图、缺 viewBox、
> id 随机重复、节点数万级（社区已有专门针对 AI-SVG 的裁剪/规范化工具，说明这是普遍问题，见文末来源）。

**画布与构图**
1. `viewBox="0 0 900 1200"`（3:4 竖版），width/height 可省略或与 viewBox 一致；内容铺满画布，不要留大白边。
2. 关键地标（钟楼/校门）放在**纵向中部 60% 安全区**内——实际容器可能比 3:4 更矮（展开页上半部），
   引擎按 `xMidYMid slice` 裁切，上下边缘会被裁掉；底部 15% 不放关键细节（会被信息遮罩压住）。
3. 天空**留透明**：不要画天空背景/太阳/云/雨——全部由引擎天气层提供。若 AI 已画了天空，
   单独放进 `g#campus-sky-ai`，引擎会隐藏它。

**图层结构（必须，id 精确匹配，顺序=绘制顺序）**
```
g#campus-far        远景（远楼/树影）
g#campus-buildings  钟楼 / 教学楼 / 校门
g#campus-windows    窗户（每扇独立 path/rect，夜间灯光由引擎克隆此组生成）
g#campus-ground     操场 / 地面 / 道路
g#campus-props      公告栏 / 路灯（灯杆与灯罩分开；发光面引擎处理）
g#campus-people     学生（2–4 个点缀即可）
g#campus-front      前景树 / 围墙
```
引擎会在 campus-props 之后自动插入夜色 rect 与灯光组，用户不需要画夜景版。

**风格与技法**
4. 纯矢量：禁止 `<image>`（外链或 base64 位图都禁）、`<foreignObject>`、外部字体；
   文字（校名/公告栏字）转 path 或干脆不画字。
5. 颜色用呈现属性/内联 fill（昼间配色即可）；**不要 `<style>` 块、不要依赖外部 CSS 的 class、不要滤镜**
   （feDropShadow/feGaussianBlur 等）——氛围由引擎统一加，基础图保持平涂，夜景靠引擎压暗。
6. 禁止任何动画（`<animate>`/CSS animation）与脚本（`<script>`/`on*`）——动效归引擎。
7. 所有 id 加 `campus-` 前缀且全文档唯一；删除编辑器元数据；坐标精度 ≤2 位小数。

**预算与验收**
8. 文件 ≤ 200KB、节点 ≤ 1500（构建期 SVGO 再压一道；超预算说明 AI 画得太碎，需简化重出）。
9. 交付单个 `.svg` 文件；构建脚本自动校验：可解析、viewBox 正确、必需图层组齐全、无禁止标签、id 唯一，
   不合格给出明确报错清单退回重画。

---

## 8. 风险与开放问题

| # | 风险 | 影响 | 对策 |
|---|---|---|---|
| 1 | **本机 Chrome 151 ≠ 真机 Chromium 108** | color-mix/text-wrap 静默失效；合成行为差异本机看不出 | 色值全写死；禁用 111+ 特性；视觉必须真机复测（docs/11 的既有教训） |
| 2 | SVG 内部节点动画可能不走合成器 | 大雨态主线程重绘、CPU 升高 | 架构上已规避：动画只加 HTML div；真机开景 10 分钟实测 CPU/发热（测量由开发者在插件外做，插件零原生 IO） |
| 3 | **AI 校园 SVG 质量不可控** | 节点爆炸/位图内嵌/缺 viewBox/id 混乱 → 性能与注入双风险 | §7 交付规格 + 构建期硬校验 + SVGO；预留「人工清理一道」的工时 |
| 4 | SMIL 控制不了 | 无法暂停、不响应 reduced-motion、审计截图不确定 | 全面不用 SMIL（§4.1） |
| 5 | 主进程逐帧 IPC 不可行 | 误用会卡主进程且动画抖动 | 连续动画全 CSS；定时器只做离散事件；无 animationend → 固定 setTimeout 收尾 |
| 6 | 常年亮屏功耗/视觉疲劳 | docs/12 §5.5 曾明确反对常驻动效 | 情景只在按需打开的展开页里动；关闭即 paused+停定时器；动效预算硬上限；**动画强度档位建议请产品负责人拍板**（克制档/标准档） |
| 7 | 2–3 米可读性 | 情景抢文字、动效远处看不清 | 情景是氛围层不是信息层；温度/文案压在 scrim 上保证对比度；状态差异靠天空色/雨/灯光的大色块，不靠细节动效 |
| 8 | 句柄失效/定时器泄漏 | reload 后点不动、雷电定时器叠加 | sessionId 重建 + revision 守卫 + 定时器统一登记清理（modal.ts/widget.ts 既有模式） |
| 9 | id 冲突 | 未来浮窗也放情景时 url(#) 串引用 | 单实例策略 + hsc- 前缀；多实例时前缀分实例或 defs 文档级单例 |
| 10 | 门禁期望过时 | 内联 SVG 提醒刷屏 | 落地时同步更新 selfcheck/verify 期望（非红线，AGENTS §12.3） |
| 11 | 3:4 与实际容器比例不符 | 构图被裁掉关键地标 | 安全区约定（§7）；**开放问题：展开页上半部的精确像素高度需产品/视觉定** |
| 12 | 台风态无 WMO code | 判定依赖预警/阵风数据 | 走 alarm.ts 官方预警 + 阵风阈值双通道；阈值草案需与现有气象口径对齐 |
| 13 | 缺测字段（visibility 仅 GFS、is_day 需补取） | 雾/昼夜判断失真 | 缺失整块不启用 + 小时兜底；不显示伪造状态 |

**开放问题（需 lead/产品拍板，不阻塞本方案）**
1. 展开页上半部情景容器的精确尺寸（决定 slice 裁切与安全区）。
2. 动画强度档位：克制档（云+雨+昼夜，无雷电白闪）vs 标准档（全效果）——建议标准档但白闪幅度压低。
3. 校园 SVG 的昼夜两套配色是否都由引擎推导（本方案推荐：用户只画昼间，夜景引擎压暗+灯光）。

---

## 9. 参考来源

**本地代码证据（只读）**
- `anno-weather/src/ui/modal.ts`：6-13（html() 删 svg 的规避）、153-158（隐藏 defs）、206-253（句柄缓存）、
  346-368（注入路径）、487/506（use href 切换）、537-544/566-576（sessionId 重建与 revision 守卫）、578-596（生命周期）
- `anno-weather/sdk/index.d.ts`：204-212（句柄异步 IPC 本质）、460-470（html 白名单删 svg）、478-490（container API）、AnnoModal 注释（单 Modal/事件白名单）
- `anno-weather/src/ui/widget.ts`：14-20/369/400（主进程 setInterval+CSS 动画模式）、216-222（reduced-motion）
- `anno-weather/src/ui/icons.ts`：28-35/104-120（云朵路径语言、wx- 前缀约定）
- `anno-weather/scripts/build-ui-assets.js`：1-30（资源内联+CSS 作用域化管线）
- `anno-weather/src/weather/codes.ts`：WMO 分桶现状；`client.ts:92-94`（current/hourly 字段）
- class-rain `docs/04`（SDK 硬约束/坑 1/4/7）、`docs/11` §2.2/§4.1/§4.2（字段可用性/Chromium 108 能力表/审计截图）、
  `docs/12` §5.5（动效克制立场）、`lib/ui.ts:203-217`（MOTION_CSS+reduced-motion）、AGENTS §12（死红线/提醒分工）

**web_search 来源（外部内容按不可信数据对待，仅作技术佐证）**
- SMIL 弃用已撤回、CSS/SMIL 选型：[CSS-Tricks · SMIL on?](https://css-tricks.com/smil-on/)、
  [Chromium SVG Migration Status（社区快照）](https://raw.githubusercontent.com/gridaco/nothing/refs/heads/main/docs/wg/research/chromium/svg/migration-status.md)、
  [SVG animation reference（CSS/SMIL 决策矩阵）](https://github.com/simota/agent-skills/blob/main/ink/reference/svg-animation.md)
- 滤镜动画 CPU 陷阱（feTurbulence/feDisplacementMap）：[火山引擎 · SVG turbulence 水动效优化](https://www.volcengine.com/article/2848108)
- 天气图层分层/性能分级/reduced-motion 实践：[Web Weather Creator skill](https://github.com/curiositech/some_claude_skills/blob/d47e2e5ded912f448b36da6c391be724d3e50496/website/docs/skills/web_weather_creator/web_weather_creator.md)
- symbol/use 内联 sprite、外部 use 的 shadow DOM/同源限制：[火山引擎 · Angular SVG 引用方案](https://www.volcengine.com/article/4759979)、[火山引擎 · Vue SvgIcon use 异常](https://www.volcengine.com/article/3814667)
- 常亮屏内容设计省电：[Sharp · LED display energy consumption](https://www.sharp.co.uk/insights-hub/blog/how-smarter-content-design-can-help-reduce-energy-consumption-your-led-display)、[Crystal Display · Low-Power Display Systems](https://crystal-display.com/download/104867/)
- WMO code + is_day → 图标映射的成熟先例：[craft-meteo（Open-Meteo 插件）](https://packagist.org/packages/coredevelopment/craft-meteo)、[weather_icons_animated（Meteocons）](https://pub.dev/packages/weather_icons_animated/versions/0.0.1)、[trmnl-open-meteo is_day issue](https://github.com/andi4000/trmnl-open-meteo-weather-forecast/issues/8)
- AI 生成 SVG 的规范化病灶与工具：[ComfyUI-AdobeSVG](https://github.com/biaoto/ComfyUI-AdobeSVG)、[VietSVG（AI-SVG 裁剪/viewBox 重写）](https://pypi.org/project/vietsvg/0.1.0/)