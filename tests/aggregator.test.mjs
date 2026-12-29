import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AllSourcesFailedError, RateLimitError, TalkAggregator, eventStatus } from '../src/aggregator.mjs';

const SILENT = { info() {}, warn() {}, error() {} };
const T0 = new Date('2026-12-28T10:00:00+08:00').getTime();

function event(schoolId, id, startAt, endAt, company, extra = {}) {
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
    fetchedAt: new Date(T0).toISOString(),
    ...extra,
  };
}

function source(id, fetchFn) {
  return { id, name: `${id}大学`, shortName: `${id}大`, listingUrl: `https://example.edu/${id}`, note: '自动化测试来源', fetch: fetchFn };
}

async function makeTempCache(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wuhan-talk-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return path.join(dir, 'cache.json');
}

test('eventStatus respects explicit times and applies a two-hour estimate across midnight', () => {
  const now = new Date('2026-12-28T10:00:00+08:00').getTime();
  assert.equal(eventStatus({ startAt: '2026-12-29T10:00:00+08:00', endAt: null }, now), 'upcoming');
  assert.equal(eventStatus({ startAt: '2026-12-28T09:00:00+08:00', endAt: '2026-12-28T11:00:00+08:00' }, now), 'ongoing');
  assert.equal(eventStatus({ startAt: '2026-12-28T09:00:00+08:00', endAt: '2026-12-28T09:30:00+08:00' }, now), 'ended');
  assert.equal(eventStatus({ startAt: '2026-12-28T08:00:00+08:00', endAt: null }, now), 'ongoing');
  assert.equal(eventStatus({ startAt: '2026-12-28T08:00:00+08:00', endAt: null }, now + 1), 'ended');
  assert.equal(eventStatus({ startAt: '2026-12-27T23:00:00+08:00', endAt: null }, now), 'ended');
  const crossesMidnight = { startAt: '2026-12-27T23:00:00+08:00' };
  const estimatedEnd = Date.parse('2026-12-28T01:00:00+08:00');
  assert.equal(eventStatus(crossesMidnight, estimatedEnd), 'ongoing');
  assert.equal(eventStatus(crossesMidnight, estimatedEnd + 1), 'ended');
});

test('cold cache is fetched once, filtered to the 30-day window and served from memory afterwards', async (t) => {
  const cacheFile = await makeTempCache(t);
  let nowMs = T0;
  let alphaCalls = 0;
  let betaCalls = 0;
  const alpha = source('alpha', async () => {
    alphaCalls += 1;
    return {
      availableTotal: 42,
      events: [
        event('alpha', 'upcoming', '2026-12-29T10:00:00+08:00', '2026-12-29T11:00:00+08:00', '甲公司 upcoming'),
        event('alpha', 'ended', '2026-12-27T10:00:00+08:00', '2026-12-27T11:00:00+08:00', '甲公司 ended'),
        event('alpha', 'old', '2026-10-01T10:00:00+08:00', '2026-10-01T11:00:00+08:00', '甲大学 旧场次'),
      ],
    };
  });
  const beta = source('beta', async () => {
    betaCalls += 1;
    return {
      events: [
        event('beta', 'ongoing', '2026-12-28T09:00:00+08:00', '2026-12-28T11:00:00+08:00', '乙公司 ongoing'),
        event('beta', 'today-no-end', '2026-12-28T09:30:00+08:00', null, '乙公司 今日无结束时间', { mode: 'online', place: '线上宣讲（入口见来源详情）' }),
      ],
    };
  });
  const aggregator = new TalkAggregator({
    cacheFile, ttlMs: 10 * 60 * 1000, errorTtlMs: 2 * 60 * 1000, forceCooldownMs: 0,
    sources: [alpha, beta], now: () => new Date(nowMs), logger: SILENT,
  });

  const first = await aggregator.getSnapshot();
  assert.equal(alphaCalls, 1);
  assert.equal(betaCalls, 1);
  assert.equal(first.events.length, 4, 'the 2026-10-01 event falls outside the window');
  assert.deepEqual(first.stats, { total: 4, active: 3, upcoming: 1, ongoing: 2, ended: 1, today: 2 });
  const noEnd = first.events.find((e) => e.id === 'today-no-end');
  assert.equal(noEnd.endAt, '2026-12-28T03:30:00.000Z');
  assert.equal(noEnd.endAtEstimated, true);
  assert.equal(first.events.find((e) => e.id === 'ongoing').endAtEstimated, false);
  assert.equal(first.meta.refreshing, false);
  assert.equal(first.meta.degraded, false);
  assert.equal(first.meta.stale, false);
  assert.equal(first.sources.find((s) => s.id === 'alpha').count, 2);
  assert.equal(first.sources.find((s) => s.id === 'alpha').availableTotal, 42);
  assert.equal(first.sources.find((s) => s.id === 'beta').count, 2);
  assert.match(first.meta.updatedAt, /^2026-12-28T02:00:00\.000Z$/);

  const second = await aggregator.getSnapshot();
  assert.equal(alphaCalls, 1, 'a fresh cache must not hit upstream again');
  assert.equal(betaCalls, 1);
  assert.equal(second.stats.total, 4);

  const cache = JSON.parse(await readFile(cacheFile, 'utf8'));
  assert.equal(cache.version, 1);
  assert.equal(cache.sources.alpha.events.length, 3, 'the on-disk snapshot keeps what the source returned');
});

