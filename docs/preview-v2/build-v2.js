/* anno-weather 概念预览 v2 —— 亮系蓝白 + 苹果组件大范围迁移（只读预览，不进仓库） */
const fs = require("fs");
const path = require("path");

const DIR = __dirname;
const sceneMarkup = fs.readFileSync(path.join(DIR, "scene-markup.frag.txt"), "utf8")
  .replace('data-wx="unknown"', 'data-wx="partly"');
const sceneCss = fs.readFileSync(path.join(DIR, "scene-css.frag.txt"), "utf8");

const BASE_CSS = `
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  background: #dfe7f5;
  color: #192747;
  font-family: "Noto Sans CJK SC", "Source Han Sans SC", "Microsoft YaHei", "PingFang SC", "Arial", sans-serif;
  -webkit-font-smoothing: antialiased;
  text-rendering: geometricPrecision;
}
.anno-weather-ui { width: 749px; }
.anno-weather-ui button { border: 0; background: none; font: inherit; color: inherit; padding: 0; }

/* ---------- 外壳 ---------- */
.modal {
  position: relative;
  width: 781px;
  padding: 16px;
  background: linear-gradient(180deg, #f5f9ff 0%, #eaf1fd 100%);
  overflow: hidden;
}
.modal--first { height: 940px; }
.modal--full { height: auto; padding-bottom: 16px; }

/* ---------- 顶栏 ---------- */
.top {
  display: flex; align-items: center; justify-content: space-between;
  height: 38px; padding: 0 4px 0 6px;
}
.top__title { font-size: 21px; font-weight: 700; letter-spacing: 0.2px; color: #17264a; }
.top__right { display: flex; align-items: center; gap: 10px; }
.live { display: inline-flex; align-items: center; gap: 6px; font-size: 15px; color: #3f5578; }
.live i { width: 8px; height: 8px; border-radius: 50%; background: #2fc24c; box-shadow: 0 0 0 3px rgba(47,194,76,.16); }
.refresh {
  display: inline-flex; align-items: center; justify-content: center;
  width: 30px; height: 30px; border-radius: 50%;
  background: rgba(255,255,255,.78);
  border: 1px solid rgba(255,255,255,.9);
  box-shadow: 0 2px 8px rgba(65,94,145,.14);
  color: #2b5fb6; font-size: 15px;
}

/* ---------- 标签 ---------- */
.tabs { display: flex; align-items: center; gap: 6px; height: 40px; margin-top: 6px; padding: 0 2px; }
.tab {
  display: inline-flex; align-items: center; justify-content: center;
  height: 32px; padding: 0 16px; border-radius: 999px;
  font-size: 16px; color: #46587c; white-space: nowrap;
}
.tab--active {
  background: linear-gradient(180deg, #2c7af5 0%, #1c69ee 100%);
  color: #fff; font-weight: 600;
  box-shadow: 0 4px 12px rgba(35,111,238,.28), inset 0 1px 0 rgba(255,255,255,.24);
}

/* ---------- 玻璃卡 ---------- */
.glass {
  border-radius: 18px;
  background: linear-gradient(145deg, rgba(255,255,255,.80), rgba(255,255,255,.54));
  -webkit-backdrop-filter: blur(18px) saturate(155%);
  backdrop-filter: blur(18px) saturate(155%);
  border: 1px solid rgba(255,255,255,.78);
  box-shadow: 0 8px 24px rgba(65,94,145,.12), inset 0 1px 0 rgba(255,255,255,.92);
}

/* ---------- 情景 + 大字报 ---------- */
.anno-weather-ui .awc-scene { margin: 12px 18px 0; border-radius: 18px; }
.scene-hero { position: absolute; inset: 0; z-index: 20; }
.scene-hero__scrim {
  position: absolute; inset: 0;
  background: radial-gradient(62% 62% at 22% 40%, rgba(13,34,72,.33) 0%, rgba(13,34,72,.14) 50%, rgba(13,34,72,0) 78%);
}
.scene-hero__place {
  position: absolute; top: 14px; left: 16px;
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 14px; color: #fff; text-shadow: 0 1px 4px rgba(10,30,66,.55);
  letter-spacing: .2px;
}
.scene-hero__stack {
  position: absolute; left: 22px; top: 44px;
  display: flex; flex-direction: column; align-items: flex-start;
}
.scene-hero__pill {
  display: inline-flex; align-items: center; justify-content: center;
  height: 28px; padding: 0 14px; border-radius: 999px;
  background: rgba(255,255,255,.26);
  -webkit-backdrop-filter: blur(12px) saturate(140%);
  backdrop-filter: blur(12px) saturate(140%);
  border: 1px solid rgba(255,255,255,.55);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.5);
  color: #fff; font-size: 15px; font-weight: 500; letter-spacing: 1px;
}
.scene-hero__temp {
  margin-top: 2px;
  font-size: 88px; font-weight: 300; line-height: 1.02;
  letter-spacing: -4.5px; color: #fff;
  text-shadow: 0 2px 18px rgba(10,30,66,.42);
}
.scene-hero__temp .deg { font-weight: 200; }
.scene-hero__mm {
  margin-top: 2px;
  font-size: 17px; color: rgba(255,255,255,.95);
  letter-spacing: .4px; text-shadow: 0 1px 6px rgba(10,30,66,.5);
  font-variant-numeric: tabular-nums;
}

/* ---------- 主卡（首屏唯一） ---------- */
.main-card { display: flex; flex-direction: column; margin: 12px 18px 0; padding: 16px 20px 14px; min-height: 250px; }
.main-card__head { display: flex; align-items: center; gap: 7px; font-size: 14px; color: #5b6f93; }
.main-card__head .bi { color: #2f7bf0; font-size: 15px; }
.main-card__head span { margin-left: auto; }
.main-card__row { display: flex; align-items: flex-end; gap: 14px; margin-top: 6px; }
.main-card__big { font-size: 46px; font-weight: 600; letter-spacing: -1.4px; line-height: 1; color: #16233f; }
.main-card__sub { padding-bottom: 3px; }
.main-card__sub b { font-size: 16px; font-weight: 600; color: #1c2b4d; }
.main-card__sub span { display: block; font-size: 14px; color: #5b6f93; line-height: 1.35; }
.main-card__rule { height: 1px; margin: 12px 0 10px; background: linear-gradient(90deg, rgba(120,146,190,.28), rgba(120,146,190,.06)); }
.main-card__facts { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: auto; }
.main-card__fact { display: flex; flex-direction: column; gap: 3px; }
.main-card__fact .k { font-size: 12.5px; color: #5b6f93; }
.main-card__fact .v { font-size: 19px; font-weight: 600; color: #16233f; letter-spacing: -.2px; }
.main-card__fact .s { font-size: 12px; color: #5b6f93; }

/* ---------- 下滑区卡片 ---------- */
.card { margin: 12px 18px 0; padding: 14px 18px; }
.card__head { display: flex; align-items: center; gap: 7px; font-size: 15px; color: #5b6f93; }
.card__head .bi { font-size: 15px; }
.card__title { font-size: 19px; font-weight: 700; color: #16233f; margin: 0; }

.alert {
  margin: 12px 18px 0; padding: 12px 16px;
  border-radius: 16px;
  background: linear-gradient(180deg, #fff7e8 0%, #fdefd6 100%);
  border: 1px solid #f6dcae;
  box-shadow: 0 6px 18px rgba(214,165,84,.14);
}
.alert__title { display: flex; align-items: center; gap: 8px; font-size: 16px; font-weight: 700; color: #7a3f04; }
.alert__pill { font-size: 12px; font-weight: 600; color: #9a5a08; background: #ffe2b4; border-radius: 999px; padding: 2px 8px; }
.alert__body { margin-top: 6px; font-size: 14.5px; line-height: 1.6; color: #4a3a22; }
.alert__src { margin-top: 2px; font-size: 13px; color: #8a7a5e; }

.aqi__value { display: flex; align-items: baseline; gap: 8px; margin: 6px 0 4px; }
.aqi__num { font-size: 30px; font-weight: 600; letter-spacing: -.6px; color: #16233f; }
.aqi__lv { font-size: 16px; font-weight: 600; color: #2f8f4e; }
.aqi__bar { position: relative; height: 6px; border-radius: 999px;
  background: linear-gradient(90deg, #4ecb6a 0%, #e9d23f 28%, #f0a03a 52%, #e05a4e 72%, #9a63c8 100%); }
.aqi__dot { position: absolute; top: 50%; width: 12px; height: 12px; margin-left: -6px; margin-top: -6px;
  border-radius: 50%; background: #fff; border: 2px solid #3f8f57; box-shadow: 0 1px 4px rgba(20,40,80,.25); }
.aqi__meta { margin-top: 8px; font-size: 14px; color: #5b6f93; }

.hours { display: grid; grid-template-columns: repeat(6, 1fr); gap: 2px; margin-top: 10px; }
.hour { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 4px 0 2px; }
.hour__label { font-size: 15px; color: #5b6f93; }
.hour__icon { font-size: 24px; color: #2f7bf0; line-height: 1.2; }
.hour__temp { font-size: 21px; font-weight: 600; color: #16233f; }
.seg { display: inline-flex; padding: 3px; border-radius: 999px; background: rgba(120,146,190,.14); }
.seg span { padding: 3px 10px; border-radius: 999px; font-size: 12px; color: #5b6f93; }
.seg .on { background: #fff; color: #1c2b4d; font-weight: 600; box-shadow: 0 1px 4px rgba(65,94,145,.18); }

.tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 12px 18px 0; }
.tile { padding: 12px 16px; }
.tile__head { display: flex; align-items: center; gap: 6px; font-size: 14px; color: #5b6f93; }
.tile__head .bi { font-size: 14px; }
.tile__value { margin-top: 2px; font-size: 27px; font-weight: 600; color: #16233f; letter-spacing: -.4px; }
.tile__value small { font-size: 14px; font-weight: 500; color: #5b6f93; margin-left: 4px; }
.tile__sub { margin-top: 2px; font-size: 13.5px; color: #5b6f93; }

.days { margin-top: 8px; }
.day { display: grid; grid-template-columns: 58px 52px 1fr 70px; align-items: center; gap: 8px; height: 38px; }
.day__name { font-size: 16px; font-weight: 600; color: #16233f; }
.day__pop { font-size: 14px; color: #2f7bf0; text-align: right; }
.day__lo { font-size: 14px; color: #5b6f93; text-align: right; }
.day__hi { font-size: 16px; font-weight: 600; color: #16233f; }
.day__bar { position: relative; height: 6px; border-radius: 999px; background: rgba(120,146,190,.16); }
.day__fill { position: absolute; top: 0; height: 6px; border-radius: 999px;
  background: linear-gradient(90deg, #47c46b 0%, #e3d14a 55%, #f0a03a 100%); }

.facts { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 12px 18px 0; }
.fact { padding: 12px 16px; }
.fact__label { font-size: 14px; color: #5b6f93; }
.fact__value { font-size: 24px; font-weight: 600; color: #16233f; margin-top: 2px; }
.fact__sub { font-size: 13.5px; color: #5b6f93; margin-top: 2px; }

.foot { margin: 12px 18px 0; font-size: 12.5px; color: #6b7b9a; line-height: 1.7; }

/* ---------- 底边 Liquid Glass 玻璃条 ---------- */
.dock {
  display: flex; align-items: center; justify-content: center;
  height: 52px; padding: 0 16px;
  border-radius: 16px;
  background: linear-gradient(145deg, rgba(255,255,255,.78), rgba(255,255,255,.52));
  -webkit-backdrop-filter: blur(18px) saturate(155%);
  backdrop-filter: blur(18px) saturate(155%);
  border: 1px solid rgba(255,255,255,.82);
  box-shadow: 0 8px 24px rgba(65,94,145,.14), inset 0 1px 0 rgba(255,255,255,.94);
}
.modal--first .dock { margin: 12px 18px 0; }
.modal--full .dock { margin: 16px 18px 0; }
.dock__hint { font-size: 14px; font-weight: 600; color: #256fef; letter-spacing: .3px; }
`;

