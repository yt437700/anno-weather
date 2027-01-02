/**
 * 官方气象预警 —— 和风天气 Weather Alert API v1（原样转述，不改写标题/正文）。
 * ---------------------------------------------------------------------------
 * 依据（官方文档 https://dev.qweather.com/docs/api/warning/weather-alert/ 与 alert-guide）：
 *   - 接口：GET {apiHost}/weatheralert/v1/current/{latitude}/{longitude}?localTime=true
 *   - 认证：请求头 X-QW-Api-Key: <API KEY>（不要同时传 key= 查询参数，官方明确混用会失败）。
 *   - 凭据隔离：apiHost / apiKey 只从运行环境变量 QWEATHER_API_HOST / QWEATHER_API_KEY 读取。
 *     不打包进源码、不编译进产物（编译器不会碰到凭据文件，产物目录 0 密钥），也不使用 fs 读文件。
 *     未配齐时返回 kind="config"，不发请求、不盲重试，普通天气数据照常工作。
 *   - 响应结构：metadata.{tag, zeroResult, attributions} + alerts[]（zeroResult 在 metadata 里；
 *     无预警时也可能直接返回 alerts: []，两者都视为「成功且无预警」，同时兼容顶层 zeroResult）。
 *   - 时效过滤：剔除 messageType.code === "cancel"、被其它项 supersedes 的旧 id、expireTime <= nowMs 的项；
 *     nowMs 默认取 Date.now()（保证真实运行路径同样过滤过期预警）。按红→橙→黄→蓝、同级发布时间降序排列。
 *   - 错误分类：kind 区分 config / auth / rate-limit / transient，供 service.ts 做限流退避，
 *     避免 401/403/429 后跟着天气重试循环持续打接口（官方警告持续错误请求可能冻结账号）。
 *   - 归因：metadata.attributions 原样保存在 state.alarms.attributions，由设置页来源区展示。
 *   - 两种数据源（自动选择）：
 *       ① 直连和风 v1：设了环境变量 QWEATHER_API_KEY + QWEATHER_API_HOST 时使用（最实时，按坐标查）；
 *       ② 公告栏方（yt437700）公共预警镜像：免 Key、免鉴权，按中文城市名取 {base}{城市}.json，
 *          结构与和风 v1 相同（metadata/alerts），CDN 缓存 5–30 分钟（可加 ?t=时间戳），
 *          当前支持：海口、防城港、福州、乌鲁木齐米东区。
 *       没配置任何 Key 时默认走②；可用环境变量 WEATHER_ALARM_SOURCE=qweather|mirror 强制指定，
 *       WEATHER_ALARM_MIRROR_BASE 可覆盖镜像基地址。
 */

import { DEFAULT_LOCATION, defaultHttpJson, type HttpJson } from "./client";

export interface QWeatherCredentials {
  /** 控制台分配的项目专属 API Host，如 https://abcxyz.qweatherapi.com（末尾不带 /） */
  apiHost: string;
  /** 控制台创建的 API Key */
  apiKey: string;
}

/**
 * 从运行环境变量读取凭据（绝不打包进代码或编译产物，绝不读本地文件系统）：
 *   QWEATHER_API_HOST / QWEATHER_API_KEY
 * 依据：和风官方《安全指南》「不要在代码中共享」——将凭据存储在环境变量中可避免泄露；
 *       维护者要求「别把计费 Key 写进插件里」，而 tsc 会把 src 下的 .ts 凭据文件编译进产物，
 *       因此运行时只认环境变量。换 Key 只需改环境变量重启进程，无需重新编译。
 */
export function qweatherCredentials(): QWeatherCredentials {
  const env = process && process.env ? process.env : {};
  return {
    apiHost: String(env.QWEATHER_API_HOST || env.QW_API_HOST || "").trim().replace(/\/+$/, ""),
    apiKey: String(env.QWEATHER_API_KEY || env.QW_API_KEY || "").trim(),
  };
}

export const ALARM_SOURCE_NAME = "和风天气";
export const ALARM_SOURCE_NOTE = `预警数据：${ALARM_SOURCE_NAME}`;

export const ALARM_LEVELS = ["红色", "橙色", "黄色", "蓝色"] as const;

