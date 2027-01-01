/**
 * 官方气象预警（中国气象局 NMC）——原样转述，不做任何改写或建议。
 * ---------------------------------------------------------------------------
 * 移植自 class-rain 的 alarm.ts（同一套「三道关」，见 docs/handoff/team-audience-research.md）：
 *   1) 发布单位是本地台（海口市 / 美兰区 / 海南省气象台）；
 *   2) 现象与在校学生有关（海上类挡掉，台风例外）；
 *   3) 正文影响范围覆盖所在地（正文点名海口或美兰；只提别的市县 / 只提高速路段 → 丢）。
 * 第 3 道关缺正文时不能算通过：标 `scope: "unverified"`（页面会写明「范围未核实」）。
 *
 * 口径：**官方预警只原样转述**（标题 = 发布台站 + 预警名 + 发布时间），不追加行动指令。
 * 网络全走注入：`httpJson` 取列表、`httpText` 取详情页（没有就只按发布单位初判）。
 * 失败要显式返回 `{ ok: false }`，绝不能用空数组冒充「今天没有预警」。
 */

export const ALARM_API = "https://www.nmc.cn/rest/findAlarm";
export const ALARM_DETAIL = "https://m.nmc.cn/publish/alarm/%s.html";

export const ALARM_CITY = "海口";
export const ALARM_DISTRICT = "美兰";
export const ALARM_PROVINCE = "海南";

export const ALARM_LEVELS = ["红色", "橙色", "黄色", "蓝色"] as const;

/** 与在校学生无关的海上类现象（台风例外） */
export const ALARM_IRRELEVANT = [
  "海上",
  "海区",
  "渔场",
  "航线",
  "港口",
  "琼州海峡",
  "海浪",
  "风暴潮",
];
/** 面向交通 / 海上作业的表述 */
export const ALARM_OFFTOPIC = [
  "交通气象",
  "高速公路",
  "高速",
  "路段",
  "港口",
  "码头",
  "机场",
  "航线",
  "渔场",
  "海区",
  "海面",
  "海上",
  "琼州海峡",
  "海浪",
  "风暴潮",
  "港区",
  "轮渡",
  "船舶",
];
const ALARM_LAND = ["陆地"];
const HAIKOU_DISTRICTS = ["秀英", "龙华", "琼山", "美兰"];
const ALARM_OTHER_PLACES = [
  "三亚",
  "儋州",
  "琼海",
  "文昌",
  "万宁",
  "五指山",
  "东方",
  "澄迈",
  "定安",
  "屯昌",
  "临高",
  "白沙",
  "昌江",
  "乐东",
  "陵水",
  "保亭",
  "琼中",
  "三沙",
  "西沙",
];

/** 最多抓几条预警正文（再多也没有意义，且要控请求数） */
export const ALARM_BODY_MAX = 8;

export type AlarmScope = "verified" | "unverified";

/** 一条官方预警（原样） */
export interface AlarmItem {
  id: string;
  /** NMC 原标题，如「海南省海口市气象台发布暴雨橙色预警信号」 */
  title: string;
  /** 发布台站 */
  issuer: string;
  /** 预警名 + 级别，如「暴雨橙色预警信号」 */
  signal: string;
  /** 级别：「红色 / 橙色 / 黄色 / 蓝色」，识别不到为空串 */
  level: string;
  /** 发布时间（NMC 原样，如 2026/11/14 03:10） */
  time: string;
  /** 正文（原样）；没抓到为空串 */
  body: string;
  /** 正文是否核实过影响范围 */
  scope: AlarmScope;
}

export type AlarmResult =
  | { ok: true; items: AlarmItem[] }
  | { ok: false; reason: string };

/** 只取预警名字符串（去掉发布单位） */
export function alarmSplit(title: string): [issuer: string, signal: string] {
  const s = String(title || "").trim();
  const m = s.match(/^(.*?)发布(.+)$/);
  if (!m) return ["", s];
  return [m[1].trim(), m[2].trim()];
}

