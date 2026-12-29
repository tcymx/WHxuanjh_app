import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { AllSourcesFailedError, RateLimitError, TalkAggregator } from '../src/aggregator.mjs';
import { createApp } from '../src/server.mjs';

const PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url));
const SILENT = { info() {}, warn() {}, error() {} };
const NOW = new Date('2026-12-28T10:00:00+08:00');
const NOW_MS = NOW.getTime();

function sampleEvent(schoolId, id, startAt, endAt, company) {
  return {
    id,
    key: `${schoolId}:${id}`,
    schoolId,
    schoolName: `${schoolId}大学`,
    schoolShort: `${schoolId}大`,
    company,
    title: company,
    startAt,
    endAt: endAt || null,
    place: '测试报告厅',
    placeUrl: '',
    mode: 'offline',
    type: '线下宣讲会',
    url: `https://example.edu/${schoolId}/${id}`,
    fetchedAt: NOW.toISOString(),
  };
}

function source(id, fetchFn) {
  return { id, name: `${id}大学`, shortName: `${id}大`, listingUrl: `https://example.edu/${id}`, note: '测试来源', fetch: fetchFn };
}

async function startServer(t, app) {
  const server = http.createServer(app);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(() => resolve()));
    server.closeAllConnections?.();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

async function startAggregatorServer(t, { sources, options = {} }) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wuhan-talk-http-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const aggregator = new TalkAggregator({
    cacheFile: path.join(dir, 'cache.json'),
    ttlMs: 10 * 60 * 1000,
    errorTtlMs: 2 * 60 * 1000,
    forceCooldownMs: 0,
    sources,
    now: () => new Date(NOW_MS),
    logger: SILENT,
    ...options,
  });
  await aggregator.init();
  const base = await startServer(t, createApp({ aggregator, publicDir: PUBLIC_DIR, logger: SILENT }));
  return { base, aggregator };
}

function makeSuccessfulSources() {
  let alphaCalls = 0;
  let betaCalls = 0;
  let version = 1;
  const alpha = source('alpha', async () => {
    alphaCalls += 1;
    return {
      availableTotal: 123,
      events: [sampleEvent('alpha', 'a1', '2026-12-29T10:00:00+08:00', '2026-12-29T11:00:00+08:00', `测试公司A v${version}`)],
    };
  });
  const beta = source('beta', async () => {
    betaCalls += 1;
    return { events: [sampleEvent('beta', 'b1', '2026-12-28T09:00:00+08:00', '2026-12-28T11:00:00+08:00', '测试公司B')] };
  });
  return { alpha, beta, getCalls: () => ({ alpha: alphaCalls, beta: betaCalls }), bumpVersion: () => { version += 1; } };
}