export type AlarmScope = "verified" | "unverified";
export type AlarmErrorKind = "config" | "auth" | "rate-limit" | "transient";
export type AlarmDataSource = "qweather" | "mirror";

/** 一条官方预警（字段保持与原视图层兼容，正文原样保留） */
export interface AlarmItem {
  id: string;
  /** 预警标题（和风 headline 原样） */
  title: string;
  /** 发布机构（senderName） */
  issuer: string;
  /** 预警名 + 级别 */
  signal: string;
  /** 级别：「红色 / 橙色 / 黄色 / 蓝色」 */
  level: string;
  /** 发布时间「YYYY/MM/DD HH:mm」 */
  time: string;
  /** 预警详情正文（description 原样） */
  body: string;
  /** 坐标直查当地生效预警 */
  scope: AlarmScope;
  instruction?: string;
  colorCode?: string;
}

export type AlarmResult =
  | { ok: true; items: AlarmItem[]; attributions: string[]; source?: AlarmDataSource }
  | { ok: false; reason: string; kind: AlarmErrorKind };

export interface AlarmDeps {
  httpJson?: HttpJson;
  latitude?: number;
  longitude?: number;
  /** 当前地点名（镜像按中文城市名查询；缺省取 DEFAULT_LOCATION.city） */
  city?: string;
  /** 地点时区（把带时区的发布时间换算成当地时间展示；缺省 Asia/Shanghai） */
  timezone?: string;
  /** 数据源强制指定；缺省自动（有和风凭据→qweather，否则→mirror） */
  source?: AlarmDataSource;
  /** 凭据覆盖（测试用；默认读运行环境变量 QWEATHER_API_HOST / QWEATHER_API_KEY） */
  credentials?: QWeatherCredentials;
  /** 镜像基地址覆盖（测试用；默认 ALARM_MIRROR_BASE / 环境变量 WEATHER_ALARM_MIRROR_BASE） */
  mirrorBase?: string;
  /** 镜像请求是否带 ?t= 时间戳破 CDN 缓存（默认 false；也可用环境变量 WEATHER_ALARM_MIRROR_CACHE_BUST=1 强制开启） */
  mirrorCacheBust?: boolean;
  nowMs?: number;
}

const REQUEST_TIMEOUT_MS = 6000;
/**
 * 预警镜像请求超时（毫秒）。实测镜像源站延迟抖动很大：0.8s ~ 21s 都出现过，
 * 和风直连的 6 秒超时不够用，单独给 15 秒。
 */
const ALARM_MIRROR_TIMEOUT_MS = 15000;
const DEFAULT_LAT = 20.03;
const DEFAULT_LON = 110.37;

/**
 * 公告栏方（yt437700）维护的公共预警镜像（免 Key、免鉴权，CDN 缓存 5–30 分钟动态调整）。
 * 路径：{base}{URL 编码的中文城市名}.json，结构 = 和风 Weather Alert v1（metadata + alerts）。
 * 2027-01-02 维护者提供：当前支持 海口 / 防城港 / 福州 / 乌鲁木齐米东区。
 * 镜像返回的 issuedTime 等是 UTC（Z 结尾），展示时需换算成当地时间。
 */
export const ALARM_MIRROR_BASE =
  "https://api-chn-1.theflashstar.com/api/wallpaperapi/200914/Weather_warning/";

/** 镜像支持的中文城市名（按长度降序，匹配城市名时长的优先） */
export const ALARM_MIRROR_CITIES: readonly string[] = ["乌鲁木齐米东区", "防城港", "福州", "海口"];

/** 从地点名（如「海口美兰区」）解析出镜像支持的中文城市名；不在支持列表返回 null */
export function resolveMirrorCity(locationCity: string): string | null {
  const city = String(locationCity || "").replace(/\s+/g, "");
  if (!city) return null;
  for (const candidate of ALARM_MIRROR_CITIES) {
    if (city.includes(candidate)) return candidate;
  }
  return null;
}

/** 镜像基地址（环境变量 WEATHER_ALARM_MIRROR_BASE 可覆盖；保证以 / 结尾） */
export function alarmMirrorBase(): string {
  const env = process && process.env ? process.env : {};
  const base = String(env.WEATHER_ALARM_MIRROR_BASE || ALARM_MIRROR_BASE).trim();
  return base.endsWith("/") ? base : base + "/";
}