function icon(name) { return `<i class="bi ${name}"></i>`; }

const hours = [
  ["现在", "bi-cloud-sun", "17°"],
  ["15时", "bi-cloud", "16°"],
  ["16时", "bi-cloud", "16°"],
  ["17时", "bi-cloud-rain", "15°"],
  ["18时", "bi-cloud-rain", "15°"],
  ["19时", "bi-cloud-rain", "14°"],
];

const days = [
  ["今天", "70%", 18, 25],
  ["明天", "20%", 18, 24],
  ["周五", "85%", 17, 23],
  ["周六", "60%", 17, 24],
  ["周日", "10%", 19, 26],
  ["周一", "0%", 19, 27],
  ["周二", "30%", 18, 25],
];
const LO = 17, HI = 27;

const bar = (lo, hi) => {
  const left = ((lo - LO) / (HI - LO)) * 100;
  const width = ((hi - lo) / (HI - LO)) * 100;
  return `<span class="day__fill" style="left:${left.toFixed(1)}%;width:${width.toFixed(1)}%"></span>`;
};

const HERO = `
    <div class="scene-hero">
      <div class="scene-hero__scrim"></div>
      <div class="scene-hero__place">${icon("bi-geo-alt-fill")} 海口四中 · 美兰区</div>
      <div class="scene-hero__stack">
        <span class="scene-hero__pill">多云</span>
        <div class="scene-hero__temp">17<span class="deg">°</span></div>
        <div class="scene-hero__mm">最高 17°&nbsp;&nbsp;最低 14°</div>
      </div>
    </div>`;

