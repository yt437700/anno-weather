/**
 * 天气数据服务：状态机 + 缓存（anno.storage）+ 定时刷新 + 失败退避重试。
 * ---------------------------------------------------------------------------
 * 这一层不碰 DOM、不碰 UI：它只负责「现在天气数据是什么状态」，通过 subscribe
 * 把新的 WeatherState 推给界面层。界面层（widget / modal）只读 WeatherState。
 *
 * 状态对应关系（与任务书 5.6 的六种状态一一对应）：
 *   initializing → 还没读完缓存、没发起请求（界面显示「加载中」）
 *   loading      → 正在请求（界面保留旧快照或显示「加载中」）
 *   ready        → 本次获取成功（source=live）或成功回落到缓存（source=cache）
 *   error        → 获取失败；snapshot 有值=降级展示缓存，null=数据暂不可用
 *   snapshot.missing 非空 → 数据不完整（界面逐项显示「—」）
 */

import type { AnnoLogger, AnnoStorageAPI } from "@anno/plugin-sdk";
import type { AlarmDataSource, AlarmErrorKind, QWeatherCredentials } from "./alarm";
import { DEFAULT_LOCATION, fetchWeather, type HttpJson } from "./client";
import { fetchAlarms } from "./alarm";
import type { AlarmState, WeatherLocation, WeatherSnapshot, WeatherState } from "./types";

/** 缓存存储键（按插件 ID 隔离由 anno.storage 保证） */
export const STORAGE_KEY_SNAPSHOT = "weather.snapshot.v1";

/** 自动刷新间隔：10 分钟 */
export const DEFAULT_AUTO_REFRESH_MS = 10 * 60 * 1000;
/** 超过这个时长的缓存标记为过期（stale） */
export const DEFAULT_STALE_MS = 2 * 60 * 60 * 1000;
/** 失败后的重试退避（毫秒，仅针对天气主数据 Open-Meteo） */
export const DEFAULT_RETRY_DELAYS_MS: readonly number[] = [30_000, 60_000, 120_000, 300_000];
/**
 * 和风预警最小请求间隔（默认 10 分钟）。
 * 官方推荐预警缓存 5–20 分钟、数据 3–5 分钟更新；预警独立计时，不随天气重试或反复打开弹窗狂刷。
 */
export const DEFAULT_ALARM_MIN_INTERVAL_MS = 10 * 60 * 1000;
/** 和风预警返回 401/403/429 时的冷却时间（默认 60 分钟；官方警告持续错误请求会冻结账号） */
export const ALARM_AUTH_OR_RATE_COOLDOWN_MS = 60 * 60 * 1000;
/** 和风预警瞬时失败（网络/5xx）的指数退避基数与上限（5 分钟起，最长 1 小时） */
export const ALARM_TRANSIENT_BACKOFF_BASE_MS = 5 * 60 * 1000;
export const ALARM_TRANSIENT_BACKOFF_MAX_MS = 60 * 60 * 1000;

export interface WeatherServiceDeps {
  storage: AnnoStorageAPI;
  logger: AnnoLogger;
  location?: WeatherLocation;
  http?: HttpJson;
  now?: () => number;
  autoRefreshMs?: number;
  staleMs?: number;
  retryDelaysMs?: readonly number[];
  /** 测试可覆盖的和风预警最小请求间隔 */
  alarmMinIntervalMs?: number;
  /** 测试注入的和风凭据（不传则读运行环境变量 QWEATHER_API_HOST / QWEATHER_API_KEY） */
  alarmCredentials?: QWeatherCredentials;
  /** 测试可覆盖的预警镜像基地址（不传则用 ALARM_MIRROR_BASE / 环境变量 WEATHER_ALARM_MIRROR_BASE） */
  alarmMirrorBase?: string;
}

