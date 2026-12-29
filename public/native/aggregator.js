/* On-device aggregator: a Response-compatible facade over the shared core.
 *
 * Uses localStorage instead of a server disk cache and CapacitorHttp instead
 * of Node fetch, while sharing snapshot merging, caching and refresh logic
 * with src/aggregator.mjs. */

import { PAST_WINDOW_DAYS, SOURCE_DEFS } from './sources.js';
import { makeResponse } from './http.js';
import { CoreAggregator } from './core-aggregator.js';

export { eventStatus as nativeEventStatus } from './event-time.js';

export const NATIVE_CACHE_VERSION = 2;
export const NATIVE_CACHE_KEY = 'wuhan-campus-talks.native-snapshot.v2';

export class EngineError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
    Object.assign(this, extra);
  }
}

function friendlyError(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return '来源网站响应超时';
  let message = String(error?.message || '未知错误');
  if (/fetch failed|failed to fetch|networkerror|load failed|network request failed/i.test(message)) message = '无法连接来源网站，请检查手机网络';
  return message.replace(/\s+/g, ' ').slice(0, 180);
}

export class OnDeviceAggregator extends CoreAggregator {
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
    super({
      sources,
      http,
      cacheVersion: NATIVE_CACHE_VERSION,
      ttlMs,
      errorTtlMs,
      forceCooldownMs,
      pastWindowDays,
      now,
      logger,
      logPrefix: '[native-refresh]',
      metaExtra: { dataLocation: 'device' },
      describeError: friendlyError,
      createRateLimitError: (seconds) => new EngineError('RATE_LIMITED', '刚刚已经刷新过，请稍后再试', { retryAfterSeconds: seconds }),
      createAllSourcesFailedError: (sources) => new EngineError('ALL_SOURCES_FAILED', '暂时无法获取宣讲会信息，请稍后重试', { sources }),
      loadCache: () => JSON.parse(storage?.getItem(cacheKey) || 'null'),
      saveCache: (memory) => {
        try {
          storage?.setItem(cacheKey, JSON.stringify(memory));
        } catch (error) {
          logger.warn?.('[native-cache] 无法写入手机缓存', { error: friendlyError(error) });
        }
      },
    });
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