/** 拼镜像 URL：{base}{encodeURIComponent(city)}.json[?t=时间戳] */
export function buildAlarmMirrorUrl(
  city: string,
  opts: { base?: string; cacheBust?: number } = {},
): string {
  const base = String(opts.base || alarmMirrorBase()).trim();
  const withSlash = base.endsWith("/") ? base : base + "/";
  const url = `${withSlash}${encodeURIComponent(city)}.json`;
  return typeof opts.cacheBust === "number" && opts.cacheBust > 0 ? `${url}?t=${opts.cacheBust}` : url;
}

/** 校验专属 API Host：https、无 query/hash、非即将停服的公共域名 */
export function validateApiHost(apiHost: string): { ok: true; host: string } | { ok: false; reason: string } {
  const host = String(apiHost || "").trim().replace(/\/+$/, "");
  if (!host) {
    return { ok: false, reason: "未配置和风 API Host（环境变量 QWEATHER_API_HOST 填控制台专属 API Host）" };
  }
  if (!/^https:\/\/[a-z0-9](?:[a-z0-9-]*\.)+[a-z]{2,}(?::\d{2,5})?(?:\/[a-zA-Z0-9._~/-]*)?$/i.test(host)) {
    return { ok: false, reason: "和风 API Host 格式不正确（应形如 https://xxxx.qweatherapi.com）" };
  }
  const hostname = host.slice("https://".length).split(/[/:]/)[0].toLowerCase();
  if (hostname === "devapi.qweather.com" || hostname === "api.qweather.com" || hostname === "geoapi.qweather.com") {
    return {
      ok: false,
      reason: "和风公共域名（devapi/api.qweather.com）已进入停服计划，请填写控制台「设置 → API Host」里的专属域名",
    };
  }
  return { ok: true, host };
}

/** 和风 color.code → 国标四色名称 */
export function colorCodeToLevel(colorCode: unknown): string {
  switch (String(colorCode || "").toLowerCase()) {
    case "red":
      return "红色";
    case "orange":
    case "amber":
      return "橙色";
    case "yellow":
      return "黄色";
    case "blue":
      return "蓝色";
    default:
      return "";
  }
}

function levelFromText(text: string): string {
  const m = text.match(/(红色|橙色|黄色|蓝色)/);
  return m ? m[1] : "";
}

/** 用 Intl 把时间戳格式化成指定时区的「YYYY/MM/DD HH:mm」；失败返回 null */
function formatLocalTime(ms: number, timeZone: string): string | null {
  try {
    const fmt = new Intl.DateTimeFormat("zh-CN", {
      timeZone: timeZone || "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const parts = fmt.formatToParts(new Date(ms));
    const get = (type: string): string => {
      const hit = parts.find((it) => it.type === type);
      return hit ? hit.value : "";
    };
    const year = get("year");
    const month = get("month");
    const day = get("day");
    let hour = get("hour");
    const minute = get("minute");
    if (!year || !month || !day || !hour || !minute) return null;
    if (hour === "24") hour = "00";
    return `${year}/${month}/${day} ${hour}:${minute}`;
  } catch {
    return null;
  }
}

/**
 * ISO 时间 → 当地时间文本「YYYY/MM/DD HH:mm」。
 * - 带时区（Z / +08:00 等）：先解析成时间戳，再换算到地点时区（镜像给的是 UTC 的 Z，直连和风给 +08:00）；
 * - 不带时区（已经是当地时间文本）：原样整理成统一格式；
 * - 解析失败：原样返回。
 */
function isoToLocalText(iso: string, timeZone: string = "Asia/Shanghai"): string {
  const raw = String(iso || "").trim();
  if (!raw) return "";
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) {
      const text = formatLocalTime(ms, timeZone);
      if (text) return text;
    }
  }
  const m = raw.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})[ T](\d{1,2}):(\d{2})/);
  if (m) {
    const pad = (x: string) => String(x).padStart(2, "0");
    return `${m[1]}/${pad(m[2])}/${pad(m[3])} ${pad(m[4])}:${m[5]}`;
  }
  return raw;
}