const sceneWithHero = sceneMarkup.replace(/<\/section>\s*$/, HERO + "\n</section>");

const BODY = `
<div class="modal {{MODAL_CLASS}}">
  <header class="top">
    <div class="top__title">海口四中 · 天气</div>
    <div class="top__right">
      <span class="live"><i></i>实时</span>
      <button class="refresh">${icon("bi-arrow-repeat")}</button>
    </div>
  </header>

  <nav class="tabs">
    <span class="tab tab--active">今日</span>
    <span class="tab">未来</span>
    <span class="tab">趋势</span>
    <span class="tab">空气</span>
    <span class="tab">设置</span>
  </nav>

  ${sceneWithHero}

  <section class="glass main-card">
    <div class="main-card__head">${icon("bi-droplet-fill")} 降水 <span>预计降水量 1.9 mm</span></div>
    <div class="main-card__row">
      <div class="main-card__big">70%</div>
      <div class="main-card__sub">
        <b>降水概率最高</b>
        <span>未来 6 小时内最高</span>
      </div>
    </div>
    <div class="main-card__rule"></div>
    <div class="main-card__facts">
      <div class="main-card__fact"><span class="k">体感温度</span><span class="v">15°</span><span class="s">实际 17°</span></div>
      <div class="main-card__fact"><span class="k">风力</span><span class="v">4 级</span><span class="s">东南风 · 阵风 6 级</span></div>
      <div class="main-card__fact"><span class="k">空气质量</span><span class="v">优 44</span><span class="s">国标 HJ 633</span></div>
      <div class="main-card__fact"><span class="k">湿度</span><span class="v">60%</span><span class="s">相对湿度</span></div>
    </div>
  </section>

  <section class="alert">
    <div class="alert__title">${icon("bi-exclamation-triangle-fill")} 海口市气象台发布暴雨橙色预警信号 <span class="alert__pill">另有 1 条</span></div>
    <div class="alert__body">预警生效中：海口市气象台发布暴雨橙色预警信号、寒冷蓝色预警</div>
    <div class="alert__src">海南省海口市气象台 · 12/30 09:00</div>
  </section>

  <section class="glass card">
    <div class="card__head">${icon("bi-lungs")} 空气质量（国标 HJ 633 · 六项）</div>
    <div class="aqi__value"><span class="aqi__num">44</span><span class="aqi__lv">优</span></div>
    <div class="aqi__bar"><span class="aqi__dot" style="left:14.7%"></span></div>
    <div class="aqi__meta">首要污染物：无 &nbsp;·&nbsp; O₃ 96 μg/m³</div>
  </section>

  <section class="glass card">
    <div class="card__head">${icon("bi-clock")} 未来 6 小时
      <span class="seg" style="margin-left:auto"><span class="on">气温</span><span>降水概率</span><span>降水量</span></span>
    </div>
    <div class="hours">
      ${hours.map(([l, ic, t]) => `<div class="hour"><span class="hour__label">${l}</span><span class="hour__icon">${icon(ic)}</span><span class="hour__temp">${t}</span></div>`).join("")}
    </div>
  </section>

  <div class="tiles">
    <section class="glass tile">
      <div class="tile__head">${icon("bi-wind")} 风力</div>
      <div class="tile__value">4 级</div>
      <div class="tile__sub">东南风 4 级 · 阵风 6 级</div>
    </section>
    <section class="glass tile">
      <div class="tile__head">${icon("bi-thermometer-half")} 体感温度</div>
      <div class="tile__value">15°</div>
      <div class="tile__sub">实际气温 17°</div>
    </section>
    <section class="glass tile">
      <div class="tile__head">${icon("bi-brightness-high")} 紫外线指数</div>
      <div class="tile__value">1.2<small>弱</small></div>
      <div class="tile__sub">今日最高 5.6（中等）</div>
    </section>
    <section class="glass tile">
      <div class="tile__head">${icon("bi-cloud")} 湿度 · 云量</div>
      <div class="tile__value">60%<small>/ 2%</small></div>
      <div class="tile__sub">日出 07:12 · 日落 18:09</div>
    </section>
  </div>

  <section class="glass card">
    <div class="card__head">${icon("bi-sun")} <span class="card__title">未来 7 天</span><span style="margin-left:auto">最低 / 最高</span></div>
    <div class="days">
      ${days.map(([n, p, lo, hi]) => `<div class="day"><span class="day__name">${n}</span><span class="day__pop">${icon("bi-droplet")} ${p}</span><span class="day__bar">${bar(lo, hi)}</span><span><span class="day__lo">${lo}°</span> <span class="day__hi">${hi}°</span></span></div>`).join("")}
    </div>
  </section>

  <div class="facts">
    <section class="glass fact"><div class="fact__label">湿度</div><div class="fact__value">60%</div><div class="fact__sub">相对湿度</div></section>
    <section class="glass fact"><div class="fact__label">紫外线</div><div class="fact__value">1.2 <small style="font-size:13px;font-weight:500;color:#5b6f93">弱</small></div><div class="fact__sub">今日最高 5.6（中等）</div></section>
    <section class="glass fact"><div class="fact__label">日出 · 日落</div><div class="fact__value">07:12 · 18:09</div><div class="fact__sub">当地时间</div></section>
    <section class="glass fact"><div class="fact__label">云量</div><div class="fact__value">2%</div><div class="fact__sub">天空遮盖比例</div></section>
  </div>


  <footer class="dock">
    <div class="dock__hint">↓ 下滑查看更多</div>
  </footer>
</div>
`;