export interface WeatherService {
  getState(): WeatherState;
  /** 启动：读缓存 → 首次取数 → 开始定时刷新 */
  start(): void;
  /** 主动刷新（单次飞行：并发调用复用同一个 Promise） */
  refresh(reason?: string): Promise<void>;
  /** 调整自动刷新间隔（毫秒；<=0 视为关闭定时刷新）；立即重排定时器 */
  setAutoRefreshMs(ms: number): void;
  /** 订阅状态变化；返回取消订阅函数 */
  subscribe(listener: (state: WeatherState) => void): () => void;
  /** 停止（清定时器；之后不再 emit） */
  stop(): void;
}

function errorText(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message?: unknown }).message);
  }
  return String(error);
}

/** 旧缓存允许缺少后增字段，但不能让损坏的时间序列进入视图。 */
function isSnapshotLike(value: unknown): value is WeatherSnapshot {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (!record.location || typeof record.location !== "object") return false;
  if (typeof record.fetchedAt !== "string" || !Number.isFinite(Date.parse(record.fetchedAt))) return false;
  if (typeof record.observedAt !== "string" || typeof record.text !== "string" || typeof record.icon !== "string") return false;
  if (!Array.isArray(record.hourly) || !record.hourly.every(p => typeof p?.time === "string" && typeof p.icon === "string")) return false;
  if (!Array.isArray(record.daily) || !record.daily.every(d => typeof d?.date === "string" && typeof d.icon === "string")) return false;
  if (!Array.isArray(record.missing) || !record.missing.every(key => typeof key === "string")) return false;
  if (record.air != null) {
    const air = record.air as Record<string, unknown>;
    if (typeof air.category !== "string" || !Number.isFinite(air.aqi)) return false;
  }
  return true;
}

function ageMs(snapshot: WeatherSnapshot, nowMs: number): number {
  const fetched = Date.parse(snapshot.fetchedAt);
  if (Number.isNaN(fetched)) return Number.POSITIVE_INFINITY;
  return Math.max(0, nowMs - fetched);
}