test('expired cache serves stale data immediately, refreshes in the background, then swaps in fresh data', async (t) => {
  const cacheFile = await makeTempCache(t);
  let nowMs = T0;
  let version = 1;
  let calls = 0;
  const alpha = source('alpha', async () => {
    calls += 1;
    return {
      events: [event('alpha', 'a', '2026-12-29T10:00:00+08:00', '2026-12-29T11:00:00+08:00', `甲公司 v${version}`)],
    };
  });
  const beta = source('beta', async () => ({ events: [] }));
  const aggregator = new TalkAggregator({
    cacheFile, ttlMs: 600_000, forceCooldownMs: 0, sources: [alpha, beta],
    now: () => new Date(nowMs), logger: SILENT,
  });
  await aggregator.getSnapshot();
  assert.equal(calls, 1);

  nowMs += 11 * 60 * 1000;
  version = 2;
  const stale = await aggregator.getSnapshot();
  assert.equal(stale.events[0].company, '甲公司 v1', 'stale-while-revalidate returns the old snapshot first');
  assert.equal(stale.meta.refreshing, true);
  assert.equal(stale.meta.stale, true);
  const pending = aggregator.inflight;
  assert.ok(pending);
  await pending;

  const fresh = await aggregator.getSnapshot();
  assert.equal(calls, 2);
  assert.equal(fresh.events[0].company, '甲公司 v2');
  assert.equal(fresh.meta.refreshing, false);
  assert.equal(fresh.meta.stale, false);
  assert.equal(fresh.meta.updatedAt, new Date(nowMs).toISOString());
});

test('one failed source keeps its previous events and marks the snapshot degraded', async (t) => {
  const cacheFile = await makeTempCache(t);
  let nowMs = T0;
  let failAlpha = false;
  let alphaCalls = 0;
  let updatedByFetch = new Map();
  const alpha = source('alpha', async () => {
    alphaCalls += 1;
    if (failAlpha) throw new Error('alpha 官网维护中');
    return {
      events: [event('alpha', 'a1', '2026-12-29T10:00:00+08:00', '2026-12-29T11:00:00+08:00', '甲公司 保留场次')],
    };
  });
  const beta = source('beta', async () => ({
    events: [event('beta', 'b1', '2026-12-29T14:00:00+08:00', '2026-12-29T15:00:00+08:00', updatedByFetch.get('beta') || '乙公司 v1')],
  }));
  const aggregator = new TalkAggregator({
    cacheFile, ttlMs: 600_000, errorTtlMs: 120_000, forceCooldownMs: 0,
    sources: [alpha, beta], now: () => new Date(nowMs), logger: SILENT,
  });
  const initial = await aggregator.getSnapshot();
  assert.equal(initial.sources.find((s) => s.id === 'alpha').status, 'ok');

  nowMs += 11 * 60 * 1000;
  failAlpha = true;
  updatedByFetch.set('beta', '乙公司 v2');
  await aggregator.getSnapshot();
  if (aggregator.inflight) await aggregator.inflight;

  const degraded = await aggregator.getSnapshot();
  assert.equal(degraded.meta.degraded, true);
  assert.equal(degraded.meta.stale, true);
  assert.equal(degraded.meta.refreshing, false);
  const alphaStatus = degraded.sources.find((s) => s.id === 'alpha');
  assert.equal(alphaStatus.status, 'error');
  assert.equal(alphaStatus.stale, true);
  assert.equal(alphaStatus.count, 1, 'the previously fetched alpha event is still shown');
  assert.match(alphaStatus.error, /alpha 官网维护中/);
  assert.ok(degraded.events.some((e) => e.company === '甲公司 保留场次'));
  assert.ok(degraded.events.some((e) => e.company === '乙公司 v2'));
  const nextRefresh = new Date(degraded.meta.nextRefreshAt).getTime();
  assert.equal(nextRefresh, nowMs + 120_000, 'failed refreshes are retried sooner than the normal TTL');
  assert.equal(alphaCalls, 2);
});

