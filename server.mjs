import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AllSourcesFailedError, TalkAggregator } from './src/aggregator.mjs';
import { createApp } from './src/server.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

function positiveNumber(value, fallback, name) {
  if (value === undefined || value === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    console.error(`环境变量 ${name} 必须是正数`);
    process.exit(1);
  }
  return number;
}

const port = positiveNumber(process.env.PORT, 3000, 'PORT');
if (!Number.isInteger(port) || port > 65535) {
  console.error('环境变量 PORT 必须是 1–65535 的整数');
  process.exit(1);
}
const host = process.env.HOST || '0.0.0.0';
const cacheFile = process.env.CACHE_FILE ? path.resolve(process.env.CACHE_FILE) : path.join(ROOT, 'data', 'cache.json');
const ttlSeconds = positiveNumber(process.env.CACHE_TTL_SECONDS, 600, 'CACHE_TTL_SECONDS');
const refreshCheckSeconds = positiveNumber(process.env.REFRESH_CHECK_SECONDS, 60, 'REFRESH_CHECK_SECONDS');

const aggregator = new TalkAggregator({
  cacheFile,
  ttlMs: ttlSeconds * 1000,
  logger: console,
});

await aggregator.init();

const app = createApp({
  aggregator,
  publicDir: path.join(ROOT, 'public'),
  logger: console,
});

const server = http.createServer(app);

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') console.error(`端口 ${port} 已被占用，请设置 PORT 使用其他端口。`);
  else console.error('服务器启动失败：', error.message);
  process.exit(1);
});

server.listen(port, host, () => {
  console.log(`江城宣讲汇已启动：http://localhost:${port}`);
  console.log(`缓存位置：${cacheFile}`);
  aggregator.startAutoRefresh(refreshCheckSeconds * 1000);
  // Warm the cache in the background so the first visitor usually gets data immediately.
  aggregator.getSnapshot()
    .then((snapshot) => {
      console.log(`[warmup] 当前收录 ${snapshot.stats.total} 场（可参加 ${snapshot.stats.active} 场），缓存更新于 ${snapshot.meta.updatedAt}`);
    })
    .catch((error) => {
      if (error instanceof AllSourcesFailedError) console.warn('[warmup] 暂时无法连接来源网站，首次访问时会重试');
      else console.warn('[warmup] 预热失败：', error.message);
    });
});

let closing = false;
function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`收到 ${signal}，正在关闭服务…`);
  aggregator.stopAutoRefresh();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 4000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
