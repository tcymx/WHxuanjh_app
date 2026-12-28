import fs from 'node:fs/promises';
import path from 'node:path';
import { DAY_MS, PAST_WINDOW_DAYS, SOURCE_DEFS } from './sources.mjs';

export const CACHE_VERSION = 1;
export const DEFAULT_CACHE_FILE = path.resolve(process.cwd(), 'data', 'cache.json');

const SILENT_LOGGER = { info() {}, warn() {}, error() {} };

export class AllSourcesFailedError extends Error {
  constructor(sources = []) {
    super('所有信息来源暂时都无法访问');
    this.name = 'AllSourcesFailedError';
    this.code = 'ALL_SOURCES_FAILED';
    this.sources = sources;
  }
}

export class RateLimitError extends Error {
  constructor(retryAfterSeconds) {
    super('刚刚已经刷新过，请稍后再试');
    this.name = 'RateLimitError';
    this.code = 'RATE_LIMITED';
    this.retryAfterSeconds = Math.max(1, retryAfterSeconds);
  }
}

const shanghaiDay = (ms) => new Date(ms + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

/**
 * Compute status at read time (never cache it as timeless truth).
 * HUST's list only publishes a start time: an event without an end time stays
 * "ongoing" until the end of its Beijing calendar day rather than guessing a duration.
 */
export function eventStatus(event, nowMs = Date.now()) {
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
  if (/fetch failed/i.test(message)) {
    const code = error?.cause?.code;
    message = code ? `无法连接来源网站（${code}）` : '无法连接来源网站';
  }
  return message.replace(/\s+/g, ' ').slice(0, 180);
}

function isCacheShapeValid(value) {
  return Boolean(value && value.version === CACHE_VERSION && value.sources && typeof value.sources === 'object' && !Array.isArray(value.sources));
}

export class TalkAggregator {
  constructor({
    cacheFile = DEFAULT_CACHE_FILE,
    ttlMs = 10 * 60 * 1000,
    errorTtlMs = 2 * 60 * 1000,
    forceCooldownMs = 20 * 1000,
    pastWindowDays = PAST_WINDOW_DAYS,
    sources = SOURCE_DEFS,
    now = () => new Date(),
    logger = console,
  } = {}) {
    this.cacheFile = cacheFile;
    this.ttlMs = ttlMs;
    this.errorTtlMs = errorTtlMs;
    this.forceCooldownMs = forceCooldownMs;
    this.pastWindowDays = pastWindowDays;
    this.sources = sources;
    this.now = now;
    this.logger = logger || SILENT_LOGGER;

    this.memory = null;
    this.loaded = false;
    this.loadPromise = null;
    this.inflight = null;
    this.lastForcedAt = 0;
    this.timer = null;
  }

  async init() {
    if (this.loaded) return;
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = (async () => {
      try {
        const raw = JSON.parse(await fs.readFile(this.cacheFile, 'utf8'));
        if (isCacheShapeValid(raw)) {
          this.memory = raw;
          this.logger.info('[cache] 已载入磁盘缓存', { updatedAt: raw.updatedAt });
        }
      } catch (error) {
        if (error?.code !== 'ENOENT') this.logger.warn('[cache] 磁盘缓存不可用，将重新抓取', { error: friendlyError(error) });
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
        const endMs = new Date(event.endAt || event.startAt).getTime();
        if (!(endMs >= cutoff)) continue;
        unique.set(event.key, { ...event, status: eventStatus(event, nowMs) });
        counts.set(def.id, (counts.get(def.id) || 0) + 1);
      }
    }

    const events = [...unique.values()].sort((a, b) => {
      const delta = new Date(a.startAt).getTime() - new Date(b.startAt).getTime();
      return delta || a.company.localeCompare(b.company, 'zh-CN');
    });

    const stats = {
      total: events.length,
      active: 0,
      upcoming: 0,
      ongoing: 0,
      ended: 0,
      today: 0,
    };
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
        cacheVersion: CACHE_VERSION,
      },
    };
  }

  /**
   * Return immediately with cached data when possible. A cold cache awaits the
   * first fetch; an expired cache triggers a background refresh while serving
   * the last good snapshot (stale-while-revalidate).
   */
  async getSnapshot() {
    await this.init();
    if (!this.memory) {
      await this.refresh();
      return this.present();
    }
    const nowMs = this.now().getTime();
    if (nowMs >= new Date(this.memory.nextRefreshAt).getTime()) {
      void this.refresh().catch((error) => {
        this.logger.warn('[refresh] 后台刷新失败', { error: friendlyError(error) });
      });
    }
    return this.present();
  }

  /** Manual refresh (POST /api/refresh), coalesced and protected by a short cooldown. */
  async forceRefresh() {
    await this.init();
    if (this.inflight) {
      await this.inflight;
      return this.present();
    }
    const nowMs = this.now().getTime();
    if (this.lastForcedAt && nowMs - this.lastForcedAt < this.forceCooldownMs) {
      throw new RateLimitError(Math.ceil((this.forceCooldownMs - (nowMs - this.lastForcedAt)) / 1000));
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

    const results = await Promise.all(this.sources.map(async (def) => {
      const startedAt = Date.now();
      try {
        const result = await def.fetch({ now: attemptDate, windowDays: this.pastWindowDays });
        return {
          def,
          ok: true,
          events: Array.isArray(result?.events) ? result.events : [],
          availableTotal: result?.availableTotal ?? null,
          durationMs: Date.now() - startedAt,
        };
      } catch (error) {
        const message = friendlyError(error);
        this.logger.warn(`[refresh] ${def.id} 抓取失败`, { error: message });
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
      throw new AllSourcesFailedError(
        results.map((result) => ({ id: result.def.id, name: result.def.name, error: result.error || '未知错误' })),
      );
    }

    const memory = {
      version: CACHE_VERSION,
      updatedAt: anyOk ? attemptIso : previous.updatedAt,
      lastAttemptAt: attemptIso,
      nextRefreshAt: new Date(attemptMs + (anyFailed ? this.errorTtlMs : this.ttlMs)).toISOString(),
      sources,
    };
    this.memory = memory;
    await this._writeCache(memory);

    this.logger.info('[refresh] 汇总完成', {
      updatedAt: memory.updatedAt,
      nextRefreshAt: memory.nextRefreshAt,
      sources: results.map((result) => ({ id: result.def.id, ok: result.ok, count: sources[result.def.id].events.length, ms: result.durationMs, error: result.error })),
    });
    return memory;
  }

  async _writeCache(memory) {
    const tmpFile = `${this.cacheFile}.${process.pid}.tmp`;
    try {
      await fs.mkdir(path.dirname(this.cacheFile), { recursive: true });
      await fs.writeFile(tmpFile, JSON.stringify(memory), 'utf8');
      await fs.rename(tmpFile, this.cacheFile);
    } catch (error) {
      await fs.unlink(tmpFile).catch(() => {});
      this.logger.warn('[cache] 写入磁盘缓存失败', { error: friendlyError(error) });
    }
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

  /** Keep the shared cache warm even when nobody has the page open. */
  startAutoRefresh(intervalMs = 60_000) {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.getSnapshot().catch((error) => {
        if (!(error instanceof AllSourcesFailedError)) {
          this.logger.warn('[refresh] 定时更新失败', { error: friendlyError(error) });
        }
      });
    }, intervalMs);
    this.timer.unref?.();
  }

  stopAutoRefresh() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
