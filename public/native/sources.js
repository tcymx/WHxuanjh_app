/* Phone-side scrapers for the Wuhan universities listed in 大学与信息来源网址.txt.
 *
 * No Node.js APIs are used here. All network calls go through the injected
 * `http` client, which in the installed app is backed by CapacitorHttp
 * (native HTTP, no CORS). The parsing rules intentionally mirror the original
 * server-side adapters so the UI keeps receiving the same unified schema. */

import { strFromU8, unzlibSync } from '../vendor/fflate.js';
import { resolveEventTiming } from './event-time.js';

export const PAST_WINDOW_DAYS = 30;
export const DAY_MS = 24 * 60 * 60 * 1000;

const WHUT_BASE = 'https://scc.whut.edu.cn';
const WHUT_PUBLIC_SCHOOL_ID = 'b525083d-b83c-4c7e-892f-29909421d961';
const HUST_BASE = 'https://job.hust.edu.cn';
const WHU_BASE = 'https://xsjy.whu.edu.cn';
const ZUEL_BASE = 'https://jyzx.zuel.edu.cn';

/** Twelve schools share the same 91wllm career-site engine (compressed or plain list). */
export const WLLM_SCHOOLS = {
  hzau:  { base: 'https://hzau.91wllm.cn',  name: '华中农业大学',   shortName: '华中农大' },
  ccnu:  { base: 'https://ccnu.91wllm.cn',  name: '华中师范大学',   shortName: '华中师大' },
  cug:   { base: 'https://cug.91wllm.cn',   name: '中国地质大学',   shortName: '中国地大' },
  wust:  { base: 'https://wust.91wllm.cn',  name: '武汉科技大学',   shortName: '武科大' },
  hubu:  { base: 'https://hubu.91wllm.cn',  name: '湖北大学',       shortName: '湖大' },
  scuec: { base: 'https://scuec.91wllm.cn', name: '中南民族大学',   shortName: '中南民大' },
  wit:   { base: 'https://wit.91wllm.cn',   name: '武汉工程大学',   shortName: '武汉工程' },
  wtu:   { base: 'https://wtu.91wllm.cn',   name: '武汉纺织大学',   shortName: '武汉纺织' },
  whpu:  { base: 'https://whpu.91wllm.cn',  name: '武汉轻工大学',   shortName: '武汉轻工' },
  hbut:  { base: 'https://hbut.91wllm.cn',  name: '湖北工业大学',   shortName: '湖北工业' },
  hbtcm: { base: 'https://hbtcm.91wllm.cn', name: '湖北中医药大学', shortName: '湖北中医' },
  jhun:  { base: 'https://jhun.91wllm.cn',  name: '江汉大学',       shortName: '江汉大学' },
};

export const SOURCE_URLS = {
  whut: 'https://scc.whut.edu.cn/#/preachMeeting',
  hust: 'https://job.hust.edu.cn/searchJob_1.do?fbsj=&sdate=&edate=&q=&type=0',
  hzau: 'https://hzau.91wllm.cn/teachin',
  ccnu: 'https://ccnu.91wllm.cn/teachin',
  cug: 'https://cug.91wllm.cn/teachin',
  wust: 'https://wust.91wllm.cn/teachin',
  hubu: 'https://hubu.91wllm.cn/teachin',
  scuec: 'https://scuec.91wllm.cn/teachin',
  wit: 'https://wit.91wllm.cn/teachin',
  wtu: 'https://wtu.91wllm.cn/teachin',
  whpu: 'https://whpu.91wllm.cn/teachin',
  hbut: 'https://hbut.91wllm.cn/teachin',
  hbtcm: 'https://hbtcm.91wllm.cn/teachin',
  jhun: 'https://jhun.91wllm.cn/teachin',
  whu: 'https://xsjy.whu.edu.cn/frontpage/whu/html/recruitmentFairList.html',
  zuel: 'https://jyzx.zuel.edu.cn/home/career?type=1',
};

export const SCHOOLS = Object.fromEntries(Object.entries({
  whut: { name: '武汉理工大学', shortName: '武汉理工' },
  hust: { name: '华中科技大学', shortName: '华中科大' },
  ...Object.fromEntries(Object.entries(WLLM_SCHOOLS).map(([id, s]) => [id, { name: s.name, shortName: s.shortName }])),
  whu: { name: '武汉大学', shortName: '武大' },
  zuel: { name: '中南财经政法大学', shortName: '中南财大' },
}).map(([id, school]) => [id, { id, ...school }]));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function run() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', middot: '·',
  mdash: '—', ndash: '–', hellip: '…', copy: '©', reg: '®', times: '×',
};