const ICON_FONT = `
@font-face {
  font-family: "AnnoWeather Bootstrap Icons";
  src: url("bootstrap-icons.woff2") format("woff2");
  font-weight: 400; font-style: normal; font-display: block;
}
.bi { display: inline-block; font-family: "AnnoWeather Bootstrap Icons" !important; font-style: normal; font-weight: 400 !important; line-height: 1; vertical-align: -0.125em; }
.bi-arrow-repeat::before { content: "\\f130"; }
.bi-geo-alt-fill::before { content: "\\f3e7"; }
.bi-droplet-fill::before { content: "\\f30b"; }
.bi-droplet::before { content: "\\f30d"; }
.bi-exclamation-triangle-fill::before { content: "\\f33a"; }
.bi-lungs::before { content: "\\f800"; }
.bi-clock::before { content: "\\f293"; }
.bi-cloud-sun::before { content: "\\f2be"; }
.bi-cloud::before { content: "\\f2c1"; }
.bi-cloud-rain::before { content: "\\f2b6"; }
.bi-cloud-rain-heavy::before { content: "\\f2b5"; }
.bi-wind::before { content: "\\f61d"; }
.bi-thermometer-half::before { content: "\\f5cd"; }
.bi-brightness-high::before { content: "\\f1d2"; }
.bi-sun::before { content: "\\f5a2"; }
`;