/** 影响范围是否覆盖插件所在地（海口 / 美兰）；正文缺省时按发布单位判断 */
export function scopeOk(issuer: string, body: string, signal: string): boolean {
  const city = ALARM_CITY;
  const district = ALARM_DISTRICT;
  const prov = ALARM_PROVINCE;
  const others = HAIKOU_DISTRICTS.filter((d) => d !== district);
  const text = String(body || "");

  if (text) {
    if (text.indexOf(district) >= 0 || text.indexOf(city) >= 0) return true;
    if (signal.indexOf("台风") >= 0) return true;
    if (others.some((d) => text.indexOf(d) >= 0)) return false;
    if (ALARM_OTHER_PLACES.some((p) => text.indexOf(p) >= 0)) return false;
    const hasOff = ALARM_OFFTOPIC.some((k) => text.indexOf(k) >= 0);
    const hasLand = ALARM_LAND.some((k) => text.indexOf(k) >= 0);
    if (hasOff && !hasLand) return false;
    if (text.indexOf(prov) >= 0 || text.indexOf("全省") >= 0 || text.indexOf("我省") >= 0) {
      return true;
    }
  }
  if (issuer.indexOf(district) >= 0) return true;
  if (others.some((d) => issuer.indexOf(d) >= 0)) return false;
  if (issuer.indexOf(city) >= 0) return true;
  if (issuer.indexOf(prov + "省气象") === 0) return true;
  return false;
}

/** 三道关（正文缺省时第 3 关按发布单位兜底） */
export function alarmKeep(issuer: string, signal: string, body: string): boolean {
  if (!issuer) return false;
  const local =
    issuer.indexOf(ALARM_DISTRICT) >= 0 ||
    issuer.indexOf(ALARM_CITY) >= 0 ||
    issuer.indexOf(ALARM_PROVINCE + "省气象") === 0;
  if (!local) return false;
  if (
    signal.indexOf("台风") < 0 &&
    ALARM_IRRELEVANT.some((k) => signal.indexOf(k) >= 0)
  ) {
    return false;
  }
  return scopeOk(issuer, body, signal);
}

function levelOf(signal: string): string {
  for (const lv of ALARM_LEVELS) {
    if (signal.indexOf(lv) >= 0) return lv;
  }
  return "";
}

/** 从 NMC 详情页 HTML 里取正文那一句（原样，不改写） */
export function alarmBodyFromHtml(html: string): string {
  const text = String(html || "")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
  const m = text.match(
    /发布([^：:]{0,24}预警信号)[：:]\s*([\s\S]{6,600}?)(?:\s分享|\s防御指南|$)/,
  );
  return m ? m[2].trim() : "";
}

