import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  combineShanghai,
  companyFromHzauTitle,
  dateTimeToIso,
  decodeHzauPage,
  fetchHust,
  fetchHzau,
  fetchWhu,
  fetchWhut,
  filterByWindow,
  normalizeEvent,
  parseHustList,
  parseHzauCompany,
  parseHzauList,
  parseWhuList,
} from '../src/sources.mjs';

const fixture = (name) => new URL(`./fixtures/${name}`, import.meta.url);
const readText = (name) => readFile(fixture(name), 'utf8');
const readJson = async (name) => JSON.parse(await readText(name));
const jsonResponse = (payload, status = 200) => new Response(JSON.stringify(payload), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8' },
});
const htmlResponse = (text, status = 200) => new Response(text, {
  status,
  headers: { 'content-type': 'text/html; charset=utf-8' },
});

async function withFetchStub(handler, run) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => handler(String(input), init);
  try {
    return await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('date helpers build Beijing timestamps and reject invalid input', () => {
  assert.equal(combineShanghai('2026-12-29', '18:00'), '2026-12-29T18:00:00+08:00');
  assert.equal(combineShanghai('2026-12-29', '9:05'), '2026-12-29T09:05:00+08:00');
  assert.equal(combineShanghai('2026-12-29', '25:00'), null);
  assert.equal(combineShanghai('not-a-date', '18:00'), null);
  assert.equal(dateTimeToIso('2026-12-28 09:30:00'), '2026-12-28T09:30:00+08:00');
  assert.equal(dateTimeToIso('nonsense'), null);
});

test('normalizeEvent fills missing place/online fallbacks and enforces the time window', () => {
  const school = { id: 'demo', name: '示例大学', shortName: '示例', listingUrl: 'https://example.edu/list' };
  const now = new Date('2026-12-28T10:00:00+08:00');
  const online = normalizeEvent({
    id: 'a1', company: '示例科技', title: '示例科技空中宣讲会',
    startAt: '2026-12-29T10:00:00+08:00', mode: 'online', type: '空中宣讲会', url: '/detail/a1',
  }, school, { now });
  assert.equal(online.place, '线上宣讲（入口见来源详情）');
  assert.equal(online.url, 'https://example.edu/detail/a1');
  assert.equal(online.key, 'demo:a1');
  assert.equal(online.endAt, '2026-12-29T04:00:00.000Z');
  assert.equal(online.endAtEstimated, true);

  const expired = normalizeEvent({
    id: 'a2', company: '旧场次', startAt: '2026-10-01T10:00:00+08:00', url: '/detail/a2',
  }, school, { now });
  assert.equal(expired, null);

  const invalid = normalizeEvent({ id: 'a3', company: '坏时间', startAt: 'not-a-date' }, school, { now });
  assert.equal(invalid, null);
});

test('normalization and source window filtering use the effective end time', () => {
  const school = { id: 'demo', name: '示例大学', listingUrl: 'https://example.edu/list' };
  const now = new Date('2026-12-28T00:30:00+08:00');
  const raw = { id: 'a1', company: '示例科技', startAt: '2026-11-27T22:30:00+08:00' };
  const estimated = normalizeEvent(raw, school, { now });
  assert.equal(estimated.endAt, '2026-11-27T16:30:00.000Z');
  assert.equal(estimated.endAtEstimated, true);
  assert.deepEqual(filterByWindow([raw], now), [raw]);

  const afterCutoff = new Date(now.getTime() + 1);
  assert.equal(normalizeEvent(raw, school, { now: afterCutoff }), null);
  assert.deepEqual(filterByWindow([raw], afterCutoff), []);

  for (const endAt of ['bad time', raw.startAt, '2026-11-27T22:29:00+08:00']) {
    assert.equal(normalizeEvent({ ...raw, endAt }, school, { now }).endAtEstimated, true);
  }
  const knownEnd = '2026-11-28T01:00:00+08:00';
  const explicit = normalizeEvent({ ...raw, endAt: knownEnd }, school, { now });
  assert.equal(explicit.endAt, knownEnd);
  assert.equal(explicit.endAtEstimated, false);
  assert.equal(normalizeEvent(estimated, school, { now }).endAtEstimated, true);
});

test('HUST pagination is read from the page, and the newest entries live on the last page', async () => {
  const firstHtml = await readText('hust-page-1.html');
  const lastHtml = await readText('hust-page-last.html');
  const first = parseHustList(firstHtml);
  const last = parseHustList(lastHtml);
  assert.equal(first.total, 8935);
  assert.equal(first.lastPage, 596);
  assert.equal(first.items.length, 15);
  assert.equal(first.items[0].href, '/zjob/1024916.htm');
  assert.equal(first.items[0].timeText, '2020-10-27 09:30');

  assert.equal(last.items.length, 10);
  const target = last.items.find((item) => item.title === '华润燃气2027届校园招聘宣讲会');
  assert.ok(target, 'expected the latest page to contain the 华润燃气 talk');
  assert.equal(target.timeText, '2026-12-14 15:00');
  assert.equal(target.place, '清洁能源大楼N102报告厅');
  assert.equal(target.href, '/zjob/2473985.htm');
});

test('fetchHust reads the first page for pagination, then collects the latest pages', async () => {
  const firstHtml = await readText('hust-page-1.html');
  const lastHtml = await readText('hust-page-last.html');
  const requested = [];
  const now = new Date('2026-12-28T09:00:00+08:00');
  const result = await withFetchStub((url) => {
    requested.push(url);
    return htmlResponse(/searchJob_1\.do/.test(url) ? firstHtml : lastHtml);
  }, () => fetchHust({ now }));

  assert.equal(requested.length, 4, 'one page for pagination + three newest pages');
  assert.ok(requested[0].includes('searchJob_1.do'));
  assert.deepEqual(requested.slice(1).map((url) => url.match(/searchJob_(\d+)\.do/)[1]).sort(), ['594', '595', '596']);
  assert.equal(result.availableTotal, 8935);
  assert.equal(result.events.length, 10, 'duplicate pages collapse into unique events');
  const target = result.events.find((event) => event.company === '华润燃气2027届校园招聘宣讲会');
  assert.ok(target);
  assert.equal(target.startAt, '2026-12-14T15:00:00+08:00');
  assert.equal(target.place, '清洁能源大楼N102报告厅');
  assert.equal(target.endAt, '2026-12-14T09:00:00.000Z', 'HUST lists do not publish an end time');
  assert.equal(target.endAtEstimated, true);
  assert.equal(target.url, 'https://job.hust.edu.cn/zjob/2473985.htm');
  assert.ok(result.events.every((event) => event.company && event.place && event.startAt && event.url));
});

test('HZAU payload is inflated and unwrapped across view layers', async () => {
  const html = await readText('hzau-list.html');
  const decoded = decodeHzauPage(html);
  assert.match(decoded, /<ul class="infoList teachinList">/);
  assert.doesNotMatch(decoded, /^view\d+/);

  const items = parseHzauList(html);
  assert.equal(items.length, 20);
  const first = items[0];
  assert.equal(first.id, '258678');
  assert.equal(first.title, '扬翔股份2027届校园招聘-研后补录专场');
  assert.equal(first.startAt, '2026-12-29T18:00:00+08:00');
  assert.equal(first.endAt, '2026-12-29T19:00:00+08:00');
  assert.equal(first.place, '线上宣讲');
  assert.equal(first.mode, 'online');
  assert.equal(first.url, 'https://hzau.91wllm.cn/teachin/view/id/258678');

  const second = items[1];
  assert.equal(second.place, '四教A109');
  assert.equal(second.mode, 'offline');
  assert.equal(second.startAt, '2026-12-30T14:00:00+08:00');
  assert.equal(second.endAt, '2026-12-30T16:00:00+08:00');

  // The site can also serve a plain mobile list without the compressed payload.
  const plainHtml = await readText('hzau-list-plain.html');
  const plainItems = parseHzauList(plainHtml);
  assert.equal(plainItems.length, 20);
  assert.equal(plainItems[0].id, '258678');
  assert.equal(plainItems[0].startAt, '2026-12-29T18:00:00+08:00');
  assert.equal(plainItems[0].endAt, '2026-12-29T19:00:00+08:00');
  assert.equal(plainItems[0].place, '线上宣讲');
  assert.equal(plainItems[0].mode, 'online');
  assert.equal(plainItems[1].place, '四教A109');
});

test('HZAU company name is read from detail pages, with a safe title fallback', async () => {
  const withCompany = await readText('hzau-detail-company.html');
  const emptyCompany = await readText('hzau-detail-empty-company.html');
  const plainDetail = await readText('hzau-detail-plain.html');
  assert.equal(parseHzauCompany(withCompany), '广西扬翔集团股份有限公司');
  assert.equal(parseHzauCompany(emptyCompany), '');
  assert.equal(parseHzauCompany(plainDetail), '广西扬翔集团股份有限公司');
  assert.equal(companyFromHzauTitle('湖北省乡村振兴投资集团有限公司宣讲会'), '湖北省乡村振兴投资集团有限公司');
  assert.equal(companyFromHzauTitle('某公司2027届校园招聘空中宣讲会'), '某公司');
  assert.equal(companyFromHzauTitle('某公司校园招聘空中宣讲会'), '某公司');
  assert.equal(companyFromHzauTitle('武汉农业集团宣讲会'), '武汉农业集团');
  assert.equal(companyFromHzauTitle('扬翔股份2027届校园招聘-研后补录专场'), '扬翔股份');
});

test('fetchHzau enriches list items with full company names from detail pages', async () => {
  const listHtml = await readText('hzau-list.html');
  const companyHtml = await readText('hzau-detail-company.html');
  const emptyHtml = await readText('hzau-detail-empty-company.html');
  const detailRequests = [];
  const now = new Date('2026-12-28T09:00:00+08:00');
  const result = await withFetchStub((url) => {
    if (url === 'https://hzau.91wllm.cn/teachin') return htmlResponse(listHtml);
    detailRequests.push(url);
    return htmlResponse(url.endsWith('/258678') ? companyHtml : emptyHtml);
  }, () => fetchHzau({ now }));

  assert.equal(detailRequests.length, 20);
  assert.equal(result.events.length, 20);
  const first = result.events.find((event) => event.id === '258678');
  assert.ok(first);
  assert.equal(first.company, '广西扬翔集团股份有限公司');
  assert.equal(first.title, '扬翔股份2027届校园招聘-研后补录专场');
  assert.equal(first.mode, 'online');
  assert.equal(first.place, '线上宣讲');
  const second = result.events.find((event) => event.id === '255674');
  assert.ok(second);
  assert.equal(second.title, '思考乐教育集团（深圳）2027届秋招宣讲会');
  assert.ok(second.company.length >= 4);
  assert.equal(second.company.endsWith('宣讲会'), false, 'a fallback name drops the trailing 宣讲会');
});

test('91wllm enriches a start-only event when its estimated end is still inside the window', async () => {
  const listHtml = '<ul class="infoList teachinList"><li><a href="/teachin/view/id/123">示例企业宣讲会</a></li><li>报告厅</li><li>2026-11-28 09:00</li></ul>';
  const requested = [];
  const result = await withFetchStub((url) => {
    requested.push(url);
    return htmlResponse(url.endsWith('/teachin') ? listHtml : '');
  }, () => fetchHzau({ now: new Date('2026-12-28T10:00:00+08:00') }));

  assert.deepEqual(requested, ['https://hzau.91wllm.cn/teachin', 'https://hzau.91wllm.cn/teachin/view/id/123']);
  assert.equal(result.events[0].endAt, '2026-11-28T03:00:00.000Z');
  assert.equal(result.events[0].endAtEstimated, true);
});

test('WHU list payload exposes company, time, place and online entry links', async () => {
  const payload = await readJson('whu-list.json');
  const { events, total } = parseWhuList(payload, { now: new Date('2026-12-28T09:00:00+08:00') });
  assert.equal(total, 938);
  assert.equal(events.length, 8);

  const online = events.find((event) => event.id === '134fe0c9d7c04019846f2a2425f66429');
  assert.ok(online);
  assert.equal(online.company, '南京途善久文化传播有限公司');
  assert.equal(online.title, '香港科技大学理学院环球海洋资源管理理学硕士项目招生宣讲会线上专场');
  assert.equal(online.startAt, '2026-12-28T18:00:00+08:00');
  assert.equal(online.endAt, '2026-12-28T19:00:00+08:00');
  assert.equal(online.mode, 'online');
  assert.equal(online.place, '线上宣讲（入口见来源详情）');
  assert.equal(online.placeUrl, 'https://d.xiumius.cn/board/v6/1zDRXK/1FW3yw?share_depth=1');
  assert.equal(online.url, 'https://xsjy.whu.edu.cn/f/recruitmentFair/show?recruitmentFairId=134fe0c9d7c04019846f2a2425f66429');

  const offline = events.find((event) => event.id === '7388faa253344a279bf3d4417522f885');
  assert.ok(offline);
  assert.equal(offline.company, '北京学而思教育科技有限公司');
  assert.equal(offline.place, '文理学部教五103');
  assert.equal(offline.placeUrl, '');
  assert.equal(offline.mode, 'offline');
  assert.equal(offline.endAt, '2026-12-26T17:00:00+08:00');
});

test('fetchWhu requests a page token, posts the list query and attaches the token', async () => {
  const payload = await readJson('whu-list.json');
  const seen = { token: false, listBody: null };
  let tokenCalls = 0;
  const now = new Date('2026-12-28T09:00:00+08:00');
  const result = await withFetchStub((url, init) => {
    if (url.includes('/f/ajaxHome/getToken')) {
      tokenCalls += 1;
      return jsonResponse({ state: 1, data: 'test-token' });
    }
    if (url.includes('/f/recruitmentFair/ajax_frontRecruitfair')) {
      seen.token = init.headers?.token === 'test-token';
      seen.listBody = new URLSearchParams(String(init.body || ''));
      return jsonResponse(payload);
    }
    throw new Error('unexpected URL ' + url);
  }, () => fetchWhu({ now }));

  assert.equal(tokenCalls, 1);
  assert.equal(seen.token, true);
  assert.equal(seen.listBody.get('pageNo'), '1');
  assert.equal(seen.listBody.get('pageSize'), '50');
  assert.equal(result.events.length, 8);
  assert.equal(result.availableTotal, 938);
});

test('fetchWhut requests a visitor token and merges offline + online tabs', async () => {
  const offline = await readJson('whut-offline.json');
  const online = await readJson('whut-online.json');
  const seen = { authCalls: 0, listCalls: [] };
  const now = new Date('2026-12-28T09:00:00+08:00');
  const result = await withFetchStub((url, init) => {
    if (url.includes('/wx/getselock')) {
      seen.authCalls += 1;
      assert.equal(new URL(url).searchParams.get('login_admin_school_id'), 'b525083d-b83c-4c7e-892f-29909421d961');
      return jsonResponse({ code: 0, msg: '获取成功', data: { lock: 'test-lock', expTime: 9999999999 } });
    }
    if (url.includes('/preach/getlist')) {
      const body = new URLSearchParams(String(init.body || ''));
      const isair = body.get('isair');
      assert.equal(body.get('login_user_id'), '1');
      assert.equal(init.headers?.auth, 'test-lock');
      seen.listCalls.push(isair);
      return jsonResponse(isair === '1' ? offline : online);
    }
    throw new Error('unexpected URL ' + url);
  }, () => fetchWhut({ now }));

  assert.equal(seen.authCalls, 1);
  assert.deepEqual(seen.listCalls.sort(), ['1', '2']);
  assert.ok(result.events.length > 0);
  assert.equal(result.availableTotal, offline.data.count + online.data.count);

  const offlineEvent = result.events.find((event) => event.id === '261e02bb-a6ba-a494-2173-d5377f4b85ab');
  assert.ok(offlineEvent);
  assert.equal(offlineEvent.company, '长沙恒飞电缆有限公司');
  assert.equal(offlineEvent.title, '武汉理工大学&恒飞电缆2027届校园宣讲会');
  assert.equal(offlineEvent.mode, 'offline');
  assert.equal(offlineEvent.place, '马房山校区，东院就业大楼延长石油招聘厅(原二号厅）');
  assert.equal(offlineEvent.startAt, '2026-12-28T09:30:00+08:00');
  assert.equal(offlineEvent.endAt, '2026-12-28T11:00:00+08:00');
  assert.equal(offlineEvent.url, 'https://scc.whut.edu.cn/#/preachMeeting/261e02bb-a6ba-a494-2173-d5377f4b85ab/1');

  const onlineEvent = result.events.find((event) => event.id === 'bcfc10e0-b4fd-81ab-1d01-31f17a9fb101');
  assert.ok(onlineEvent);
  assert.equal(onlineEvent.company, '晓禾教育科技（武汉）有限公司');
  assert.equal(onlineEvent.mode, 'online');
  assert.equal(onlineEvent.type, '空中宣讲会');
  assert.equal(onlineEvent.place, '线上宣讲（入口见来源详情）');

  for (const event of result.events) {
    assert.ok(event.company && event.startAt && event.place && event.url);
    assert.ok(event.key.startsWith('whut:'));
  }
});
