import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { createCapacitorHttpAdapter, createHttpClient, isNativeShell, makeResponse } from '../public/native/http.js';
import { parseHzauCompany, parseHzauList, SOURCE_DEFS } from '../public/native/sources.js';
import { CoreAggregator } from '../public/native/core-aggregator.js';
import { NATIVE_CACHE_KEY, NATIVE_CACHE_VERSION, OnDeviceAggregator } from '../public/native/aggregator.js';
import { TalkAggregator } from '../src/aggregator.mjs';

const SILENT = { info() {}, warn() {}, error() {} };
const fixture = (name) => readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const nowIso = '2026-12-28T09:00:00+08:00';

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

test('phone-side HZAU scraper inflates the compressed page with the bundled fflate module', async () => {
  const html = await fixture('hzau-list.html');
  const items = parseHzauList(html);
  assert.equal(items.length, 20);
  const first = items[0];
  assert.equal(first.id, '258678');
  assert.equal(first.title, '扬翔股份2027届校园招聘-研后补录专场');
  assert.equal(first.startAt, '2026-12-29T18:00:00+08:00');
  assert.equal(first.endAt, '2026-12-29T19:00:00+08:00');
  assert.equal(first.place, '线上宣讲');
  assert.equal(first.mode, 'online');
  assert.equal(items[1].place, '四教A109');

  // The site also serves a plain mobile HTML list (no compressed payload).
  const plainHtml = await fixture('hzau-list-plain.html');
  const plainItems = parseHzauList(plainHtml);
  assert.equal(plainItems.length, 20);
  assert.equal(plainItems[0].id, '258678');
  assert.equal(plainItems[0].title, '扬翔股份2027届校园招聘-研后补录专场');
  assert.equal(plainItems[0].startAt, '2026-12-29T18:00:00+08:00');
  assert.equal(plainItems[0].endAt, '2026-12-29T19:00:00+08:00');
  assert.equal(plainItems[0].place, '线上宣讲');
  assert.equal(plainItems[0].mode, 'online');
  assert.equal(plainItems[1].place, '四教A109');
  assert.equal(plainItems[1].mode, 'offline');

  const plainDetail = await fixture('hzau-detail-plain.html');
  assert.equal(parseHzauCompany(plainDetail), '广西扬翔集团股份有限公司');
});

test('CapacitorHttp adapter calls the native plugin and parses its text response', async () => {
  const calls = [];
  const adapter = createCapacitorHttpAdapter({
    getPlatform: () => 'android',
    isNativePlatform: () => true,
    Plugins: {
      CapacitorHttp: {
        async request(options) {
          calls.push(options);
          return { status: 200, data: '{"code":0,"data":{"lock":"native-lock"}}' };
        },
      },
    },
  });
  const result = await adapter({
    url: 'https://example.edu/api',
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', auth: 'token' },
    body: 'a=1&b=2',
    timeoutMs: 12345,
  });
  assert.equal(result.status, 200);
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://example.edu/api');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].data, 'a=1&b=2');
  assert.equal(calls[0].responseType, 'text');
  assert.equal(calls[0].connectTimeout, 12345);
  assert.equal(calls[0].readTimeout, 12345);
  assert.equal(calls[0].headers.auth, 'token');
  assert.deepEqual(await result.json(), JSON.parse('{"code":0,"data":{"lock":"native-lock"}}'));
  assert.equal(isNativeShell({ isNativePlatform: () => true }), true);
  assert.equal(isNativeShell({ getPlatform: () => 'web' }), false);
  assert.equal(isNativeShell(null), false);
});

