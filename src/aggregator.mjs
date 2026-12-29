import fs from 'node:fs/promises';
import path from 'node:path';
import { PAST_WINDOW_DAYS, SOURCE_DEFS } from './sources.mjs';
import { CoreAggregator } from '../public/native/core-aggregator.js';

export { eventStatus } from '../public/native/event-time.js';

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

function friendlyError(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return '来源网站响应超时';
  let message = String(error?.message || '未知错误');
  if (/fetch failed/i.test(message)) {
    const code = error?.cause?.code;
    message = code ? `无法连接来源网站（${code}）` : '无法连接来源网站';
  }
  return message.replace(/\s+/g, ' ').slice(0, 180);
}

export class TalkAggregator extends CoreAggregator {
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
    super({
      sources,
      cacheVersion: CACHE_VERSION,
      ttlMs,
      errorTtlMs,
      forceCooldownMs,
      pastWindowDays,
      now,
      logger: logger || SILENT_LOGGER,
      describeError: friendlyError,
      createRateLimitError: (seconds) => new RateLimitError(seconds),
      createAllSourcesFailedError: (sources) => new AllSourcesFailedError(sources),
      loadCache: () => fs.readFile(cacheFile, 'utf8').then((raw) => JSON.parse(raw)),
      saveCache: (memory) => writeCacheFile(cacheFile, memory, logger || SILENT_LOGGER),
    });
    this.cacheFile = cacheFile;
    this.timer = null;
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

async function writeCacheFile(cacheFile, memory, logger) {
  const tmpFile = `${cacheFile}.${process.pid}.tmp`;
  try {
    await fs.mkdir(path.dirname(cacheFile), { recursive: true });
    await fs.writeFile(tmpFile, JSON.stringify(memory), 'utf8');
    await fs.rename(tmpFile, cacheFile);
  } catch (error) {
    await fs.unlink(tmpFile).catch(() => {});
    logger.warn?.('[cache] 写入磁盘缓存失败', { error: friendlyError(error) });
  }
}
