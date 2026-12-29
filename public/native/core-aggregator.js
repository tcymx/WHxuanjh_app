/* Shared snapshot aggregator used by both the on-device engine and the Node server.
 *
 * Pure JavaScript with no platform APIs: cache storage, error classes and HTTP
 * transport are injected by each runtime so the scheduling, merging, 30-day
 * window, caching policy and snapshot shape stay identical everywhere. */

import { DAY_MS, PAST_WINDOW_DAYS } from './sources.js';
import { resolveEventTiming, statusFromTiming } from './event-time.js';

const shanghaiDay = (ms) => new Date(ms + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
const SILENT = { info() {}, warn() {}, error() {} };

export class CoreAggregator {
  constructor({
    sources,
    cacheVersion,
    loadCache,
    saveCache,
    describeError,
    createRateLimitError,
    createAllSourcesFailedError,
    http = null,
    ttlMs = 10 * 60 * 1000,
    errorTtlMs = 2 * 60 * 1000,
    forceCooldownMs = 20 * 1000,
    pastWindowDays = PAST_WINDOW_DAYS,
    now = () => new Date(),
    logger = console,
    logPrefix = '[refresh]',
    metaExtra = {},
  }) {
    this.sources = sources;
    this.cacheVersion = cacheVersion;
    this.loadCache = loadCache;
    this.saveCache = saveCache;
    this.describeError = describeError;
    this.createRateLimitError = createRateLimitError;
    this.createAllSourcesFailedError = createAllSourcesFailedError;
    this.http = http;
    this.ttlMs = ttlMs;
    this.errorTtlMs = errorTtlMs;
    this.forceCooldownMs = forceCooldownMs;
    this.pastWindowDays = pastWindowDays;
    this.now = now;
    this.logger = logger || SILENT;
    this.logPrefix = logPrefix;
    this.metaExtra = metaExtra;

    this.memory = null;
    this.loaded = false;
    this.loadPromise = null;
    this.inflight = null;
    this.lastForcedAt = 0;
  }

  async init() {
    if (this.loaded) return;
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = (async () => {
      try {
        const raw = await this.loadCache();
        if (raw?.version === this.cacheVersion && raw.sources && typeof raw.sources === 'object' && !Array.isArray(raw.sources)) {
          this.memory = raw;
        }
      } catch (error) {
        this.logger.warn?.(`${this.logPrefix} 缓存不可用，将重新抓取`, { error: this.describeError(error) });
      } finally {
        this.loaded = true;
      }
    })();
    return this.loadPromise;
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
        const timing = resolveEventTiming(event);
        if (!(timing?.endMs >= cutoff)) continue;
        unique.set(event.key, {
          ...event,
          endAt: timing.endAt,
          endAtEstimated: timing.endAtEstimated,
          status: statusFromTiming(timing, nowMs),
        });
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
        cacheVersion: this.cacheVersion,
        ...this.metaExtra,
      },
    };
  }

  /** Serve cache immediately; await a cold fetch, refresh expired data in background. */
  async getSnapshot() {
    await this.init();
    if (!this.memory) {
      await this.refresh();
      return this.present();
    }
    const nowMs = this.now().getTime();
    if (nowMs >= new Date(this.memory.nextRefreshAt).getTime()) {
      void this.refresh().catch((error) => {
        this.logger.warn?.(`${this.logPrefix} 后台刷新失败`, { error: this.describeError(error) });
      });
    }
    return this.present();
  }

  /** Manual refresh, coalesced and protected by a short cooldown. */
  async forceRefresh() {
    await this.init();
    if (this.inflight) {
      await this.inflight;
      return this.present();
    }
    const nowMs = this.now().getTime();
    if (this.lastForcedAt && nowMs - this.lastForcedAt < this.forceCooldownMs) {
      throw this.createRateLimitError(Math.max(1, Math.ceil((this.forceCooldownMs - (nowMs - this.lastForcedAt)) / 1000)));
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
    await this.init();
    const previous = this.memory;
    const attemptDate = this.now();
    const attemptIso = attemptDate.toISOString();
    const attemptMs = attemptDate.getTime();
    const fetchOptions = { now: attemptDate, windowDays: this.pastWindowDays };
    if (this.http) fetchOptions.http = this.http;

    const results = await Promise.all(this.sources.map(async (def) => {
      const startedAt = Date.now();
      try {
        const result = await def.fetch({ ...fetchOptions });
        return {
          def,
          ok: true,
          events: Array.isArray(result?.events) ? result.events : [],
          availableTotal: result?.availableTotal ?? null,
          durationMs: Date.now() - startedAt,
        };
      } catch (error) {
        const message = this.describeError(error);
        this.logger.warn?.(`${this.logPrefix} ${def.id} 抓取失败`, { error: message });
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
      throw this.createAllSourcesFailedError(
        results.map((result) => ({ id: result.def.id, name: result.def.name, error: result.error || '未知错误' })),
      );
    }

    const memory = {
      version: this.cacheVersion,
      updatedAt: anyOk ? attemptIso : previous.updatedAt,
      lastAttemptAt: attemptIso,
      nextRefreshAt: new Date(attemptMs + (anyFailed ? this.errorTtlMs : this.ttlMs)).toISOString(),
      sources,
    };
    this.memory = memory;
    await this.saveCache(memory);

    this.logger.info?.(`${this.logPrefix} 汇总完成`, {
      updatedAt: memory.updatedAt,
      nextRefreshAt: memory.nextRefreshAt,
      sources: results.map((result) => ({
        id: result.def.id,
        ok: result.ok,
        count: sources[result.def.id].events.length,
        ms: result.durationMs,
        error: result.error,
      })),
    });
    return memory;
  }

  health() {
    const nowMs = this.now().getTime();
    const snapshot = this.memory;
    const sources = this.sources.map((def) => {
      const stored = snapshot?.sources?.[def.id];
      return {
        id: def.id,
        name: def.name,
        status: stored ? (stored.status === 'error' ? 'error' : 'ok') : 'pending',
        error: stored?.status === 'error' ? stored.error || '来源暂时无法访问' : null,
        fetchedAt: stored?.fetchedAt || null,
      };
    });
    const degraded = sources.some((source) => source.status === 'error');
    return {
      ok: true,
      status: !snapshot ? 'warming' : degraded ? 'degraded' : 'ok',
      updatedAt: snapshot?.updatedAt || null,
      lastAttemptAt: snapshot?.lastAttemptAt || null,
      nextRefreshAt: snapshot?.nextRefreshAt || null,
      refreshing: Boolean(this.inflight),
      expired: !snapshot || nowMs >= new Date(snapshot.nextRefreshAt).getTime(),
      sources,
    };
  }
}