function levelRank(level: string): number {
  const idx = ALARM_LEVELS.indexOf(level as (typeof ALARM_LEVELS)[number]);
  return idx < 0 ? 9 : idx;
}

interface RawAlert {
  id?: unknown;
  senderName?: unknown;
  headline?: unknown;
  description?: unknown;
  instruction?: unknown;
  issuedTime?: unknown;
  expireTime?: unknown;
  eventType?: { name?: unknown } | null;
  color?: { code?: unknown } | null;
  messageType?: { code?: unknown; supersedes?: unknown } | null;
}

/**
 * 解析和风 Weather Alert v1 响应：
 *   - 结构异常（非对象、非 zeroResult 却缺 alerts 数组）抛错，由调用方转为 ok:false；
 *   - zeroResult 识别 metadata.zeroResult（兼容顶层 zeroResult）；
 *   - 过滤 cancel / 被取代 / expireTime <= nowMs（nowMs 缺省取 Date.now()）；
 *   - 按红→橙→黄→蓝、同级发布时间降序排序。
 */
export function parseQWeatherAlerts(
  payload: unknown,
  nowMs: number = Date.now(),
  timeZone: string = "Asia/Shanghai",
): { items: AlarmItem[]; attributions: string[] } {
  if (!payload || typeof payload !== "object") throw new Error("响应不是对象");
  const root = payload as {
    metadata?: { attributions?: unknown; zeroResult?: unknown };
    alerts?: unknown;
    zeroResult?: unknown;
  };
  const metadata = root.metadata && typeof root.metadata === "object" ? root.metadata : {};
  const attributions = Array.isArray(metadata.attributions)
    ? metadata.attributions.filter((x): x is string => typeof x === "string" && x.trim() !== "")
    : [];
  const zeroResult = metadata.zeroResult === true || root.zeroResult === true;

  if (!Array.isArray(root.alerts)) {
    if (zeroResult) return { items: [], attributions };
    throw new Error("响应缺少 alerts 数组");
  }

  const rawList = root.alerts as RawAlert[];
  const superseded = new Set<string>();
  for (const raw of rawList) {
    const list = raw && typeof raw === "object" ? raw.messageType?.supersedes : undefined;
    if (Array.isArray(list)) {
      for (const id of list) superseded.add(String(id));
    }
  }

  const entries: Array<{ item: AlarmItem; issuedMs: number; order: number }> = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const raw = rawList[i];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("预警条目格式异常");
    const msgType = raw.messageType || {};
    if (String(msgType.code || "").toLowerCase() === "cancel") continue;
    const id = String(raw.id ?? `qw-${i}`);
    if (superseded.has(id)) continue;
    const expireMs = typeof raw.expireTime === "string" ? Date.parse(raw.expireTime) : NaN;
    if (Number.isFinite(expireMs) && expireMs <= nowMs) continue;

    const issuer = String(raw.senderName ?? "").trim();
    const headline = typeof raw.headline === "string" ? raw.headline.trim() : "";
    const body = typeof raw.description === "string" ? raw.description.trim() : "";
    const eventName = typeof raw.eventType?.name === "string" ? raw.eventType.name.trim() : "";
    if (!headline && !body && !eventName) throw new Error("预警条目缺少有效内容");
    const colorCode = String(raw.color?.code ?? "").trim().toLowerCase();
    const level = colorCodeToLevel(colorCode) || levelFromText(`${headline} ${body}`);
    const title = headline || `${issuer}${eventName}${level}预警信号`;
    const signal = eventName ? `${eventName}${level}预警信号` : headline;
    const issuedMs = typeof raw.issuedTime === "string" ? Date.parse(raw.issuedTime) : NaN;

    entries.push({
      order: i,
      issuedMs: Number.isFinite(issuedMs) ? issuedMs : 0,
      item: {
        id,
        title,
        issuer,
        signal,
        level,
        time: isoToLocalText(String(raw.issuedTime ?? ""), timeZone),
        body,
        scope: "verified",
        instruction: typeof raw.instruction === "string" ? raw.instruction : "",
        colorCode,
      },
    });
  }

  entries.sort((a, b) => {
    const d = levelRank(a.item.level) - levelRank(b.item.level);
    if (d !== 0) return d;
    if (b.issuedMs !== a.issuedMs) return b.issuedMs - a.issuedMs;
    return a.order - b.order;
  });

  return { items: entries.map((e) => e.item), attributions };
}