test('on-device aggregator runs all sixteen real scrape adapters against captured responses', async () => {
  const [whutOffline, whutOnline, whuPayload, hustFirst, hustLast, hzauList, hzauCompany, hzauEmpty] = await Promise.all([
    fixture('whut-offline.json'), fixture('whut-online.json'), fixture('whu-list.json'),
    fixture('hust-page-1.html'), fixture('hust-page-last.html'), fixture('hzau-list.html'),
    fixture('hzau-detail-company.html'), fixture('hzau-detail-empty-company.html'),
  ]);
  const wllmFixtures = Object.fromEntries(await Promise.all(
    ['ccnu', 'cug', 'wust', 'hubu', 'scuec'].map(async (id) => [id, await fixture(`wllm-${id}-list.html`)]),
  ));
  for (const [id, sample] of Object.entries({
    wit: 'ccnu', wtu: 'cug', whpu: 'wust', hbut: 'hubu', hbtcm: 'scuec', jhun: 'ccnu',
  })) {
    wllmFixtures[id] = wllmFixtures[sample];
  }
  const zuelFixtures = {
    preach: await fixture('zuel-preach.json'),
    outer: await fixture('zuel-outer.json'),
    cloud: await fixture('zuel-cloud.json'),
  };
  let upstreamCalls = 0;

  const adapter = async ({ url, method, body }) => {
    upstreamCalls += 1;
    if (url.includes('/wx/getselock')) {
      return makeResponse(200, JSON.stringify({ code: 0, msg: '获取成功', data: { lock: 'test-lock', expTime: 9999999999 } }));
    }
    if (url.includes('/preach/getlist')) {
      assert.equal(method, 'POST');
      const params = new URLSearchParams(String(body || ''));
      return makeResponse(200, params.get('isair') === '1' ? whutOffline : whutOnline);
    }
    if (url.includes('/f/ajaxHome/getToken')) return makeResponse(200, JSON.stringify({ state: 1, data: 'test-token' }));
    if (url.includes('/f/recruitmentFair/ajax_frontRecruitfair')) {
      const params = new URLSearchParams(String(body || ''));
      assert.equal(params.get('pageSize'), '50');
      return makeResponse(200, whuPayload);
    }
    if (url.startsWith('https://job.hust.edu.cn/searchJob_1.do')) return makeResponse(200, hustFirst);
    if (url.startsWith('https://job.hust.edu.cn/searchJob_')) return makeResponse(200, hustLast);
    if (url === 'https://hzau.91wllm.cn/teachin') return makeResponse(200, hzauList);
    for (const [id, html] of Object.entries(wllmFixtures)) {
      if (url === `https://${id}.91wllm.cn/teachin`) return makeResponse(200, html);
    }
    if (url.includes('hzau.91wllm.cn/teachin/view/id/258678')) return makeResponse(200, hzauCompany);
    if (/91wllm\.cn\/teachin\/view\/id\//.test(url)) return makeResponse(200, hzauEmpty);
    if (url.includes('/api/publicly/preach/list')) return makeResponse(200, zuelFixtures.preach);
    if (url.includes('/api/publicly/outer/preach/list')) return makeResponse(200, zuelFixtures.outer);
    if (url.includes('/api/publicly/preach/cloud/list')) return makeResponse(200, zuelFixtures.cloud);
    throw new Error(`Unexpected upstream request in test: ${url}`);
  };

  let nowMs = new Date(nowIso).getTime();
  const http = createHttpClient(adapter);
  const storage = memoryStorage();
  const aggregator = new OnDeviceAggregator({
    http, storage, sources: SOURCE_DEFS, now: () => new Date(nowMs),
    ttlMs: 10 * 60 * 1000, errorTtlMs: 2 * 60 * 1000, forceCooldownMs: 20_000, logger: SILENT,
  });

  const response = await aggregator.request('/api/events');
  assert.equal(response.status, 200);
  const snapshot = await response.json();
  assert.equal(snapshot.meta.dataLocation, 'device');
  assert.equal(snapshot.meta.degraded, false);
  assert.equal(snapshot.sources.length, 16);
  assert.deepEqual(snapshot.sources.map((s) => s.status), Array(16).fill('ok'));
  assert.ok(snapshot.events.length > 100);

  const bySchool = (id) => snapshot.events.filter((event) => event.schoolId === id);
  assert.ok(bySchool('whut').length > 0);
  assert.ok(bySchool('hust').length > 0);
  assert.ok(bySchool('hzau').length === 20);
  assert.ok(bySchool('whu').length > 0);
  for (const id of ['ccnu', 'cug', 'wust', 'hubu', 'scuec']) {
    assert.ok(bySchool(id).length > 0, `${id} should contribute events`);
  }
  for (const id of ['wit', 'wtu', 'whpu', 'hbut', 'hbtcm', 'jhun']) {
    assert.ok(bySchool(id).length > 0, `${id} should contribute events`);
  }
  assert.ok(bySchool('zuel').length > 0);

  const whutEvent = snapshot.events.find((event) => event.id === '261e02bb-a6ba-a494-2173-d5377f4b85ab');
  assert.ok(whutEvent);
  assert.equal(whutEvent.company, '长沙恒飞电缆有限公司');
  assert.equal(whutEvent.place, '马房山校区，东院就业大楼延长石油招聘厅(原二号厅）');

  const hustEvent = snapshot.events.find((event) => event.company === '华润燃气2027届校园招聘宣讲会');
  assert.ok(hustEvent);
  assert.equal(hustEvent.place, '清洁能源大楼N102报告厅');
  assert.equal(hustEvent.endAt, '2026-12-14T09:00:00.000Z');
  assert.equal(hustEvent.endAtEstimated, true);
  assert.equal(whutEvent.endAtEstimated, false);

  const hzauEvent = snapshot.events.find((event) => event.id === '258678');
  assert.ok(hzauEvent);
  assert.equal(hzauEvent.company, '广西扬翔集团股份有限公司');
  assert.equal(hzauEvent.title, '扬翔股份2027届校园招聘-研后补录专场');

  const whuEvent = snapshot.events.find((event) => event.id === '134fe0c9d7c04019846f2a2425f66429');
  assert.ok(whuEvent);
  assert.equal(whuEvent.company, '南京途善久文化传播有限公司');
  assert.equal(whuEvent.place, '线上宣讲（入口见来源详情）');
  assert.ok(whuEvent.placeUrl.startsWith('https://'));
  assert.equal(upstreamCalls > 20, true, 'details are fetched directly on the phone side');

  assert.ok(storage.getItem('wuhan-campus-talks.native-snapshot.v2'), 'snapshot is persisted in phone storage');

  // A fresh snapshot is served without hitting any school again.
  const callsAfterCold = upstreamCalls;
  const cached = await aggregator.request('/api/events');
  assert.equal(cached.status, 200);
  assert.equal((await cached.json()).events.length, snapshot.events.length);
  assert.equal(upstreamCalls, callsAfterCold);

  // After TTL the old snapshot is returned immediately, with a background refresh.
  nowMs += 11 * 60 * 1000;
  const staleResponse = await aggregator.request('/api/events');
  const stale = await staleResponse.json();
  assert.equal(stale.meta.refreshing, true);
  assert.equal(stale.meta.stale, true);
  await aggregator.inflight;
  const freshResponse = await aggregator.request('/api/events');
  const fresh = await freshResponse.json();
  assert.equal(fresh.meta.refreshing, false);
  assert.equal(fresh.meta.stale, false);
  assert.ok(upstreamCalls > callsAfterCold);

  // A forced refresh consumes the cooldown and returns 429 with the current snapshot.
  const refreshed = await aggregator.request('/api/refresh', { method: 'POST' });
  assert.equal(refreshed.status, 200);
  const limited = await aggregator.request('/api/refresh', { method: 'POST' });
  assert.equal(limited.status, 429);
  const limitedJson = await limited.json();
  assert.equal(limitedJson.error.code, 'RATE_LIMITED');
  assert.ok(limitedJson.error.retryAfterSeconds >= 1);
  assert.ok(limitedJson.current.events.length > 0);
  nowMs += 21 * 1000;
  const refreshedAgain = await aggregator.request('/api/refresh', { method: 'POST' });
  assert.equal(refreshedAgain.status, 200);
});

test('phone aggregator repairs old cached end times without hitting the network', async () => {
  const storage = memoryStorage();
  let nowMs = Date.parse('2026-12-28T00:30:00+08:00');
  let calls = 0;
  const source = {
    id: 'demo', name: '示例大学', shortName: '示例',
    fetch: async () => { calls += 1; return { events: [] }; },
  };
  storage.setItem(NATIVE_CACHE_KEY, JSON.stringify({
    version: NATIVE_CACHE_VERSION, nextRefreshAt: '2026-12-28T02:00:00+08:00',
    sources: { demo: { status: 'ok', events: [
      { key: 'cutoff', startAt: '2026-11-27T22:30:00+08:00', endAt: null },
      { key: 'overnight', startAt: '2026-12-27T23:00:00+08:00', endAt: 'invalid' },
    ] } },
  }));
  const aggregator = new OnDeviceAggregator({ storage, sources: [source], now: () => new Date(nowMs), logger: SILENT });
  const snapshot = await aggregator.getSnapshot();
  assert.deepEqual(snapshot.events.map(({ key, endAt, endAtEstimated, status }) => ({ key, endAt, endAtEstimated, status })), [
    { key: 'cutoff', endAt: '2026-11-27T16:30:00.000Z', endAtEstimated: true, status: 'ended' },
    { key: 'overnight', endAt: '2026-12-27T17:00:00.000Z', endAtEstimated: true, status: 'ongoing' },
  ]);
  nowMs = Date.parse('2026-12-28T01:00:00+08:00') + 1;
  const later = await aggregator.getSnapshot();
  assert.deepEqual(later.events.map(({ key, status }) => [key, status]), [['overnight', 'ended']]);
  assert.equal(calls, 0);
});

test('phone aggregator keeps last-good data on a single source failure and returns 503 on a cold total outage', async () => {
  let fail = false;
  let calls = 0;
  const event = (id, company) => ({
    id, key: `demo:${id}`, schoolId: 'demo', schoolName: '示例大学', schoolShort: '示例',
    company, title: company, startAt: '2026-12-29T10:00:00+08:00', endAt: '2026-12-29T11:00:00+08:00',
    place: '示例报告厅', placeUrl: '', mode: 'offline', type: '宣讲会', url: 'https://example.edu/' + id, fetchedAt: nowIso,
  });
  const sources = [
    { id: 'alpha', name: '甲大学', shortName: '甲大', listingUrl: 'https://example.edu/a', note: 'test', fetch: async () => { calls += 1; if (fail) throw new Error('offline'); return { events: [event('a1', '甲公司')] }; } },
    { id: 'beta', name: '乙大学', shortName: '乙大', listingUrl: 'https://example.edu/b', note: 'test', fetch: async () => ({ events: [event('b1', '乙公司')] }) },
  ];
  let nowMs = new Date(nowIso).getTime();
  const aggregator = new OnDeviceAggregator({
    http: {}, sources, storage: memoryStorage(), now: () => new Date(nowMs),
    ttlMs: 1000, errorTtlMs: 500, forceCooldownMs: 0, logger: SILENT,
  });
  const first = await (await aggregator.request('/api/events')).json();
  assert.equal(first.events.length, 2);
  nowMs += 2000;
  fail = true;
  await aggregator.request('/api/events');
  await aggregator.inflight;
  const degraded = await (await aggregator.request('/api/events')).json();
  assert.equal(degraded.meta.degraded, true);
  assert.ok(degraded.events.some((item) => item.company === '甲公司'));
  assert.equal(degraded.sources.find((s) => s.id === 'alpha').status, 'error');
  assert.equal(calls, 2);

  const downSources = sources.map((source) => ({ ...source, fetch: async () => { throw new Error('offline'); } }));
  const cold = new OnDeviceAggregator({ http: {}, sources: downSources, storage: memoryStorage(), now: () => new Date(nowIso), logger: SILENT });
  const downResponse = await cold.request('/api/events');
  assert.equal(downResponse.status, 503);
  const down = await downResponse.json();
  assert.equal(down.error.code, 'ALL_SOURCES_FAILED');
  assert.equal(down.sources.length, 2);
});

test('server and on-device aggregators share one core and produce the same snapshot', async (t) => {
  assert.ok(TalkAggregator.prototype instanceof CoreAggregator);
  assert.ok(OnDeviceAggregator.prototype instanceof CoreAggregator);

  const dir = await mkdtemp(path.join(os.tmpdir(), 'wuhan-talk-shared-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const source = {
    id: 'alpha', name: 'alpha大学', shortName: 'alpha大', listingUrl: 'https://example.edu/alpha',
    fetch: async () => ({
      availableTotal: 3,
      events: [{
        id: 'a1', key: 'alpha:a1', schoolId: 'alpha', schoolName: 'alpha大学', schoolShort: 'alpha大',
        company: '甲公司', title: '甲公司宣讲', startAt: '2026-12-28T10:00:00+08:00', endAt: null,
        place: '报告厅', placeUrl: '', mode: 'offline', type: '线下宣讲会', url: 'https://example.edu/alpha/a1',
      }],
    }),
  };
  const now = () => new Date(nowIso);
  const server = new TalkAggregator({ cacheFile: `${dir}/cache.json`, sources: [source], now, logger: SILENT });
  const mobile = new OnDeviceAggregator({ http: {}, sources: [source], storage: memoryStorage(), now, logger: SILENT });
  const serverSnapshot = await server.getSnapshot();
  const mobileSnapshot = await mobile.getSnapshot();
  assert.deepEqual(serverSnapshot.events, mobileSnapshot.events);
  assert.deepEqual(serverSnapshot.stats, mobileSnapshot.stats);
  assert.deepEqual(serverSnapshot.sources, mobileSnapshot.sources);
  assert.equal(serverSnapshot.events[0].endAtEstimated, true);
  assert.equal(mobileSnapshot.meta.dataLocation, 'device');
});
