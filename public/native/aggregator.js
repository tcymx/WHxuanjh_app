/* On-device aggregator: the mobile equivalent of the old Node aggregator.
 *
 * It keeps a snapshot in the WebView's localStorage, merges four direct
 * upstream fetches, applies the same fields as the server API and exposes
 * Response objects for the existing UI code (GET /api/events, POST /api/refresh)
 * so no remote backend is needed. */

import { DAY_MS, PAST_WINDOW_DAYS, SOURCE_DEFS } from './sources.js';
import { makeResponse } from './http.js';

export const NATIVE_CACHE_VERSION = 2;
export const NATIVE_CACHE_KEY = 'wuhan-campus-talks.native-snapshot.v2';
const SILENT = { info() {}, warn() {}, error() {} };

export class EngineError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
    Object.assign(this, extra);
  }
}

const shanghaiDay = (ms) => new Date(ms + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

export function nativeEventStatus(event, nowMs = Date.now()) {
  const startMs = new Date(event.startAt).getTime();
  if (!Number.isFinite(startMs)) return 'ended';
  if (nowMs < startMs) return 'upcoming';
  if (event.endAt) {
    const endMs = new Date(event.endAt).getTime();
    if (Number.isFinite(endMs)) return nowMs <= endMs ? 'ongoing' : 'ended';
  }
  return shanghaiDay(startMs) === shanghaiDay(nowMs) ? 'ongoing' : 'ended';
}

function friendlyError(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return '来源网站响应超时';
  let message = String(error?.message || '未知错误');
  if (/fetch failed|failed to fetch|networkerror|load failed|network request failed/i.test(message)) message = '无法连接来源网站，请检查手机网络';
  return message.replace(/\s+/g, ' ').slice(0, 180);
}

function validCache(value) {
  return Boolean(value && value.version === NATIVE_CACHE_VERSION && value.sources && typeof value.sources === 'object' && !Array.isArray(value.sources));
}

export class OnDeviceAggregator {
  constructor({
    http,
    sources = SOURCE_DEFS,
    storage = globalThis.localStorage,
    cacheKey = NATIVE_CACHE_KEY,
    ttlMs = 10 * 60 * 1000,
    errorTtlMs = 2 * 60 * 1000,
    forceCooldownMs = 20 * 1000,
    pastWindowDays = PAST_WINDOW_DAYS,
    now = () => new Date(),
    logger = console,
  } = {}) {
    this.http = http;
    this.sources = sources;
    this.storage = storage;
    this.cacheKey = cacheKey;
    this.ttlMs = ttlMs;
    this.errorTtlMs = errorTtlMs;
    this.forceCooldownMs = forceCooldownMs;
    this.pastWindowDays = pastWindowDays;
    this.now = now;
    this.logger = logger || SILENT;
    this.memory = null;
    this.loaded = false;
    this.inflight = null;
    this.lastForcedAt = 0;
  }

  _ensureLoaded() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = JSON.parse(this.storage?.getItem(this.cacheKey) || 'null');
      if (validCache(raw)) this.memory = raw;
    } catch (error) {
      this.logger.warn?.('[native-cache] 手机缓存不可读，将重新抓取', { error: friendlyError(error) });
    }
  }

  _saveCache(memory) {
    try {
      this.storage?.setItem(this.cacheKey, JSON.stringify(memory));
    } catch (error) {
      this.logger.warn?.('[native-cache] 无法写入手机缓存', { error: friendlyError(error) });
    }
  }

  present() {
    const nowMs = this.now().getTime();
    const cutoff = nowMs - this.pastWindowDays * DAY_MS;
    const snapshot = this.memory;
    const unique = new Map();
    const counts = new Map();
    for (const def of this.sources) {
      const stored = snapshot?.sources?.[def.id];
      const list = Array.isArray(stored?.events) ? stored.events : [];
      for (const event of list) {
        if (!(new Date(event.endAt || event.startAt).getTime() >= cutoff)) continue;
        unique.set(event.key, { ...event, status: nativeEventStatus(event, nowMs) });
        counts.set(def.id, (counts.get(def.id) || 0) + 1);
      }
    }
    const events = [...unique.values()].sort((a, b) => {
      const delta = new Date(a.startAt).getTime() - new Date(b.startAt).getTime();
      return delta || String(a.company).localeCompare(String(b.company), 'zh-CN');
    });
    const stats = { total: events.length, active: 0, upcoming: 0, ongoing: 0, ended: 0, today: 0 };
    const todayKey = shanghaiDay(nowMs);
    for (const event of events) {
      if (event.status === 'upcoming') stats.upcoming += 1;
      else if (event.status === 'ongoing') stats.ongoing += 1;
      else stats.ended += 1;
      if (shanghaiDay(new Date(event.startAt).getTime()) === todayKey) stats.today += 1;
    }
    stats.active = stats.upcoming + stats.ongoing;

    const sources = this.sources.map((def) => {
      const stored = snapshot?.sources?.[def.id];
      const failed = stored?.status === 'error';
      return {
        id: def.id,
        name: def.name,
        shortName: def.shortName,
        listingUrl: def.listingUrl,
        note: def.note || '',
        status: stored ? (failed ? 'error' : 'ok') : 'pending',
        stale: failed,
        error: failed ? stored.error || '来源暂时无法访问' : null,
        fetchedAt: stored?.fetchedAt || null,
        count: counts.get(def.id) || 0,
        availableTotal: stored?.availableTotal ?? null,
      };
    });

    const expired = !snapshot || nowMs >= new Date(snapshot.nextRefreshAt).getTime();
    const degraded = Boolean(snapshot) && this.sources.some((def) => snapshot.sources?.[def.id]?.status === 'error');
    return {
      events,
      stats,
      sources,
      meta: {
        updatedAt: snapshot?.updatedAt || null,
        lastAttemptAt: snapshot?.lastAttemptAt || null,
        nextRefreshAt: snapshot?.nextRefreshAt || null,
        serverNow: new Date(nowMs).toISOString(),
        timezone: 'Asia/Shanghai',
        windowDays: this.pastWindowDays,
        ttlSeconds: Math.round(this.ttlMs / 1000),
        refreshCooldownSeconds: Math.round(this.forceCooldownMs / 1000),
        refreshing: Boolean(this.inflight),
        degraded,
        stale: !snapshot || expired || degraded,
        cacheVersion: NATIVE_CACHE_VERSION,
        dataLocation: 'device',
      },
    };
  }

  async getSnapshot() {
    this._ensureLoaded();
    if (!this.memory) {
      await this.refresh();
      return this.present();
    }
    const nowMs = this.now().getTime();
    if (nowMs >= new Date(this.memory.nextRefreshAt).getTime()) {
      void this.refresh().catch((error) => {
        this.logger.warn?.('[native-refresh] 后台刷新失败', { error: friendlyError(error) });
      });
    }
    return this.present();
  }

  async forceRefresh() {
    this._ensureLoaded();
    if (this.inflight) {
      await this.inflight;
      return this.present();
    }
    const nowMs = this.now().getTime();
    if (this.lastForcedAt && nowMs - this.lastForcedAt < this.forceCooldownMs) {
      throw new EngineError('RATE_LIMITED', '刚刚已经刷新过，请稍后再试', {
        retryAfterSeconds: Math.max(1, Math.ceil((this.forceCooldownMs - (nowMs - this.lastForcedAt)) / 1000)),
      });
    }
    this.lastForcedAt = nowMs;
    await this.refresh();
    return this.present();
  }

  refresh() {
    if (this.inflight) return this.inflight;
    const run = this._doRefresh().finally(() => {
      if (this.inflight === run) this.inflight = null;
    });
    this.inflight = run;
    return run;
  }

  async _doRefresh() {
    this._ensureLoaded();
    const previous = this.memory;
    const attemptDate = this.now();
    const attemptIso = attemptDate.toISOString();
    const attemptMs = attemptDate.getTime();

    const results = await Promise.all(this.sources.map(async (def) => {
      const startedAt = Date.now();
      try {
        const result = await def.fetch({ now: attemptDate, windowDays: this.pastWindowDays, http: this.http });
        return {
          def,
          ok: true,
          events: Array.isArray(result?.events) ? result.events : [],
          availableTotal: result?.availableTotal ?? null,
          durationMs: Date.now() - startedAt,
        };
      } catch (error) {
        const message = friendlyError(error);
        this.logger.warn?.(`[native-refresh] ${def.id} 抓取失败`, { error: message });
        return {
          def,
          ok: false,
          error: message,
          events: [],
          availableTotal: previous?.sources?.[def.id]?.availableTotal ?? null,
          durationMs: Date.now() - startedAt,
        };
      }
    }));

    const anyOk = results.some((result) => result.ok);
    const anyFailed = results.some((result) => !result.ok);
    const sources = {};
    for (const result of results) {
      const prev = previous?.sources?.[result.def.id];
      sources[result.def.id] = {
        status: result.ok ? 'ok' : 'error',
        error: result.ok ? null : result.error,
        fetchedAt: result.ok ? attemptIso : prev?.fetchedAt || null,
        durationMs: result.durationMs,
        availableTotal: result.ok ? result.availableTotal : (prev?.availableTotal ?? null),
        events: result.ok ? result.events : (Array.isArray(prev?.events) ? prev.events : []),
      };
    }

    if (!anyOk && !previous) {
      throw new EngineError('ALL_SOURCES_FAILED', '暂时无法获取宣讲会信息，请稍后重试', {
        sources: results.map((result) => ({ id: result.def.id, name: result.def.name, error: result.error || '未知错误' })),
      });
    }

    const memory = {
      version: NATIVE_CACHE_VERSION,
      updatedAt: anyOk ? attemptIso : previous.updatedAt,
      lastAttemptAt: attemptIso,
      nextRefreshAt: new Date(attemptMs + (anyFailed ? this.errorTtlMs : this.ttlMs)).toISOString(),
      sources,
    };
    this.memory = memory;
    this._saveCache(memory);
    this.logger.info?.('[native-refresh] 手机端汇总完成', {
      updatedAt: memory.updatedAt,
      sources: results.map((result) => ({ id: result.def.id, ok: result.ok, count: sources[result.def.id].events.length, ms: result.durationMs })),
    });
    return memory;
  }

  _errorResponse(error) {
    if (error?.code === 'RATE_LIMITED') {
      return makeResponse(429, JSON.stringify({
        error: { code: error.code, message: error.message, retryAfterSeconds: error.retryAfterSeconds },
        current: this.present(),
      }));
    }
    if (error?.code === 'ALL_SOURCES_FAILED') {
      return makeResponse(503, JSON.stringify({
        error: { code: error.code, message: '暂时无法获取宣讲会信息，请稍后重试' },
        sources: error.sources || [],
        meta: { serverNow: new Date().toISOString() },
      }));
    }
    this.logger.error?.('[native-refresh] 未处理错误', { error: friendlyError(error) });
    return makeResponse(500, JSON.stringify({
      error: { code: 'INTERNAL_ERROR', message: '手机端抓取暂时失败，请稍后重试' },
    }));
  }

  /** Response-compatible facade used by the shared front-end loader. */
  async request(path, options = {}) {
    const method = String(options.method || 'GET').toUpperCase();
    if (path === '/api/events') {
      if (method !== 'GET') return makeResponse(405, JSON.stringify({ error: { code: 'METHOD_NOT_ALLOWED', message: '仅支持 GET' } }));
      try {
        return makeResponse(200, JSON.stringify(await this.getSnapshot()));
      } catch (error) {
        return this._errorResponse(error);
      }
    }
    if (path === '/api/refresh') {
      if (method !== 'POST') return makeResponse(405, JSON.stringify({ error: { code: 'METHOD_NOT_ALLOWED', message: '仅支持 POST' } }));
      try {
        return makeResponse(200, JSON.stringify(await this.forceRefresh()));
      } catch (error) {
        return this._errorResponse(error);
      }
    }
    return makeResponse(404, JSON.stringify({ error: { code: 'NOT_FOUND', message: '接口不存在' } }));
  }
}