function classifyHttpFailure(reason: string): AlarmErrorKind {
  if (/^HTTP 404\b/.test(reason)) return "config";
  if (/^HTTP 40[13]\b/.test(reason)) return "auth";
  if (/^HTTP 429\b/.test(reason)) return "rate-limit";
  return "transient";
}

/** 抓取当地生效预警（单次请求）。任何失败显式返回 { ok:false, reason, kind }，绝不冒充无预警 */
/**
 * 选数据源：显式 deps.source 优先；其次环境变量 WEATHER_ALARM_SOURCE=qweather|mirror；
 * 否则自动：有和风凭据（凭据对象或环境变量 Key/Host）→ qweather（直连、最实时）；没有 → mirror（免 Key 镜像）。
 */
export function chooseAlarmDataSource(deps: AlarmDeps = {}): AlarmDataSource {
  if (deps.source) return deps.source;
  const env = process && process.env ? process.env : {};
  const forced = String(env.WEATHER_ALARM_SOURCE || "").trim().toLowerCase();
  if (forced === "qweather" || forced === "mirror") return forced;
  if (deps.credentials) return "qweather";
  const cred = qweatherCredentials();
  if (cred.apiKey || cred.apiHost) return "qweather";
  return "mirror";
}

/** 直连和风 Weather Alert v1（需要环境变量或 deps.credentials 提供 Host + Key）。失败显式返回 { ok:false, reason, kind } */
export async function fetchAlarmsFromQWeather(deps: AlarmDeps = {}): Promise<AlarmResult> {
  const cred = deps.credentials ?? qweatherCredentials();
  if (!cred.apiKey) {
    return {
      ok: false,
      kind: "config",
      reason: `未配置${ALARM_SOURCE_NAME} API Key（环境变量 QWEATHER_API_KEY / QWEATHER_API_HOST）`,
    };
  }
  const hostCheck = validateApiHost(cred.apiHost);
  if (!hostCheck.ok) {
    return { ok: false, kind: "config", reason: hostCheck.reason };
  }

  const rawLat = deps.latitude ?? DEFAULT_LAT;
  const rawLon = deps.longitude ?? DEFAULT_LON;
  const lat = Number.isFinite(rawLat) ? rawLat : DEFAULT_LAT;
  const lon = Number.isFinite(rawLon) ? rawLon : DEFAULT_LON;
  const url =
    `${hostCheck.host}/weatheralert/v1/current/${lat.toFixed(2)}/${lon.toFixed(2)}` +
    `?localTime=true`;

  const http = deps.httpJson ?? defaultHttpJson;
  let result: Awaited<ReturnType<HttpJson>>;
  try {
    // 只放 X-QW-Api-Key 请求头，不同时传 key= 查询参数（官方：混用认证会失败）
    result = await http(url, REQUEST_TIMEOUT_MS, {
      accept: "application/json",
      "X-QW-Api-Key": cred.apiKey,
    });
  } catch {
    // 第三方网络异常可能包含完整请求头，不能回传到状态或宿主日志。
    return { ok: false, kind: "transient", reason: "预警接口请求异常" };
  }
  if (!result.ok) {
    const kind = classifyHttpFailure(result.reason);
    const hint =
      kind === "auth"
        ? "（鉴权/权限或额度失败，已暂停频繁重试，请检查 Key、Host 与控制台额度）"
        : kind === "rate-limit"
          ? "（触发频率或每日限额，将延后重试）"
          : "";
    const code = /^HTTP \d{3}\b/.exec(result.reason)?.[0];
    return { ok: false, kind, reason: `预警接口失败：${code ?? "网络或响应异常"}${hint}` };
  }

  try {
    const nowMs = deps.nowMs ?? Date.now();
    const parsed = parseQWeatherAlerts(result.value, nowMs, deps.timezone);
    return { ok: true, items: parsed.items, attributions: parsed.attributions, source: "qweather" };
  } catch (error) {
    return { ok: false, kind: "transient", reason: `预警数据解析失败：${String(error)}` };
  }
}