function html(modClass) {
  var idxAlert = BODY.indexOf('<section class="alert">');
  var idxDock = BODY.indexOf('<footer class="dock">');
  var body = (modClass === 'modal--first')
    ? BODY.slice(0, idxAlert) + BODY.slice(idxDock)
    : BODY;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>anno-weather 预览 v2</title>
<style>${ICON_FONT}${BASE_CSS}${sceneCss}</style>
</head><body>
<div class="anno-weather-ui">
${body.replace("{{MODAL_CLASS}}", modClass)}
</div>
<script>
window.addEventListener('load', function () {
  var q = function (s) { var e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top) + '/' + Math.round(e.getBoundingClientRect().height) : '-'; };
  var m = ['top=' + q('.top'), 'tabs=' + q('.tabs'), 'scene=' + q('.awc-scene'), 'main=' + q('.main-card'), 'alert=' + q('.alert'), 'dock=' + q('.dock'), 'doc=' + document.documentElement.scrollHeight + ' modalBottom=' + Math.round(document.querySelector('.modal').getBoundingClientRect().bottom)];
  var pre = document.createElement('pre'); pre.id = '__metrics'; pre.style.display = 'none'; pre.textContent = m.join(' | ');
  document.body.appendChild(pre);
});
</script>
</body></html>`;
}

fs.writeFileSync(path.join(DIR, "v2-first.html"), html("modal--first"));
fs.writeFileSync(path.join(DIR, "v2-full.html"), html("modal--full"));
console.log("written v2-first.html / v2-full.html");