test('a cold total outage throws AllSourcesFailedError; a later recovery succeeds', async (t) => {
  const cacheFile = await makeTempCache(t);
  let healthy = false;
  const alpha = source('alpha', async () => {
    if (!healthy) throw new Error('alpha down');
    return { events: [event('alpha', 'a1', '2026-12-29T10:00:00+08:00', '2026-12-29T11:00:00+08:00', '恢复后的场次')] };
  });
  const beta = source('beta', async () => {
    if (!healthy) throw new Error('beta down');
    return { events: [] };
  });
  const aggregator = new TalkAggregator({
    cacheFile, ttlMs: 600_000, forceCooldownMs: 0, sources: [alpha, beta],
    now: () => new Date(T0), logger: SILENT,
  });

  await assert.rejects(() => aggregator.getSnapshot(), (error) => {
    assert.ok(error instanceof AllSourcesFailedError);
    assert.equal(error.code, 'ALL_SOURCES_FAILED');
    assert.equal(error.sources.length, 2);
    assert.equal(error.sources[0].id, 'alpha');
    return true;
  });
  assert.equal(aggregator.memory, null);

  healthy = true;
  const recovered = await aggregator.getSnapshot();
  assert.equal(recovered.events.length, 1);
  assert.equal(recovered.meta.degraded, false);
});

test('disk cache survives a restart and is served without hitting upstream while fresh', async (t) => {
  const cacheFile = await makeTempCache(t);
  let calls = 0;
  const alpha = source('alpha', async () => {
    calls += 1;
    return { events: [event('alpha', 'a1', '2026-11-28T08:30:00+08:00', null, '跨进程缓存场次')] };
  });
  const options = { cacheFile, ttlMs: 600_000, forceCooldownMs: 0, now: () => new Date(T0), logger: SILENT };
  const first = new TalkAggregator({ ...options, sources: [alpha] });
  await first.getSnapshot();
  assert.equal(calls, 1);

  const second = new TalkAggregator({ ...options, sources: [alpha] });
  await second.init();
  assert.ok(second.memory);
  assert.equal(second.memory.sources.alpha.events[0].endAt, null, 'the persisted data still has the legacy shape');
  const snapshot = await second.getSnapshot();
  assert.equal(calls, 1, 'a fresh disk cache must be served without a network call');
  assert.equal(snapshot.events.length, 1, 'an end within the window keeps an event whose start was outside it');
  assert.equal(snapshot.events[0].company, '跨进程缓存场次');
  assert.equal(snapshot.events[0].endAt, '2026-11-28T02:30:00.000Z');
  assert.equal(snapshot.events[0].endAtEstimated, true);
  assert.equal(snapshot.events[0].status, 'ended');
});

test('manual refresh is coalesced and rate-limited by a short cooldown', async (t) => {
  const cacheFile = await makeTempCache(t);
  let nowMs = T0;
  let calls = 0;
  const alpha = source('alpha', async () => {
    calls += 1;
    return { events: [event('alpha', 'a1', '2026-12-29T10:00:00+08:00', '2026-12-29T11:00:00+08:00', `甲公司 手动 ${calls}`)] };
  });
  const aggregator = new TalkAggregator({
    cacheFile, ttlMs: 600_000, forceCooldownMs: 20_000, sources: [alpha],
    now: () => new Date(nowMs), logger: SILENT,
  });
  await aggregator.init();
  const first = await aggregator.forceRefresh();
  assert.equal(first.events[0].company, '甲公司 手动 1');
  assert.equal(calls, 1);
  await assert.rejects(() => aggregator.forceRefresh(), (error) => {
    assert.ok(error instanceof RateLimitError);
    assert.equal(error.code, 'RATE_LIMITED');
    assert.equal(error.retryAfterSeconds, 20);
    return true;
  });
  assert.equal(calls, 1);

  nowMs += 20_000;
  const second = await aggregator.forceRefresh();
  assert.equal(second.events[0].company, '甲公司 手动 2');
  assert.equal(calls, 2);
});