/**
 * 公告栏方（yt437700）公共预警镜像：按中文城市名 GET {mirrorBase}{城市}.json（免 Key、免鉴权）。
 * 支持城市见 ALARM_MIRROR_CITIES；返回结构与和风 v1 相同（时间字段是 UTC 的 Z，展示时会换算成当地时间）。
 * 城市不在支持列表时返回 kind="config"（不盲试其它城市，不伪造空结果）。
 */
export async function fetchAlarmsFromMirror(deps: AlarmDeps = {}): Promise<AlarmResult> {
  const locationCity = String(deps.city ?? DEFAULT_LOCATION.city).trim();
  const mirrorCity = resolveMirrorCity(locationCity);
  if (!mirrorCity) {
    return {
      ok: false,
      kind: "config",
      reason: `当前地点「${locationCity}」不在预警镜像支持范围（支持：${ALARM_MIRROR_CITIES.join("、")}）`,
    };
  }
  const nowMs = deps.nowMs ?? Date.now();
  // 实测该镜像的 cf-cache-status 一直是 DYNAMIC（CDN 未缓存），带不带 ?t= 都要回源。
  // 默认不带 ?t=：万一将来 CDN 真开了缓存（yt 说 5–30 分钟动态调整），能直接吃到缓存更稳；
  // 需要强制最新时可设环境变量 WEATHER_ALARM_MIRROR_CACHE_BUST=1。
  const env = process && process.env ? process.env : {};
  const bustEnv = String(env.WEATHER_ALARM_MIRROR_CACHE_BUST || "").trim().toLowerCase();
  const bust = deps.mirrorCacheBust ?? (bustEnv === "1" || bustEnv === "true");
  const url = buildAlarmMirrorUrl(mirrorCity, {
    base: deps.mirrorBase,
    cacheBust: bust ? nowMs : undefined,
  });
  const http = deps.httpJson ?? defaultHttpJson;
  let result: Awaited<ReturnType<HttpJson>>;
  try {
    // 镜像免鉴权，只发 accept 头
    result = await http(url, ALARM_MIRROR_TIMEOUT_MS, { accept: "application/json" });
  } catch (error) {
    return { ok: false, kind: "transient", reason: `预警镜像异常：${String(error)}` };
  }
  if (!result.ok) {
    // HTTP 404 = 镜像里还没有这个城市的文件（yt 说支持福州，但实测 福州.json 是 404）
    if (/^HTTP 404\b/.test(result.reason)) {
      return {
        ok: false,
        kind: "config",
        reason: `预警镜像暂无「${mirrorCity}」的数据（HTTP 404，该城市可能尚未收录）`,
      };
    }
    const kind = classifyHttpFailure(result.reason);
    return { ok: false, kind, reason: `预警镜像失败：${result.reason}` };
  }
  try {
    const parsed = parseQWeatherAlerts(result.value, nowMs, deps.timezone);
    return { ok: true, items: parsed.items, attributions: parsed.attributions, source: "mirror" };
  } catch (error) {
    return { ok: false, kind: "transient", reason: `预警镜像解析失败：${String(error)}` };
  }
}

/**
 * 抓取当地生效预警（统一入口）：按 chooseAlarmDataSource 自动选直连和风或公告栏方镜像。
 * 任何失败都显式返回 { ok:false, reason, kind }，绝不冒充「无预警」。
 */
export async function fetchAlarms(deps: AlarmDeps = {}): Promise<AlarmResult> {
  return chooseAlarmDataSource(deps) === "mirror"
    ? fetchAlarmsFromMirror(deps)
    : fetchAlarmsFromQWeather(deps);
}

/** 「2026/11/14 03:10」→ 当天只留时刻，跨天留「11/14 03:10」；解析失败原样返回 */
export function alarmTimeText(time: string, now: Date = new Date()): string {
  const raw = String(time || "").trim();
  const s = raw.replace("T", " ").replace(/\//g, "-");
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})\s+(\d{1,2}:\d{2})/);
  if (!m) return raw;
  if (
    Number(m[1]) === now.getFullYear() &&
    Number(m[2]) === now.getMonth() + 1 &&
    Number(m[3]) === now.getDate()
  ) {
    return m[4];
  }
  return `${Number(m[2])}/${Number(m[3])} ${m[4]}`;
}
