"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_RETRY_DELAYS_MS = exports.DEFAULT_STALE_MS = exports.DEFAULT_AUTO_REFRESH_MS = exports.STORAGE_KEY_SNAPSHOT = void 0;
exports.createWeatherService = createWeatherService;
const client_1 = require("./client");
/** 缓存存储键（按插件 ID 隔离由 anno.storage 保证） */
exports.STORAGE_KEY_SNAPSHOT = "weather.snapshot.v1";
/** 自动刷新间隔：10 分钟 */
exports.DEFAULT_AUTO_REFRESH_MS = 10 * 60 * 1000;
/** 超过这个时长的缓存标记为过期（stale） */
exports.DEFAULT_STALE_MS = 2 * 60 * 60 * 1000;
/** 失败后的重试退避（毫秒） */
exports.DEFAULT_RETRY_DELAYS_MS = [30000, 60000, 120000, 300000];
function errorText(error) {
    if (error && typeof error === "object" && "message" in error) {
        return String(error.message);
    }
    return String(error);
}
/** 粗略校验缓存快照：只接受带 location/fetchedAt 与数组字段的对象 */
function isSnapshotLike(value) {
    if (!value || typeof value !== "object")
        return false;
    const record = value;
    if (!record.location || typeof record.location !== "object")
        return false;
    if (typeof record.fetchedAt !== "string")
        return false;
    if (!Array.isArray(record.hourly) || !Array.isArray(record.daily))
        return false;
    if (!Array.isArray(record.missing))
        return false;
    return true;
}
function ageMs(snapshot, nowMs) {
    const fetched = Date.parse(snapshot.fetchedAt);
    if (Number.isNaN(fetched))
        return Number.POSITIVE_INFINITY;
    return Math.max(0, nowMs - fetched);
}
function createWeatherService(deps) {
    const { storage, logger } = deps;
    const location = deps.location ?? client_1.DEFAULT_LOCATION;
    const now = deps.now ?? (() => Date.now());
    const autoRefreshMs = deps.autoRefreshMs ?? exports.DEFAULT_AUTO_REFRESH_MS;
    const staleMs = deps.staleMs ?? exports.DEFAULT_STALE_MS;
    const retryDelays = deps.retryDelaysMs ?? exports.DEFAULT_RETRY_DELAYS_MS;
    let state = {
        phase: "initializing",
        snapshot: null,
        source: "none",
        error: "",
        stale: false,
        revision: 0,
    };
    const listeners = [];
    let started = false;
    let stopped = false;
    let inFlight = null;
    let autoTimer = null;
    let retryTimer = null;
    let retryAttempt = 0;
    function emit(next) {
        state = { ...next, revision: state.revision + 1 };
        for (const listener of listeners.slice()) {
            try {
                listener(state);
            }
            catch (error) {
                logger.warn("weather 状态监听回调异常", errorText(error));
            }
        }
    }
    function clearRetryTimer() {
        if (retryTimer !== null) {
            clearTimeout(retryTimer);
            retryTimer = null;
        }
    }
    function clearAutoTimer() {
        if (autoTimer !== null) {
            clearInterval(autoTimer);
            autoTimer = null;
        }
    }
    function scheduleRetry() {
        if (stopped)
            return;
        clearRetryTimer();
        if (retryDelays.length === 0)
            return;
        const delay = retryDelays[Math.min(retryAttempt, retryDelays.length - 1)];
        retryAttempt += 1;
        retryTimer = setTimeout(() => {
            retryTimer = null;
            void refresh("retry");
        }, delay);
    }
    function scheduleAuto() {
        if (stopped || autoRefreshMs <= 0)
            return;
        clearAutoTimer();
        autoTimer = setInterval(() => {
            void refresh("auto");
        }, autoRefreshMs);
    }
    async function loadCache() {
        try {
            const raw = await storage.get(exports.STORAGE_KEY_SNAPSHOT);
            if (!isSnapshotLike(raw))
                return null;
            return raw;
        }
        catch (error) {
            logger.warn("weather 读取缓存失败", errorText(error));
            return null;
        }
    }
    async function saveCache(snapshot) {
        try {
            await storage.set(exports.STORAGE_KEY_SNAPSHOT, snapshot);
        }
        catch (error) {
            logger.warn("weather 写入缓存失败", errorText(error));
        }
    }
    async function refresh(reason = "manual") {
        if (stopped)
            return;
        if (inFlight)
            return inFlight;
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
            let result;
            try {
                result = await (0, client_1.fetchWeather)(location, { http: deps.http, now });
            }
            catch (error) {
                result = { ok: false, reason: `天气数据获取失败：${errorText(error)}` };
            }
            if (stopped)
                return;
            if (result.ok) {
                const snapshot = result.snapshot;
                await saveCache(snapshot);
                if (stopped)
                    return;
                retryAttempt = 0;
                emit({
                    phase: "ready",
                    snapshot,
                    source: "live",
                    error: "",
                    stale: false,
                });
                logger.info(`weather 数据获取成功：${snapshot.text} ${snapshot.temperature ?? "--"}°` +
                    ` 位置=${snapshot.location.city}` +
                    (snapshot.missing.length > 0 ? ` 缺失=${snapshot.missing.join("/")}` : ""));
                return;
            }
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
            }
            else {
                logger.warn(`weather ${result.reason}，当前无可用数据`);
            }
            scheduleRetry();
        })();
        inFlight = run;
        try {
            await run;
        }
        finally {
            if (inFlight === run)
                inFlight = null;
        }
    }
    async function startInternal() {
        const cached = await loadCache();
        if (stopped)
            return;
        if (cached) {
            const stale = ageMs(cached, now()) > staleMs;
            emit({
                phase: "loading",
                snapshot: cached,
                source: "cache",
                error: "",
                stale,
            });
            logger.info(`weather 读取到缓存快照（fetchedAt=${cached.fetchedAt}${stale ? "，已过期" : ""}）`);
        }
        scheduleAuto();
        await refresh("initial");
    }
    return {
        getState: () => state,
        start() {
            if (started || stopped)
                return;
            started = true;
            void startInternal().catch((error) => {
                logger.warn("weather 启动流程异常", errorText(error));
            });
        },
        refresh(reason) {
            return refresh(reason ?? "manual");
        },
        subscribe(listener) {
            listeners.push(listener);
            return () => {
                const index = listeners.indexOf(listener);
                if (index >= 0)
                    listeners.splice(index, 1);
            };
        },
        stop() {
            stopped = true;
            clearRetryTimer();
            clearAutoTimer();
            listeners.length = 0;
        },
    };
}