interface Candidate extends AlarmItem {
  scope: AlarmScope;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * 解析 NMC 列表响应 → 候选预警（已过第 1、2 关与按发布单位的第 3 关初判）。
 * 结构异常必须抛错（调用方据此走「保留上次预警 / 标不可用」），
 * 只有 `page.list` 真的是数组（哪怕是空数组）才算「今天没有预警」。
 */
export function parseAlarmList(payload: unknown): Candidate[] {
  const root = isRecord(payload) ? payload : {};
  const data = isRecord(root.data) ? root.data : {};
  const page = isRecord(data.page) ? data.page : null;
  if (!page || !Array.isArray(page.list)) {
    throw new Error("预警数据结构异常");
  }
  const list = page.list as unknown[];
  const candidates: Candidate[] = [];
  for (const raw of list) {
    if (!isRecord(raw)) continue;
    const title = String(raw.title ?? "").trim();
    if (!title) continue;
    if (title.indexOf("解除") >= 0 || title.indexOf("撤销") >= 0) continue;
    const [issuer, signal] = alarmSplit(title);
    if (!alarmKeep(issuer, signal, "")) continue;
    candidates.push({
      id: String(raw.alertid ?? ""),
      title,
      issuer,
      signal,
      level: levelOf(signal),
      time: String(raw.issuetime ?? ""),
      body: "",
      scope: "unverified",
    });
  }
  candidates.sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
  candidates.sort((a, b) => {
    const ia = ALARM_LEVELS.indexOf(a.level as (typeof ALARM_LEVELS)[number]);
    const ib = ALARM_LEVELS.indexOf(b.level as (typeof ALARM_LEVELS)[number]);
    return (ia < 0 ? 9 : ia) - (ib < 0 ? 9 : ib);
  });
  return candidates;
}

export interface AlarmDeps {
  /** 拉列表：返回 `{ ok, value }`（与 client.ts 的 HttpJson 同形） */
  httpJson: (url: string, timeoutMs?: number) => Promise<
    { ok: true; value: unknown } | { ok: false; reason: string }
  >;
  /** 拉详情页 HTML 文本；没有注入时只用列表信息（范围标未核实） */
  httpText?: (url: string, timeoutMs?: number) => Promise<
    { ok: true; value: string } | { ok: false; reason: string }
  >;
  /** 详情页总等待上限（ms），到点没回来的按「范围未核实」处理 */
  bodyGateMs?: number;
}

const LIST_TIMEOUT_MS = 6000;
const BODY_TIMEOUT_MS = 4500;

/** 抓官方预警：任一步失败都返回 `{ ok:false }`，绝不冒充「无预警」 */
export async function fetchAlarms(deps: AlarmDeps): Promise<AlarmResult> {
  const url =
    `${ALARM_API}?pageNo=1&pageSize=30&signaltype=&signallevel=` +
    `&province=${encodeURIComponent(ALARM_PROVINCE)}`;

  let listResult: Awaited<ReturnType<AlarmDeps["httpJson"]>>;
  try {
    listResult = await deps.httpJson(url, LIST_TIMEOUT_MS);
  } catch (error) {
    return { ok: false, reason: `预警接口异常：${String(error)}` };
  }
  if (!listResult.ok) return { ok: false, reason: `预警接口失败：${listResult.reason}` };

  let candidates: Candidate[];
  try {
    candidates = parseAlarmList(listResult.value);
  } catch (error) {
    return { ok: false, reason: `预警数据解析失败：${String(error)}` };
  }

  const head = candidates.slice(0, ALARM_BODY_MAX);
  const tail = candidates.slice(ALARM_BODY_MAX);

  if (deps.httpText && head.length > 0) {
    const gateMs = deps.bodyGateMs ?? 6000;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const gate = new Promise<Array<string>>((resolve) => {
      timer = setTimeout(() => resolve(head.map(() => "")), gateMs);
    });
    const bodies = await Promise.race([
      Promise.all(
        head.map((item) =>
          deps
            .httpText!(ALARM_DETAIL.replace("%s", encodeURIComponent(item.id)), BODY_TIMEOUT_MS)
            .then((res) => (res.ok ? alarmBodyFromHtml(res.value) : ""))
            .catch(() => ""),
        ),
      ),
      gate,
    ]);
    if (timer) clearTimeout(timer);
    head.forEach((item, index) => {
      item.body = bodies[index] || "";
      item.scope = item.body ? "verified" : "unverified";
    });
  }

  const items: AlarmItem[] = [];
  for (const item of [...head, ...tail]) {
    if (item.body) {
      if (!scopeOk(item.issuer, item.body, item.signal)) continue;
    } else if (!scopeOk(item.issuer, "", item.signal)) {
      continue;
    }
    items.push({
      id: item.id,
      title: item.title,
      issuer: item.issuer,
      signal: item.signal,
      level: item.level,
      time: item.time,
      body: item.body,
      scope: item.body ? "verified" : "unverified",
    });
  }
  return { ok: true, items };
}

/** 「2026/11/14 03:10」→ 当天只留时刻，跨天留「11/14 03:10」；解析失败原样返回 */
export function alarmTimeText(time: string, now: Date = new Date()): string {
  const s = String(time || "").trim();
  const m = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}:\d{2})$/);
  if (!m) return s;
  if (
    Number(m[1]) === now.getFullYear() &&
    Number(m[2]) === now.getMonth() + 1 &&
    Number(m[3]) === now.getDate()
  ) {
    return m[4];
  }
  return `${m[2]}/${m[3]} ${m[4]}`;
}