test('GET /api/events returns the unified live payload with no-store caching and security headers', async (t) => {
  const fake = makeSuccessfulSources();
  const { base } = await startAggregatorServer(t, { sources: [fake.alpha, fake.beta] });

  const response = await fetch(`${base}/api/events`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /application\/json/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(response.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-frame-options'), 'DENY');

  const payload = await response.json();
  assert.equal(payload.events.length, 2);
  assert.deepEqual(payload.stats, { total: 2, active: 2, upcoming: 1, ongoing: 1, ended: 0, today: 1 });
  assert.equal(payload.sources.length, 2);
  assert.equal(payload.sources.find((s) => s.id === 'alpha').availableTotal, 123);
  assert.equal(payload.meta.timezone, 'Asia/Shanghai');
  assert.equal(payload.meta.refreshing, false);
  assert.equal(payload.meta.degraded, false);
  assert.equal(payload.meta.stale, false);
  assert.deepEqual(fake.getCalls(), { alpha: 1, beta: 1 });

  const again = await fetch(`${base}/api/events`);
  assert.equal(again.status, 200);
  await again.json();
  assert.deepEqual(fake.getCalls(), { alpha: 1, beta: 1 }, 'a second visitor within TTL reuses the server cache');

  const health = await fetch(`${base}/api/health`);
  assert.equal(health.status, 200);
  const healthJson = await health.json();
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.status, 'ok');
  assert.equal(healthJson.sources.length, 2);
});

test('static app shell is served without embedding any live event data', async (t) => {
  const fake = makeSuccessfulSources();
  const { base } = await startAggregatorServer(t, { sources: [fake.alpha, fake.beta] });
  await (await fetch(`${base}/api/events`)).json();

  const html = await fetch(`${base}/`);
  assert.equal(html.status, 200);
  assert.match(html.headers.get('content-type'), /text\/html/);
  assert.equal(html.headers.get('cache-control'), 'no-cache');
  const htmlText = await html.text();
  assert.match(htmlText, /江城宣讲汇/);
  assert.match(htmlText, /id="event-list"/);
  assert.equal(htmlText.includes('测试公司A'), false, 'no event rows are baked into the HTML');
  assert.equal(htmlText.includes('2026-12-29T10:00:00'), false, 'no event times are baked into the HTML');

  const js = await fetch(`${base}/app.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  assert.match(await js.text(), /EVENTS_ENDPOINT = '\/api\/events'/);

  const css = await fetch(`${base}/styles.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /text\/css/);
  await css.arrayBuffer();

  const sw = await fetch(`${base}/sw.js`);
  assert.equal(sw.status, 200);
  assert.match(sw.headers.get('content-type'), /javascript/);
  assert.equal(sw.headers.get('cache-control'), 'no-cache', 'sw.js must be revalidated so updates roll out');
  assert.match(sw.headers.get('content-security-policy'), /worker-src 'self'/);
  assert.match(await sw.text(), /SHELL_ASSETS/);

  const manifest = await fetch(`${base}/manifest.webmanifest`);
  assert.equal(manifest.status, 200);
  assert.match(manifest.headers.get('content-type'), /application\/manifest\+json/);
  const manifestJson = await manifest.json();
  assert.equal(manifestJson.display, 'standalone');
  assert.ok(manifestJson.icons.length >= 4);

  const icon = await fetch(`${base}/icons/icon-192.png`);
  assert.equal(icon.status, 200);
  assert.equal(icon.headers.get('content-type'), 'image/png');
  const iconBytes = Buffer.from(await icon.arrayBuffer());
  assert.deepEqual([...iconBytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const appleIcon = await fetch(`${base}/icons/apple-touch-icon.png`);
  assert.equal(appleIcon.status, 200);
  assert.match(appleIcon.headers.get('content-type'), /image\/png/);
  await appleIcon.arrayBuffer();

  const traversal = await fetch(`${base}/..%2fserver.mjs`);
  assert.equal(traversal.status, 404);
  const traversal2 = await fetch(`${base}/%2e%2e%2fpackage.json`);
  assert.equal(traversal2.status, 404);

  const missingApi = await fetch(`${base}/api/not-a-real-route`);
  assert.equal(missingApi.status, 404);
  assert.equal((await missingApi.json()).error.code, 'NOT_FOUND');

  const wrongMethod = await fetch(`${base}/api/events`, { method: 'POST' });
  assert.equal(wrongMethod.status, 405);
  assert.equal((await wrongMethod.json()).error.code, 'METHOD_NOT_ALLOWED');
});

test('POST /api/refresh refetches all sources, coalesces in-flight work and enforces the cooldown', async (t) => {
  const fake = makeSuccessfulSources();
  const { base } = await startAggregatorServer(t, {
    sources: [fake.alpha, fake.beta],
    options: { forceCooldownMs: 60_000 },
  });
  await (await fetch(`${base}/api/events`)).json();
  assert.deepEqual(fake.getCalls(), { alpha: 1, beta: 1 });

  fake.bumpVersion();
  const refreshed = await fetch(`${base}/api/refresh`, { method: 'POST' });
  assert.equal(refreshed.status, 200);
  const payload = await refreshed.json();
  assert.equal(payload.events.find((event) => event.schoolId === 'alpha').company, '测试公司A v2');
  assert.equal(payload.meta.refreshing, false);
  assert.deepEqual(fake.getCalls(), { alpha: 2, beta: 2 });

  const limited = await fetch(`${base}/api/refresh`, { method: 'POST' });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) >= 1);
  const limitedJson = await limited.json();
  assert.equal(limitedJson.error.code, 'RATE_LIMITED');
  assert.ok(limitedJson.error.retryAfterSeconds >= 1);
  assert.equal(limitedJson.current.events.length, 2, 'the 429 response still includes the current snapshot');
  assert.deepEqual(fake.getCalls(), { alpha: 2, beta: 2 }, 'a rate-limited request must not hit upstream');

  const wrongMethod = await fetch(`${base}/api/refresh`);
  assert.equal(wrongMethod.status, 405);
});

test('HTTP layer maps a total cold outage to 503 and manual-refresh outages to RateLimit/AllSourcesFailed errors', async (t) => {
  const downAlpha = source('alpha', async () => { throw new Error('alpha 暂时离线'); });
  const downBeta = source('beta', async () => { throw new Error('beta 暂时离线'); });
  const { base } = await startAggregatorServer(t, { sources: [downAlpha, downBeta] });

  const response = await fetch(`${base}/api/events`);
  assert.equal(response.status, 503);
  const payload = await response.json();
  assert.equal(payload.error.code, 'ALL_SOURCES_FAILED');
  assert.equal(payload.sources.length, 2);
  assert.equal(payload.sources.find((s) => s.id === 'alpha').error, 'alpha 暂时离线');
});

test('HTTP layer serialises RateLimitError and refreshes fail closed without leaking internals', async (t) => {
  const stubAggregator = {
    async getSnapshot() { throw new AllSourcesFailedError([{ id: 'alpha', name: 'alpha大学', error: 'offline' }]); },
    async forceRefresh() { throw new RateLimitError(17); },
    health() { return { ok: true, status: 'ok' }; },
    present() { return { events: [], stats: {}, sources: [], meta: { refreshing: false } }; },
  };
  const base = await startServer(t, createApp({ aggregator: stubAggregator, publicDir: PUBLIC_DIR, logger: SILENT }));

  const events = await fetch(`${base}/api/events`);
  assert.equal(events.status, 503);
  assert.equal((await events.json()).error.code, 'ALL_SOURCES_FAILED');

  const refresh = await fetch(`${base}/api/refresh`, { method: 'POST' });
  assert.equal(refresh.status, 429);
  assert.equal(refresh.headers.get('retry-after'), '17');
  const refreshJson = await refresh.json();
  assert.equal(refreshJson.error.code, 'RATE_LIMITED');
  assert.equal(refreshJson.error.retryAfterSeconds, 17);
  assert.deepEqual(refreshJson.current.events, []);
});

test('version.json reflects the Android build version and /api/update proxies the manifest', async (t) => {
  const stubAggregator = { health() { return { status: 'ok' }; } };
  const base = await startServer(t, createApp({ aggregator: stubAggregator, publicDir: PUBLIC_DIR, logger: SILENT }));

  const versionResponse = await fetch(`${base}/version.json`);
  assert.equal(versionResponse.status, 200);
  const version = await versionResponse.json();
  assert.equal(version.versionCode, 3);
  assert.equal(version.versionName, '1.2');

  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith('http://127.0.0.1:')) return originalFetch(url, options);
    calls.push(String(url));
    return new Response(JSON.stringify({ versionCode: 2, versionName: '1.1', apkUrl: 'https://example.com/app.apk' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const update = await fetch(`${base}/api/update`);
  assert.equal(update.status, 200);
  assert.equal((await update.json()).versionName, '1.1');
  assert.equal(calls.length, 1);
  assert.match(calls[0], /^https:\/\/raw\.githubusercontent\.com\//);

  const wrongMethod = await fetch(`${base}/api/update`, { method: 'POST' });
  assert.equal(wrongMethod.status, 405);
});