export function createWeatherService(deps: WeatherServiceDeps): WeatherService {
  const { storage, logger } = deps;
  const location: WeatherLocation = deps.location ?? DEFAULT_LOCATION;
  const now = deps.now ?? (() => Date.now());
  let autoRefreshMs = deps.autoRefreshMs ?? DEFAULT_AUTO_REFRESH_MS;
  const staleMs = deps.staleMs ?? DEFAULT_STALE_MS;
  const retryDelays = deps.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const alarmMinIntervalMs = deps.alarmMinIntervalMs ?? DEFAULT_ALARM_MIN_INTERVAL_MS;

  let alarmState: AlarmState = { status: "idle", items: [], error: "", fetchedAt: 0 };
  let state: WeatherState = {
    phase: "initializing",
    snapshot: null,
    source: "none",
    error: "",
    stale: false,
    alarms: alarmState,
    revision: 0,
  };
  const listeners: Array<(state: WeatherState) => void> = [];
  let started = false;
  let stopped = false;
  let inFlight: Promise<void> | null = null;
  let autoTimer: ReturnType<typeof setInterval> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryAttempt = 0;
  let lastAlarmAttemptAt = 0;
  let alarmBackoffUntil = 0;
  let alarmConsecutiveFails = 0;

  function emit(next: Omit<WeatherState, "revision" | "alarms">): void {
    state = { ...next, alarms: alarmState, revision: state.revision + 1 };
    for (const listener of listeners.slice()) {
      try {
        listener(state);
      } catch (error) {
        logger.warn("weather 状态监听回调异常", errorText(error));
      }
    }
  }

  function clearRetryTimer(): void {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function clearAutoTimer(): void {
    if (autoTimer !== null) {
      clearInterval(autoTimer);
      autoTimer = null;
    }
  }

  function scheduleRetry(): void {
    if (stopped) return;
    clearRetryTimer();
    if (retryDelays.length === 0) return;
    const delay = retryDelays[Math.min(retryAttempt, retryDelays.length - 1)];
    retryAttempt += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void refresh("retry");
    }, delay);
  }

  function scheduleAuto(): void {
    if (stopped || autoRefreshMs <= 0) return;
    clearAutoTimer();
    autoTimer = setInterval(() => {
      void refresh("auto");
    }, autoRefreshMs);
  }

  async function loadCache(): Promise<WeatherSnapshot | null> {
    try {
      const raw = await storage.get<unknown>(STORAGE_KEY_SNAPSHOT);
      if (!isSnapshotLike(raw)) return null;
      const old = raw.location;
      if (old.latitude !== location.latitude || old.longitude !== location.longitude ||
          old.city !== location.city || old.timezone !== location.timezone) return null;
      return raw;
    } catch (error) {
      logger.warn("weather 读取缓存失败", errorText(error));
      return null;
    }
  }

  async function saveCache(snapshot: WeatherSnapshot): Promise<void> {
    try {
      await storage.set(STORAGE_KEY_SNAPSHOT, snapshot);
    } catch (error) {
      logger.warn("weather 写入缓存失败", errorText(error));
    }
  }

  async function refresh(reason: string = "manual"): Promise<void> {
    if (stopped) return;
    if (inFlight) return inFlight;

    const run = (async () => {
      clearRetryTimer();
      const previous = state.snapshot;
      // 正在取数：保留上一份快照（若有）作为占位，界面据此区分「加载中」与「有旧数据」。
      emit({
        phase: "loading",
        snapshot: previous,
        source: previous ? state.source : "none",
        error: state.error,
        stale: previous ? state.stale : false,
      });

      logger.info(`weather 开始获取天气数据（reason=${reason}）`);
      // 官方预警独立调度：最小间隔内不重打、冷却期内不重打，且不受天气主数据失败重试影响
      const nowMsAtStart = now();
      const shouldFetchAlarm =
        nowMsAtStart - lastAlarmAttemptAt >= alarmMinIntervalMs && nowMsAtStart >= alarmBackoffUntil;
      const alarmTask: Promise<
        | { ok: true; items: AlarmState["items"]; attributions: string[]; source?: AlarmDataSource }
        | { ok: false; skipped: true }
        | { ok: false; skipped?: undefined; kind: AlarmErrorKind; reason: string }
      > = shouldFetchAlarm
        ? (() => {
            lastAlarmAttemptAt = nowMsAtStart;
            return fetchAlarms({
              httpJson: deps.http,
              credentials: deps.alarmCredentials,
              city: location.city,
              timezone: location.timezone,
              mirrorBase: deps.alarmMirrorBase,
              latitude: location.latitude,
              longitude: location.longitude,
              nowMs: nowMsAtStart,
            })
              .then((r) => r as { ok: true; items: AlarmState["items"]; attributions: string[]; source?: AlarmDataSource } | { ok: false; kind: AlarmErrorKind; reason: string })
              .catch((error: unknown) => ({
                ok: false as const,
                kind: "transient" as AlarmErrorKind,
                reason: `预警流程异常：${errorText(error)}`,
              }));
          })()
        : Promise.resolve({ ok: false as const, skipped: true as const });

      let result: Awaited<ReturnType<typeof fetchWeather>>;
      try {
        result = await fetchWeather(location, { http: deps.http, now });
      } catch (error) {
        result = { ok: false, reason: `天气数据获取失败：${errorText(error)}` };
      }
      if (stopped) return;

      if (result.ok) {
        const snapshot = result.snapshot;
        await saveCache(snapshot);
        if (stopped) return;
        retryAttempt = 0;
        emit({
          phase: "ready",
          snapshot,
          source: "live",
          error: "",
          stale: false,
        });
        logger.info(
          `weather 数据获取成功：${snapshot.text} ${snapshot.temperature ?? "--"}°` +
            ` 位置=${snapshot.location.city}` +
            (snapshot.missing.length > 0 ? ` 缺失=${snapshot.missing.join("/")}` : ""),
        );
      } else {
        // 失败：有旧快照就降级展示（明确标成 cache），没有就进入「数据暂不可用」。
        const nowMs = now();
        const fallback = state.snapshot;
        emit({
          phase: "error",
          snapshot: fallback,
          source: fallback ? "cache" : "none",
          error: result.reason,
          stale: fallback ? ageMs(fallback, nowMs) > staleMs : false,
        });
        if (fallback) {
          logger.warn(`weather ${result.reason}，降级展示缓存数据`);
        } else {
          logger.warn(`weather ${result.reason}，当前无可用数据`);
        }
        scheduleRetry();
      }

      // ---- 官方预警：独立成败；失败保留上一次结果，并标 status=error（区别于「无预警」）----
      const alarmResult = await alarmTask;
      if (stopped) return;
      if (!("skipped" in alarmResult && alarmResult.skipped)) {
        if (alarmResult.ok) {
          alarmConsecutiveFails = 0;
          alarmBackoffUntil = 0;
          alarmState = {
            status: "ok",
            items: alarmResult.items,
            error: "",
            fetchedAt: now(),
            attributions: alarmResult.attributions,
            source: alarmResult.source,
          };
          logger.info(
            alarmResult.items.length > 0
              ? `官方预警 ${alarmResult.items.length} 条：${alarmResult.items[0].title}`
              : "官方预警：当前无生效预警",
          );
        } else {
          alarmConsecutiveFails += 1;
          if (alarmResult.kind === "auth" || alarmResult.kind === "rate-limit") {
            alarmBackoffUntil = now() + ALARM_AUTH_OR_RATE_COOLDOWN_MS;
          } else if (alarmResult.kind === "transient") {
            const exp = Math.min(
              ALARM_TRANSIENT_BACKOFF_MAX_MS,
              ALARM_TRANSIENT_BACKOFF_BASE_MS * Math.pow(2, Math.max(0, alarmConsecutiveFails - 1)),
            );
            alarmBackoffUntil = now() + exp;
          }
          // kind === "config"（未配 Key / Host 不对）：不写冷却时间戳，用户补齐凭据后下次刷新即可成功
          alarmState = {
            status: "error",
            items: alarmState.items,
            error: alarmResult.reason,
            fetchedAt: alarmState.fetchedAt,
            attributions: alarmState.attributions,
            source: alarmState.source,
          };
          logger.warn(`官方预警获取失败（保留上次结果）：${alarmResult.reason}`);
        }
        emit({
          phase: state.phase,
          snapshot: state.snapshot,
          source: state.source,
          error: state.error,
          stale: state.stale,
        });
      }
    })();

    inFlight = run;
    try {
      await run;
    } finally {
      if (inFlight === run) inFlight = null;
    }
  }

  async function startInternal(): Promise<void> {
    const cached = await loadCache();
    if (stopped) return;
    if (cached) {
      const stale = ageMs(cached, now()) > staleMs;
      emit({
        phase: "loading",
        snapshot: cached,
        source: "cache",
        error: "",
        stale,
      });
      logger.info(
        `weather 读取到缓存快照（fetchedAt=${cached.fetchedAt}${stale ? "，已过期" : ""}）`,
      );
    }
    scheduleAuto();
    await refresh("initial");
  }

  return {
    getState: () => state,

    start(): void {
      if (started || stopped) return;
      started = true;
      void startInternal().catch((error) => {
        logger.warn("weather 启动流程异常", errorText(error));
      });
    },

    refresh(reason?: string): Promise<void> {
      return refresh(reason ?? "manual");
    },

    setAutoRefreshMs(ms: number): void {
      if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return;
      autoRefreshMs = ms;
      if (!stopped && started) scheduleAuto();
    },

    subscribe(listener: (state: WeatherState) => void): () => void {
      listeners.push(listener);
      return () => {
        const index = listeners.indexOf(listener);
        if (index >= 0) listeners.splice(index, 1);
      };
    },

    stop(): void {
      stopped = true;
      clearRetryTimer();
      clearAutoTimer();
      listeners.length = 0;
    },
  };
}