export function decodeEntities(input = '') {
  return String(input).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (whole, code) => {
    const lower = code.toLowerCase();
    if (lower.startsWith('#x')) {
      const value = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(value) ? String.fromCodePoint(value) : whole;
    }
    if (lower.startsWith('#')) {
      const value = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(value) ? String.fromCodePoint(value) : whole;
    }
    return NAMED_ENTITIES[lower] ?? whole;
  });
}

export function cleanText(input = '') {
  return decodeEntities(String(input).replace(/<[^>]*>/g, ' '))
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function combineShanghai(date, time) {
  const dateText = String(date || '').trim();
  const timeText = String(time || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText) || !/^\d{1,2}:\d{2}(?::\d{2})?$/.test(timeText)) return null;
  const [hour, minute] = timeText.split(':');
  const hh = hour.padStart(2, '0');
  if (Number(hh) > 23 || Number(minute) > 59) return null;
  const iso = `${dateText}T${hh}:${minute}:00+08:00`;
  return Number.isNaN(new Date(iso).getTime()) ? null : iso;
}

export function dateTimeToIso(input) {
  const match = String(input || '').trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2}(?::\d{2})?)/);
  if (!match) return null;
  return combineShanghai(match[1], match[2]);
}

export function normalizeEvent(raw, school, { now = new Date(), windowDays = PAST_WINDOW_DAYS } = {}) {
  if (!raw) return null;
  const id = cleanText(raw.id);
  if (!id) return null;

  let startAt = raw.startAt;
  if (!startAt) startAt = raw.startTime ? dateTimeToIso(raw.startTime) : combineShanghai(raw.date, raw.time);
  const timing = resolveEventTiming({
    startAt,
    endAt: raw.endAt || (raw.endTime ? dateTimeToIso(raw.endTime) : null),
    endAtEstimated: raw.endAtEstimated,
  });
  if (!timing) return null;

  const mode = raw.mode === 'online' ? 'online' : 'offline';
  const company = cleanText(raw.company) || cleanText(raw.title) || '未注明单位';
  const title = cleanText(raw.title) || company;
  const fallbackPlace = mode === 'online' ? '线上宣讲（入口见来源详情）' : '地点待定，请查看来源详情';
  const place = cleanText(raw.place) || fallbackPlace;
  const placeUrl = /^https?:\/\//i.test(String(raw.placeUrl || '').trim()) ? String(raw.placeUrl).trim() : '';
  const type = cleanText(raw.type) || (mode === 'online' ? '空中宣讲会' : '线下宣讲会');

  let url;
  const schoolBase = school.listingUrl || SOURCE_URLS[school.id] || '';
  try {
    url = new URL(raw.url || '', schoolBase).href;
    if (!/^https?:\/\//i.test(url)) url = schoolBase;
  } catch {
    url = schoolBase;
  }

  const event = {
    id,
    key: `${school.id}:${id}`,
    schoolId: school.id,
    schoolName: school.name,
    schoolShort: school.shortName,
    company,
    title,
    startAt,
    endAt: timing.endAt,
    endAtEstimated: timing.endAtEstimated,
    place,
    placeUrl,
    mode,
    type,
    url,
    fetchedAt: raw.fetchedAt || '',
  };

  if (raw.keepWithoutWindow !== true && windowDays !== null) {
    const cutoff = now.getTime() - windowDays * DAY_MS;
    if (timing.endMs < cutoff) return null;
  }
  return event;
}

/* ------------------------------------------------------------------ */
/* 1. 武汉理工大学 — public mobile JSON API (visitor token)            */
/* ------------------------------------------------------------------ */

export async function fetchWhut({ now = new Date(), windowDays = PAST_WINDOW_DAYS, http }) {
  const baseHeaders = { accept: 'application/json, text/plain, */*', origin: WHUT_BASE, referer: `${WHUT_BASE}/` };
  const query = new URLSearchParams({
    login_user_id: '1',
    login_admin_school_id: WHUT_PUBLIC_SCHOOL_ID,
    login_admin_school_code: '10497',
  });
  const authJson = await http.json(`${WHUT_BASE}/mobile.php/wx/getselock?${query}`, {
    headers: { ...baseHeaders, token: '' },
  });
  const lock = authJson?.data?.lock;
  if (authJson?.code !== 0 || !lock) throw new Error(`官网访客令牌获取失败：${authJson?.msg || '未知错误'}`);

  const tabs = [
    { isair: 1, mode: 'offline', type: '线下宣讲会' },
    { isair: 2, mode: 'online', type: '空中宣讲会' },
  ];
  const results = await Promise.all(tabs.map(async (tab) => {
    const form = new URLSearchParams({
      keywords: '', province_id: '', city_id: '', page: '1', size: '50', isair: String(tab.isair),
      login_user_id: '1', login_admin_school_code: '10497',
      school_id: WHUT_PUBLIC_SCHOOL_ID, login_admin_school_id: WHUT_PUBLIC_SCHOOL_ID,
    });
    const json = await http.json(`${WHUT_BASE}/mobile.php/preach/getlist`, {
      method: 'POST',
      headers: {
        ...baseHeaders,
        auth: lock,
        token: '',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'x-requested-with': 'XMLHttpRequest',
        referer: `${WHUT_BASE}/#/preachMeeting`,
      },
      body: form.toString(),
    });
    if (json?.code !== 0 || !Array.isArray(json?.data?.list)) {
      throw new Error(`宣讲会列表返回异常：${json?.msg || '未知错误'}`);
    }
    return { tab, json };
  }));

  const seen = new Map();
  let availableTotal = 0;
  for (const { tab, json } of results) {
    availableTotal += Number(json.data.count) || 0;
    for (const item of json.data.list) {
      const event = normalizeEvent({
        id: item.id,
        company: item.com_id_name || item.title,
        title: item.title,
        startAt: combineShanghai(item.hold_date, item.hold_starttime),
        endAt: combineShanghai(item.hold_date, item.hold_endtime),
        place: item.tmp_field_name || item.address || item.field_id_name || '',
        mode: tab.mode,
        type: tab.type,
        url: `${WHUT_BASE}/#/preachMeeting/${item.id}/1`,
        fetchedAt: now.toISOString(),
      }, SCHOOLS.whut, { now, windowDays });
      if (event) seen.set(event.key, event);
    }
  }
  return { events: [...seen.values()], availableTotal };
}

/* ------------------------------------------------------------------ */
/* 2. 华中科技大学 — server-rendered pages; newest entries on last page */
/* ------------------------------------------------------------------ */

const HUST_PAGE_QUERY = 'fbsj=&sdate=&edate=&q=&type=0';
const HUST_ITEM_PATTERN =
  /<span class="n1">\s*<a href="([^"]+)"(?:[^>]*?title="([^"]*)")?[^>]*>([\s\S]*?)<\/a>\s*<\/span>\s*<span class="n2">([\s\S]*?)<\/span>\s*<span class="n3">([\s\S]*?)<\/span>/g;

export function parseHustList(html = '') {
  const items = [];
  for (const match of String(html).matchAll(HUST_ITEM_PATTERN)) {
    const href = decodeEntities(match[1]);
    const title = cleanText(match[2] || match[3]);
    if (!href || !title) continue;
    items.push({ href, title, timeText: cleanText(match[4]), place: cleanText(match[5]) });
  }
  const totalMatch = String(html).match(/共\s*(\d+)\s*条记录/);
  const total = totalMatch ? Number(totalMatch[1]) : items.length;
  const pageNumbers = [...String(html).matchAll(/searchJob_(\d+)\.do/g)].map((match) => Number(match[1]));
  let lastPage = pageNumbers.length ? Math.max(...pageNumbers) : 1;
  if (total > 0 && (!pageNumbers.length || lastPage === 1)) lastPage = Math.max(1, Math.ceil(total / Math.max(items.length, 1)));
  if (total === 0) lastPage = 1;
  return { items, total, lastPage };
}

function hustPageUrl(page) {
  return `${HUST_BASE}/searchJob_${page}.do?${HUST_PAGE_QUERY}`;
}

export async function fetchHust({ now = new Date(), windowDays = PAST_WINDOW_DAYS, http }) {
  const headers = { referer: `${HUST_BASE}/`, accept: 'text/html,application/xhtml+xml' };
  const firstHtml = await http.text(hustPageUrl(1), { headers });
  const first = parseHustList(firstHtml);
  if (first.total === 0) return { events: [], availableTotal: 0 };

  const pageNumbers = [...new Set([first.lastPage, first.lastPage - 1, first.lastPage - 2].filter((page) => page >= 1))].sort((a, b) => a - b);
  const pageHtml = new Map();
  if (pageNumbers.includes(1)) pageHtml.set(1, firstHtml);
  await Promise.all(pageNumbers.filter((page) => page !== 1).map(async (page) => {
    pageHtml.set(page, await http.text(hustPageUrl(page), { headers }));
  }));

  const seen = new Map();
  for (const page of pageNumbers) {
    const parsed = page === 1 ? first : parseHustList(pageHtml.get(page));
    for (const item of parsed.items) {
      let absoluteUrl;
      let pathname;
      try {
        absoluteUrl = new URL(item.href, HUST_BASE).href;
        pathname = new URL(absoluteUrl).pathname.replace(/^\/+/, '');
      } catch {
        continue;
      }
      const isCompanyPage = /\/extxjh\//.test(absoluteUrl);
      const online = /空中宣讲|线上宣讲|腾讯会议|直播/.test(`${item.title} ${item.place}`);
      const event = normalizeEvent({
        id: pathname || absoluteUrl,
        company: item.title,
        title: item.title,
        startAt: dateTimeToIso(item.timeText),
        place: item.place,
        mode: online ? 'online' : 'offline',
        type: isCompanyPage ? '宣讲会' : '招聘会',
        url: absoluteUrl,
        fetchedAt: now.toISOString(),
      }, SCHOOLS.hust, { now, windowDays });
      if (event) seen.set(event.key, event);
    }
  }
  return { events: [...seen.values()], availableTotal: first.total };
}

/* ------------------------------------------------------------------ */
/* 3. 华中农业大学 — compressed list embedded in the page; details      */
/* ------------------------------------------------------------------ */

function base64ToBytes(input) {
  const binary = atob(String(input).replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function decodeHzauPage(pageHtml = '') {
  const payload = String(pageHtml).match(/unzip\(\s*["']([A-Za-z0-9+/=_\-\s]+)["']\s*\)/);
  if (!payload) throw new Error('页面中未找到宣讲会数据块（页面结构可能已变化）');
  let text;
  try {
    text = strFromU8(unzlibSync(base64ToBytes(payload[1])));
  } catch {
    throw new Error('宣讲会数据块解压失败（页面结构可能已变化）');
  }
  for (let i = 0; i < 6; i += 1) {
    const marker = text.match(/^\s*view\d+[a-z]*\s+/i);
    if (!marker) break;
    const rest = text.slice(marker[0].length);
    if (rest.length > 120 && /^[A-Za-z0-9+/=\s]+$/.test(rest)) text = strFromU8(base64ToBytes(rest));
    else text = rest;
  }
  return text;
}

function parseHzauTime(text) {
  const match = String(text || '').match(/(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})(?:\s*[-–—~至]\s*(\d{1,2}:\d{2}))?/);
  if (!match) return { startAt: null, endAt: null };
  return {
    startAt: combineShanghai(match[1], match[2]),
    endAt: match[3] ? combineShanghai(match[1], match[3]) : null,
  };
}

export function parseHzauList(pageHtml = '', base = WLLM_SCHOOLS.hzau.base) {
  const raw = String(pageHtml);
  const packed = /unzip\s*\(/.test(raw);
  const decoded = packed ? decodeHzauPage(raw) : raw;
  const items = [];
  for (const match of decoded.matchAll(/<ul class="infoList teachinList">([\s\S]*?)<\/ul>/g)) {
    const block = match[1];
    const lis = [...block.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((item) => item[1]);
    if (lis.length < 2) continue;
    const anchor = lis[0].match(/<a[^>]*href="([^"]+)"([^>]*)>([\s\S]*?)<\/a>/);
    if (!anchor) continue;
    const href = decodeEntities(anchor[1]);
    const idMatch = href.match(/\/teachin\/view\/id\/(\d+)/);
    const id = idMatch ? idMatch[1] : href;
    const titleAttr = anchor[2].match(/title="([^"]*)"/);
    const title = cleanText(titleAttr ? titleAttr[1] : anchor[3]);
    const place = cleanText(lis[1]);
    const timeText = cleanText(lis[2]);
    const online = /status-online/.test(lis[0]) || /线上/.test(place);
    const { startAt, endAt } = parseHzauTime(timeText);
    if (!title || !startAt) continue;
    items.push({
      id, title, company: title, startAt, endAt, timeText, place,
      mode: online ? 'online' : 'offline',
      type: online ? '线上宣讲会' : '线下宣讲会',
      url: href.startsWith('http') ? `${base}${new URL(href).pathname}` : `${base}${href}`,
    });
  }

  // The HZAU server can serve a plain mobile list (no compressed payload)
  // depending on its edge/session variant. That markup uses the same detail
  // URLs but a different list layout, so parse it as a fallback.
  if (!items.length && !packed) {
    for (const match of raw.matchAll(/<a\s+href="(\/teachin\/view\/id\/\d+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const href = decodeEntities(match[1]);
      const block = match[2];
      const titleMatch = block.match(/<span class="text-titles">([\s\S]*?)<\/span>/);
      if (!titleMatch) continue;
      const title = cleanText(titleMatch[1]);
      const stateMatch = block.match(/<span class="State[^"]*">([\s\S]*?)<\/span>/);
      const stateText = cleanText(stateMatch?.[1] || '');
      const placeMatch = block.match(/<span class="icon-map-marker[^"]*">([\s\S]*?)<\/span>/);
      const place = cleanText(placeMatch?.[1] || '');
      const timeMatch = block.match(/<p class="icon-time">([\s\S]*?)<\/p>/);
      const timeText = cleanText(timeMatch?.[1] || '');
      const { startAt, endAt } = parseHzauTime(timeText);
      if (!title || !startAt) continue;
      const online = /空中|线上/.test(stateText) || /线上/.test(place);
      const idMatch = href.match(/\/teachin\/view\/id\/(\d+)/);
      items.push({
        id: idMatch ? idMatch[1] : href,
        title, company: title, startAt, endAt, timeText, place,
        mode: online ? 'online' : 'offline',
        type: online ? '线上宣讲会' : '线下宣讲会',
        url: `${base}${href}`,
      });
    }
  }
  return items;
}

export function parseHzauCompany(detailHtml = '') {
  const text = String(detailHtml);
  const match =
    text.match(/<div class="title-message">[\s\S]*?<a[^>]*href="\/company\/view\/id\/\d+"[^>]*>([\s\S]*?)<\/a>/) ||
    text.match(/<a[^>]*class="[^"]*\bname\b[^"]*\btext-primary\b[^"]*"[^>]*>([\s\S]*?)<\/a>/) ||
    text.match(/<a[^>]*href="\/company\/view\/id\/\d+"[^>]*>[\s\S]*?<h5>([\s\S]*?)<\/h5>/);
  return match ? cleanText(match[1]) : '';
}

export function companyFromHzauTitle(title = '') {
  const text = cleanText(title);
  const cohort = text.match(/^(.*?)\s*20\d{2}\s*届/u);
  let candidate = cohort ? cohort[1] : text;
  candidate = candidate.replace(/[\s·\-—|｜]+$/u, '');
  let previous;
  do {
    previous = candidate;
    candidate = candidate.replace(/[\s·\-—|｜]*(?:校园招聘|秋季招聘|春季招聘|社会招聘|空中宣讲会|线上宣讲会|线下宣讲会|宣讲会|招聘会|双选会|空中|线上|线下|秋招|春招|专场)$/u, '').trim();
  } while (candidate && candidate !== previous);
  return candidate.length >= 2 ? candidate : text;
}

export async function fetch91wllm({ schoolId = 'hzau', now = new Date(), windowDays = PAST_WINDOW_DAYS, http } = {}) {
  const site = WLLM_SCHOOLS[schoolId];
  if (!site) throw new Error(`未知的 91wllm 学校：${schoolId}`);
  const listHeaders = { referer: `${site.base}/`, accept: 'text/html,application/xhtml+xml' };
  let html;
  try {
    html = await http.text(`${site.base}/teachin`, { headers: listHeaders });
  } catch (error) {
    // The 91wllm edge sometimes answers the list request itself with a brief
    // 404/5xx; one extra attempt avoids marking the whole school as failed.
    await sleep(350);
    html = await http.text(`${site.base}/teachin`, { headers: listHeaders, retries: 0 });
  }
  const rawItems = parseHzauList(html, site.base);
  const cutoff = windowDays === null ? -Infinity : now.getTime() - windowDays * DAY_MS;
  const relevant = rawItems.filter((item) => resolveEventTiming(item)?.endMs >= cutoff);

  const enriched = await mapLimit(relevant, 4, async (item) => {
    try {
      const detailHtml = await http.text(item.url, {
        headers: { referer: `${site.base}/teachin`, accept: 'text/html,application/xhtml+xml' },
      });
      const company = parseHzauCompany(detailHtml) || companyFromHzauTitle(item.title);
      return company ? { ...item, company } : item;
    } catch {
      return { ...item, company: companyFromHzauTitle(item.title) };
    }
  });

  const events = [];
  for (const item of enriched) {
    const event = normalizeEvent({ ...item, fetchedAt: now.toISOString() }, SCHOOLS[schoolId], { now, windowDays });
    if (event) events.push(event);
  }
  return { events, availableTotal: null };
}

/** Backward-compatible alias for the original HZAU-only adapter. */
export const fetchHzau = (options) => fetch91wllm({ ...options, schoolId: 'hzau' });

/* ------------------------------------------------------------------ */
/* 武汉大学 — public JSON endpoint                                     */
/* ------------------------------------------------------------------ */

export function parseWhuList(payload, { now = new Date(), windowDays = PAST_WINDOW_DAYS } = {}) {
  if (payload?.state !== 1 || !Array.isArray(payload?.object?.list)) {
    throw new Error(`宣讲会列表返回异常：${payload?.msg || '未知错误'}`);
  }
  const events = [];
  for (const item of payload.object.list) {
    const rawPlace = cleanText(item.fieldExport) || cleanText(item.field?.name) || cleanText(item.place) || '';
    const isUrlPlace = /^https?:\/\//i.test(rawPlace);
    const modeText = `${item.fairTypeName || ''} ${item.place || ''}`;
    const online = item.fairType === '6' || /空宣|空中|线上|云宣讲|视频宣讲/.test(modeText);
    let relativeUrl = item.url || '';
    if (relativeUrl && !/^https?:\/\//i.test(relativeUrl)) relativeUrl = `${WHU_BASE}${relativeUrl.startsWith('/') ? '' : '/'}${relativeUrl}`;
    const event = normalizeEvent({
      id: item.id,
      company: item.corporationinfo?.name || item.title,
      title: item.title,
      startAt: dateTimeToIso(item.startTime) || dateTimeToIso(item.startTimeExport),
      endAt: item.endTime ? dateTimeToIso(item.endTime) : null,
      place: isUrlPlace ? '' : rawPlace,
      placeUrl: isUrlPlace ? rawPlace : '',
      mode: online ? 'online' : 'offline',
      type: online ? '空中宣讲会' : '线下宣讲会',
      url: relativeUrl,
      fetchedAt: now.toISOString(),
    }, SCHOOLS.whu, { now, windowDays });
    if (event) events.push(event);
  }
  return { events, total: Number(payload.object.count) || events.length };
}

export async function fetchWhu({ now = new Date(), windowDays = PAST_WINDOW_DAYS, http }) {
  const baseHeaders = {
    accept: 'application/json, text/plain, */*',
    origin: WHU_BASE,
    referer: `${WHU_BASE}/frontpage/whu/html/recruitmentFairList.html`,
  };
  const tokenJson = await http.json(`${WHU_BASE}/f/ajaxHome/getToken`, { headers: baseHeaders });
  const token = tokenJson?.data;
  if (!token) throw new Error(`页面令牌获取失败：${tokenJson?.msg || '未知错误'}`);

  const form = new URLSearchParams({ pageNo: '1', pageSize: '50', fairType: '', title: '' });
  const payload = await http.json(`${WHU_BASE}/f/recruitmentFair/ajax_frontRecruitfair`, {
    method: 'POST',
    headers: {
      ...baseHeaders,
      token,
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'x-requested-with': 'XMLHttpRequest',
    },
    body: form.toString(),
  });
  const { events, total } = parseWhuList(payload, { now, windowDays });
  return { events, availableTotal: total };
}

/* ------------------------------------------------------------------ */
/* 中南财经政法大学 — publicly exposed Vue SPA JSON API                 */
/* ------------------------------------------------------------------ */

const ZUEL_ENDPOINTS = [
  { path: '/api/publicly/preach/list', detail: '/home/career/preachmore', type: '宣讲会', mode: 'offline' },
  { path: '/api/publicly/outer/preach/list', detail: '/home/career/outpreachmore', type: '校外宣讲会', mode: 'offline' },
  { path: '/api/publicly/preach/cloud/list', detail: '/home/career/cloudmore', type: '空中宣讲会', mode: 'online' },
];

export function parseZuelList(payload, endpoint, { now = new Date(), windowDays = PAST_WINDOW_DAYS } = {}) {
  if (payload?.code !== 0 || !Array.isArray(payload?.data)) {
    throw new Error(`宣讲会列表返回异常：${payload?.msg || '未知错误'}`);
  }
  const events = [];
  for (const item of payload.data) {
    const rawAddress = cleanText(item.holdAddress);
    const isUrlPlace = /^https?:\/\//i.test(rawAddress);
    const online = endpoint.mode === 'online' || isUrlPlace || /线上|空中|腾讯会议|直播/.test(`${item.title} ${rawAddress}`);
    const detailUrl = `${ZUEL_BASE}${endpoint.detail}?id=${item.id}`;
    const event = normalizeEvent({
      id: `zuel-${endpoint.mode}-${item.id}`,
      company: cleanText(item.companyName) || cleanText(item.title),
      title: cleanText(item.title),
      startAt: dateTimeToIso(item.holdTime),
      place: isUrlPlace ? '' : rawAddress,
      placeUrl: isUrlPlace ? rawAddress : '',
      mode: online ? 'online' : 'offline',
      type: endpoint.type,
      url: detailUrl,
      fetchedAt: now.toISOString(),
    }, SCHOOLS.zuel, { now, windowDays });
    if (event) events.push(event);
  }
  return { events, total: Number(payload.count) || events.length };
}

export async function fetchZuel({ now = new Date(), windowDays = PAST_WINDOW_DAYS, http } = {}) {
  const headers = {
    accept: 'application/json, text/plain, */*',
    origin: ZUEL_BASE,
    referer: `${ZUEL_BASE}/home/career?type=1`,
  };
  const results = await Promise.all(ZUEL_ENDPOINTS.map(async (endpoint) => {
    const payload = await http.json(`${ZUEL_BASE}${endpoint.path}?page=1&limit=100`, { headers });
    return parseZuelList(payload, endpoint, { now, windowDays });
  }));
  const seen = new Map();
  let availableTotal = 0;
  for (const result of results) {
    availableTotal += result.total;
    for (const event of result.events) seen.set(event.key, event);
  }
  return { events: [...seen.values()], availableTotal };
}

/* ------------------------------------------------------------------ */
/* Registry used by the on-device aggregator                           */
/* ------------------------------------------------------------------ */

const WLLM_SOURCE_DEFS = Object.entries(WLLM_SCHOOLS).map(([id, site]) => ({
  id,
  name: site.name,
  shortName: site.shortName,
  listingUrl: SOURCE_URLS[id],
  note: '解压官网宣讲会列表，并逐条补全公司全称',
  fetch: (options) => fetch91wllm({ ...options, schoolId: id }),
}));

export const SOURCE_DEFS = [
  {
    id: 'whut', name: '武汉理工大学', shortName: '武汉理工', listingUrl: SOURCE_URLS.whut,
    note: '线下 + 空中宣讲会各取最新 50 条', fetch: fetchWhut,
  },
  {
    id: 'hust', name: '华中科技大学', shortName: '华中科大', listingUrl: SOURCE_URLS.hust,
    note: '自动定位并读取最新 3 页招聘会信息', fetch: fetchHust,
  },
  ...WLLM_SOURCE_DEFS,
  {
    id: 'whu', name: '武汉大学', shortName: '武大', listingUrl: SOURCE_URLS.whu,
    note: '取最新 50 条宣讲会信息', fetch: fetchWhu,
  },
  {
    id: 'zuel', name: '中南财经政法大学', shortName: '中南财大', listingUrl: SOURCE_URLS.zuel,
    note: '校内 / 校外 / 空中宣讲会各取最新 100 条', fetch: fetchZuel,
  },
];

export { sleep };
