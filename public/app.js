/* 江城宣讲汇 — front-end controller (vanilla ES modules, no build step) */

import { eventStatus as statusOf, resolveEventTiming } from './native/event-time.js';

const EVENTS_ENDPOINT = '/api/events';
const REFRESH_ENDPOINT = '/api/refresh';
const CACHE_KEY = 'wuhan-campus-talks.cache.v2';
const THEME_KEY = 'wuhan-campus-talks.theme';
const UPDATE_MANIFEST_URL = 'https://raw.githubusercontent.com/tcymx/WHxuanjh_app/main/update.json';
const INSTALL_DISMISS_KEY = 'wuhan-campus-talks.install-dismissed-until';
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const INSTALL_DISMISS_MS = 7 * 24 * 60 * 60 * 1000;
const INSTALL_BANNER_DELAY_MS = 1600;
const PAGE_SIZE = 12;
const POLL_INTERVAL_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 30_000;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const STATUS_LABEL = { upcoming: '即将开始', ongoing: '进行中', ended: '已结束' };
const STATUS_FILTER_LABEL = { upcoming: '可参加', ended: '已结束', all: '全部状态' };
const DEFAULT_FILTERS = Object.freeze({ q: '', school: 'all', status: 'upcoming', mode: 'all', day: 'any' });

const ICONS = {
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 21s7-5.1 7-11a7 7 0 1 0-14 0c0 5.9 7 11 7 11Z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="10" r="2.4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3.5" y="5" width="17" height="15" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 3v4m8-4v4M3.5 10h17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12h13m-5-6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  external: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M14 4h6v6M20 4l-9 9M10 6H5a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="8.5" y="8.5" width="11" height="11" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 15.5V3.5m0 0L8 7.5m4-4 4 4M5 12.5v6a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  install: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="6.5" y="2.8" width="11" height="18.4" rx="2.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7v6m-2.5-2.2L12 13.3l2.5-2.5M10 18.2h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="m15.8 15.8 4.4 4.4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  inbox: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 13.5 6.5 5h11L20 13.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-5.5Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M4 13.5h5l1 2.2h4l1-2.2h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
};

const SKELETON_CARDS_HTML = `
  <div class="skeleton-card" aria-hidden="true">
    <span class="sk sk-time"></span>
    <div class="skeleton-lines"><span class="sk sk-pill"></span><span class="sk sk-line sk-w70 sk-tall"></span><span class="sk sk-line sk-w45"></span><span class="sk sk-line sk-w60"></span></div>
  </div>
  <div class="skeleton-card" aria-hidden="true">
    <span class="sk sk-time"></span>
    <div class="skeleton-lines"><span class="sk sk-pill"></span><span class="sk sk-line sk-w60 sk-tall"></span><span class="sk sk-line sk-w40"></span><span class="sk sk-line sk-w50"></span></div>
  </div>`;

const SKELETON_NEXT_HTML = `
  <div class="skeleton-next" aria-hidden="true">
    <span class="sk sk-pill"></span>
    <span class="sk sk-line sk-w70"></span>
    <span class="sk sk-line sk-w90 sk-tall"></span>
    <span class="sk sk-line sk-w55"></span>
    <span class="sk sk-block"></span>
    <span class="sk sk-block"></span>
  </div>`;

const state = {
  data: null,
  loading: true,
  error: null,
  networkError: null,
  hasServerData: false,
  localCacheSavedAt: 0,
  lastFetchAt: 0,
  lastRenderAt: 0,
  fetchController: null,
  followUpTimer: null,
  followUps: 0,
  manualRefreshing: false,
  cooldownUntil: 0,
  cooldownTimer: null,
  toastTimer: null,
  filters: { ...DEFAULT_FILTERS },
  visibleCount: PAGE_SIZE,
  schoolFiltersBuilt: false,
  dialogKey: null,
  installPrompt: null,
  isStandalone: false,
  isInstalled: false,
  isNativeApp: false,
  installBannerTimer: null,
};

let nativeRuntime = null;

/* --------------------------------------------------------------------------
   Tiny DOM / formatting helpers
   -------------------------------------------------------------------------- */

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeExternalUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, window.location.origin);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function toMs(value) {
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : NaN;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function partsOf(ms) {
  const date = new Date(ms + SHANGHAI_OFFSET_MS);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    weekday: date.getUTCDay(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
  };
}

function dayKey(ms) {
  return new Date(ms + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
}

function formatClock(ms) {
  if (!Number.isFinite(ms)) return '--:--';
  const parts = partsOf(ms);
  return `${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

function formatFullDate(ms) {
  const parts = partsOf(ms);
  return `${parts.year}年${parts.month}月${parts.day}日（${WEEKDAYS[parts.weekday]}）`;
}

function formatStamp(value) {
  const ms = typeof value === 'number' ? value : toMs(value);
  if (!Number.isFinite(ms)) return '时间未知';
  const parts = partsOf(ms);
  return `${parts.month}月${parts.day}日 ${formatClock(ms)}`;
}

function formatFetched(value, nowMs) {
  const ms = toMs(value);
  if (!Number.isFinite(ms)) return '抓取时间未知';
  if (dayKey(ms) === dayKey(nowMs)) return `今天 ${formatClock(ms)} 抓取`;
  return `${formatStamp(ms)} 抓取`;
}

function relativeDay(ms, nowMs) {
  const targetKey = dayKey(ms);
  const todayKey = dayKey(nowMs);
  if (targetKey === todayKey) return '今天';
  const tomorrowKey = dayKey(nowMs + 24 * 60 * 60 * 1000);
  if (targetKey === tomorrowKey) return '明天';
  const parts = partsOf(ms);
  return `${parts.month}月${parts.day}日 ${WEEKDAYS[parts.weekday]}`;
}

function sortActive(events) {
  return [...events].sort((a, b) => {
    const delta = toMs(a.startAt) - toMs(b.startAt);
    return delta || String(a.company).localeCompare(String(b.company), 'zh-CN');
  });
}

function sortEnded(events) {
  return [...events].sort((a, b) => {
    const delta = toMs(b.startAt) - toMs(a.startAt);
    return delta || String(a.company).localeCompare(String(b.company), 'zh-CN');
  });
}

function computeStats(events, nowMs) {
  const stats = { total: events.length, active: 0, upcoming: 0, ongoing: 0, ended: 0, today: 0 };
  const todayKey = dayKey(nowMs);
  for (const event of events) {
    const status = statusOf(event, nowMs);
    if (status === 'upcoming') stats.upcoming += 1;
    else if (status === 'ongoing') stats.ongoing += 1;
    else stats.ended += 1;
    if (dayKey(toMs(event.startAt)) === todayKey) stats.today += 1;
  }
  stats.active = stats.upcoming + stats.ongoing;
  return stats;
}

function groupByDay(events, nowMs) {
  const groups = new Map();
  for (const event of events) {
    const startMs = toMs(event.startAt);
    const key = dayKey(startMs);
    if (!groups.has(key)) groups.set(key, { key, startMs, events: [] });
    groups.get(key).events.push(event);
  }
  return [...groups.values()];
}

function endClockText({ startMs, endMs }) {
  const endDay = dayKey(endMs);
  if (dayKey(startMs) === endDay) return formatClock(endMs);
  if (dayKey(startMs + 24 * 60 * 60 * 1000) === endDay) return `次日 ${formatClock(endMs)}`;
  return `${formatFullDate(endMs)} ${formatClock(endMs)}`;
}

function fullTimeText(event) {
  const timing = resolveEventTiming(event);
  if (!timing) return '时间暂不详';
  const { startMs, endAtEstimated } = timing;
  return `${formatFullDate(startMs)} ${formatClock(startMs)}–${endClockText(timing)}${endAtEstimated ? '（结束时间为估算，来源未公布）' : ''}`;
}

function schoolClass(id) {
  return /^[a-z]+$/.test(String(id || '')) && ['whut', 'hust', 'hzau', 'ccnu', 'cug', 'wust', 'hubu', 'scuec', 'whu', 'zuel'].includes(id)
    ? `school-${id}`
    : '';
}

function detectNativeApp() {
  try {
    const capacitor = window.Capacitor;
    if (!capacitor) return false;
    if (typeof capacitor.isNativePlatform === 'function') return Boolean(capacitor.isNativePlatform());
    if (typeof capacitor.getPlatform === 'function') return capacitor.getPlatform() !== 'web';
  } catch {
    return false;
  }
  return false;
}

/** Network entry point: native APK reads schools directly; web/PWA uses the local API. */
async function apiFetch(path, options = {}) {
  if (state.isNativeApp && nativeRuntime) return nativeRuntime.request(path, options);
  return fetch(path, options);
}

function describeClientError(error, fallback = '暂时无法连接服务') {
  if (error?.name === 'AbortError') return '请求超时，请检查网络后重试';
  const message = String(error?.message || '').trim();
  if (!message || /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(message)) return fallback;
  return message;
}

/* --------------------------------------------------------------------------
   View model: status is always recomputed at read time
   -------------------------------------------------------------------------- */

function getTokens(query) {
  return String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function eventHaystack(event) {
  return `${event.company} ${event.title} ${event.schoolName} ${event.schoolShort} ${event.schoolId} ${event.place} ${event.type}`.toLowerCase();
}

function computeView(nowMs) {
  const events = state.data?.events || [];
  const filters = state.filters;
  const tokens = getTokens(filters.q);
  const todayK = dayKey(nowMs);
  const emptyCounts = { all: 0, upcoming: 0, ended: 0 };
  const schoolCounts = {};
  const statusCounts = { ...emptyCounts };
  const filtered = [];

  if (!state.data) return { nowMs, filtered, schoolCounts, statusCounts };

  const haystacks = new Map(events.map((event) => [event, eventHaystack(event)]));
  const matchesText = (event) => {
    if (!tokens.length) return true;
    const haystack = haystacks.get(event) || eventHaystack(event);
    return tokens.every((token) => haystack.includes(token));
  };
  const matches = (event, { skipSchool = false, skipStatus = false } = {}) => {
    if (!skipSchool && filters.school !== 'all' && event.schoolId !== filters.school) return false;
    if (!skipStatus) {
      const status = statusOf(event, nowMs);
      if (filters.status === 'upcoming' && status === 'ended') return false;
      if (filters.status === 'ended' && status !== 'ended') return false;
    }
    if (filters.mode !== 'all' && event.mode !== filters.mode) return false;
    if (filters.day === 'today' && dayKey(toMs(event.startAt)) !== todayK) return false;
    return matchesText(event);
  };

  for (const event of events) {
    if (matches(event)) filtered.push(event);
    if (matches(event, { skipSchool: true })) schoolCounts[event.schoolId] = (schoolCounts[event.schoolId] || 0) + 1;
    if (matches(event, { skipStatus: true })) {
      statusCounts.all += 1;
      if (statusOf(event, nowMs) === 'ended') statusCounts.ended += 1;
      else statusCounts.upcoming += 1;
    }
  }
  schoolCounts.all = (state.data.sources || []).reduce((sum, source) => sum + (schoolCounts[source.id] || 0), 0);
  return { nowMs, filtered, schoolCounts, statusCounts };
}

function hasActiveFilters() {
  const f = state.filters;
  return Boolean(f.q.trim()) || f.school !== 'all' || f.status !== 'upcoming' || f.mode !== 'all' || f.day !== 'any';
}

/* --------------------------------------------------------------------------
   Rendering
   -------------------------------------------------------------------------- */

function renderAll({ rebuildFilters = false } = {}) {
  const nowMs = Date.now();
  state.lastRenderAt = nowMs;
  const view = computeView(nowMs);
  renderHeaderStatus();
  renderNextCard(nowMs);
  renderStats(nowMs);
  if (rebuildFilters || !state.schoolFiltersBuilt) renderSchoolFilters();
  updateFilterControls(view);
  renderNotices();
  renderResultSummary(view);
  renderEvents(view);
  renderWeek(nowMs);
  renderSources(nowMs);
  renderUpdatedLabel();
  renderRefreshButton();
  $('footer-year').textContent = String(new Date().getFullYear());
}

function renderTimeChanges() {
  const nowMs = Date.now();
  if (!state.data || !state.lastRenderAt) return;
  if (dayKey(nowMs) !== dayKey(state.lastRenderAt)
    || state.data.events.some((event) => statusOf(event, nowMs) !== statusOf(event, state.lastRenderAt))) {
    renderAll();
  }
}

function isBackgroundRefreshing() {
  return Boolean(state.hasServerData && !state.networkError && state.data?.meta?.refreshing);
}

function isRefreshing() {
  return Boolean(state.manualRefreshing || isBackgroundRefreshing());
}

function renderHeaderStatus() {
  const dot = $('live-dot');
  const text = $('header-status-text');
  dot.className = 'live-dot';
  if (state.loading && !state.data) {
    dot.classList.add('is-busy');
    text.textContent = '正在获取最新信息…';
    return;
  }
  if (isRefreshing()) {
    dot.classList.add('is-busy');
    text.textContent = '正在更新…';
    return;
  }
  if (!state.hasServerData && state.data) {
    if (state.networkError) {
      dot.classList.add('is-warn');
      text.textContent = '离线 · 显示本地缓存';
    } else {
      dot.classList.add('is-busy');
      text.textContent = '本地缓存 · 正在更新…';
    }
    return;
  }
  if (state.networkError) {
    dot.classList.add('is-warn');
    text.textContent = state.data ? '连接中断 · 使用缓存' : '暂时无法连接';
    return;
  }
  if (state.data?.meta?.degraded) {
    dot.classList.add('is-warn');
    text.textContent = '部分来源暂不可用';
    return;
  }
  if (state.data) {
    dot.classList.add('is-live');
    text.textContent = `${state.isNativeApp ? '手机直连' : '实时数据'} · ${formatClock(toMs(state.data.meta.updatedAt))}`;
    return;
  }
  dot.classList.add('is-busy');
  text.textContent = '正在连接各校官网…';
}

function renderUpdatedLabel() {
  const el = $('updated-label');
  if (!state.data) {
    el.textContent = state.loading ? '正在获取最新信息…' : '暂未获取到数据';
    return;
  }
  const updated = formatStamp(state.data.meta?.updatedAt);
  const cacheOwner = state.isNativeApp ? '手机端缓存' : '服务端缓存';
  el.textContent = `数据更新于 ${updated} · ${cacheOwner} ${Math.round((state.data.meta?.ttlSeconds || 600) / 60)} 分钟`;
}

function renderRefreshButton() {
  const button = $('refresh-btn');
  const label = $('refresh-btn-text');
  const remaining = Math.max(0, Math.ceil((state.cooldownUntil - Date.now()) / 1000));
  const loadingFirst = state.loading && !state.data;
  button.classList.toggle('is-spinning', state.manualRefreshing);
  button.disabled = state.manualRefreshing || remaining > 0 || loadingFirst;
  button.setAttribute('aria-busy', state.manualRefreshing ? 'true' : 'false');
  if (state.manualRefreshing) label.textContent = '刷新中…';
  else if (remaining > 0) label.textContent = `${remaining}s 后可刷新`;
  else if (loadingFirst) label.textContent = '加载中…';
  else label.textContent = '立即刷新';
}

function nextEmptyMarkup({ title, text, actions = [] }) {
  return `
    <div class="next-empty">
      <div class="next-empty-icon">${ICONS.calendar}</div>
      <h2>${escapeHtml(title)}</h2>
      <p>${escapeHtml(text)}</p>
      <div class="next-empty-actions">${actions.join('')}</div>
    </div>`;
}

function renderNextCard(nowMs) {
  const card = $('next-card');
  if (!state.data) {
    if (state.loading) {
      card.innerHTML = SKELETON_NEXT_HTML;
      return;
    }
    card.innerHTML = nextEmptyMarkup({
      title: '暂时没有拿到最新信息',
      text: state.error || '服务暂时不可用，请稍后重试。',
      actions: ['<button type="button" class="btn-primary" data-empty-action="retry">重新加载</button>'],
    });
    return;
  }

  const active = sortActive(state.data.events.filter((event) => statusOf(event, nowMs) !== 'ended'));
  const nextEvent = active[0];
  if (!nextEvent) {
    card.innerHTML = nextEmptyMarkup({
      title: '近期暂无新场次',
      text: '各高校官网目前没有发布接下来可参加的宣讲会。可以查看近期已结束的场次，或稍后刷新再试。',
      actions: [
        '<button type="button" class="btn-primary" data-empty-action="show-ended">查看近期已结束</button>',
        '<button type="button" class="btn-secondary" data-empty-action="refresh">立即刷新</button>',
      ],
    });
    return;
  }

  const status = statusOf(nextEvent, nowMs);
  const startMs = toMs(nextEvent.startAt);
  const when = status === 'ongoing'
    ? `正在进行 · ${formatClock(startMs)} 开始`
    : `${relativeDay(startMs, nowMs)} ${formatClock(startMs)}`;
  const startParts = partsOf(startMs);
  const timing = resolveEventTiming(nextEvent);
  const time = `${startParts.month}月${startParts.day}日（${WEEKDAYS[startParts.weekday]}） ${formatClock(startMs)}${timing ? `–${endClockText(timing)}${timing.endAtEstimated ? '（估算）' : ''}` : ''}`;
  const theme = nextEvent.title && nextEvent.title !== nextEvent.company
    ? `<p class="next-title">${escapeHtml(nextEvent.title)}</p>`
    : '';

  card.innerHTML = `
    <div class="next-top">
      <span class="next-tag ${status === 'ongoing' ? 'is-live' : ''}">${status === 'ongoing' ? 'LIVE NOW' : 'NEXT UP'}</span>
      <span class="next-when">${escapeHtml(when)}</span>
    </div>
    <div class="next-school-line ${schoolClass(nextEvent.schoolId)}">
      <span class="school-pill ${schoolClass(nextEvent.schoolId)}"><span class="school-dot"></span>${escapeHtml(nextEvent.schoolShort || nextEvent.schoolName)}</span>
      <span class="next-status">${status === 'ongoing' ? '正在进行' : '即将开始'}</span>
    </div>
    <h2 class="next-company">${escapeHtml(nextEvent.company)}</h2>
    ${theme}
    <div class="next-meta">
      <div class="next-meta-row">
        <span class="next-meta-icon">${ICONS.clock}</span>
        <span class="next-meta-copy"><span>举办时间</span><strong>${escapeHtml(time)}</strong></span>
      </div>
      <div class="next-meta-row">
        <span class="next-meta-icon">${ICONS.pin}</span>
        <span class="next-meta-copy"><span>举办地点</span><strong title="${escapeHtml(nextEvent.place)}">${escapeHtml(nextEvent.place)}</strong></span>
      </div>
    </div>
    <button type="button" class="next-open" data-action="open" data-key="${escapeHtml(nextEvent.key)}">
      <span>查看详情</span>${ICONS.arrow}
    </button>`;
}

function renderStats(nowMs) {
  const events = state.data?.events || [];
  const set = (id, value) => { $(id).textContent = value === null || value === undefined ? '—' : String(value); };
  if (!state.data) {
    set('stat-active', null); set('stat-today', null); set('stat-total', null); set('stat-schools', null);
    $('stat-window-note').textContent = '已结束 + 即将开始';
    return;
  }
  const stats = computeStats(events, nowMs);
  set('stat-active', stats.active);
  set('stat-today', stats.today);
  set('stat-total', stats.total);
  set('stat-schools', state.data.sources.length);
  $('stat-window-note').textContent = `可参加 ${stats.active} · 已结束 ${stats.ended}`;
}

function renderSchoolFilters() {
  const container = $('school-filters');
  if (!state.data) {
    container.innerHTML = `<span class="chip-loading">${state.loading ? '加载学校…' : '学校列表暂不可用'}</span>`;
    state.schoolFiltersBuilt = false;
    return;
  }
  const parts = [`
    <button type="button" class="chip school-chip chip-all" data-school="all" aria-pressed="false">
      全部学校 <span class="chip-count" data-school-count="all">0</span>
    </button>`];
  for (const source of state.data.sources) {
    const cls = schoolClass(source.id);
    parts.push(`
      <button type="button" class="chip school-chip ${cls}" data-school="${escapeHtml(source.id)}" aria-pressed="false" title="只看${escapeHtml(source.name)}">
        <span class="school-dot"></span>${escapeHtml(source.shortName || source.name)} <span class="chip-count" data-school-count="${escapeHtml(source.id)}">0</span>
      </button>`);
  }
  container.innerHTML = parts.join('');
  state.schoolFiltersBuilt = true;
}

function updateFilterControls(view) {
  for (const button of document.querySelectorAll('#school-filters [data-school]')) {
    const school = button.dataset.school;
    button.setAttribute('aria-pressed', String(state.filters.school === school));
    const count = button.querySelector('[data-school-count]');
    if (count) count.textContent = String(view?.schoolCounts?.[school] || 0);
  }
  for (const button of document.querySelectorAll('#status-filters [data-status]')) {
    const status = button.dataset.status;
    button.setAttribute('aria-pressed', String(state.filters.status === status));
    const count = button.querySelector('[data-count]');
    if (count) count.textContent = String(view?.statusCounts?.[status] || 0);
  }
  for (const button of document.querySelectorAll('#mode-filters [data-mode]')) {
    button.setAttribute('aria-pressed', String(state.filters.mode === button.dataset.mode));
  }
  for (const button of document.querySelectorAll('.hero-quick [data-quick]')) {
    const quick = button.dataset.quick;
    if (quick === 'today') button.setAttribute('aria-pressed', String(state.filters.day === 'today'));
    if (quick === 'online') button.setAttribute('aria-pressed', String(state.filters.mode === 'online'));
    if (quick === 'offline') button.setAttribute('aria-pressed', String(state.filters.mode === 'offline'));
  }
}

function renderNotices() {
  const area = $('notice-area');
  const notices = [];
  if (state.data) {
    if (state.networkError) {
      notices.push(`<div class="notice notice-error"><span class="notice-mark">!</span><span><strong>更新暂时失败：</strong>${escapeHtml(state.networkError)}。当前展示你上次获取的缓存内容，稍后会自动重试。</span></div>`);
    } else if (!state.hasServerData) {
      notices.push('<div class="notice notice-info"><span class="notice-mark">↻</span><span>已先展示本地缓存，正在连接服务器获取最新信息…</span></div>');
    }
    const meta = state.data.meta || {};
    if (isBackgroundRefreshing()) {
      notices.push('<div class="notice notice-info"><span class="notice-mark">↻</span><span>正在后台检查各校官网的更新。当前先展示已缓存内容，完成后会自动替换。</span></div>');
    }
    if (meta.degraded) {
      const failed = (state.data.sources || []).filter((source) => source.status === 'error');
      const names = failed.map((source) => source.name).join('、') || '部分学校';
      notices.push(`<div class="notice"><span class="notice-mark">!</span><span><strong>${escapeHtml(names)}</strong> 的官网暂时无法访问，已保留其上次成功获取的数据。稍后会自动重试。</span></div>`);
    }
  }
  area.innerHTML = notices.join('');
}

function renderResultSummary(view) {
  const el = $('result-summary');
  if (!state.data) {
    el.innerHTML = '';
    return;
  }
  const filters = state.filters;
  const scope = STATUS_FILTER_LABEL[filters.status] || '全部状态';
  const tags = [];
  if (filters.q.trim()) tags.push(`关键词「${filters.q.trim()}」`);
  if (filters.school !== 'all') {
    const source = state.data.sources.find((item) => item.id === filters.school);
    tags.push(source ? (source.shortName || source.name) : filters.school);
  }
  if (filters.mode !== 'all') tags.push(filters.mode === 'online' ? '线上' : '线下');
  if (filters.day === 'today') tags.push('仅今天');
  const tagHtml = tags.length ? `<span class="summary-tags">${tags.map((tag) => `<span class="summary-tag">${escapeHtml(tag)}</span>`).join('')}</span>` : '';
  const reset = hasActiveFilters()
    ? '<button type="button" class="text-btn" data-empty-action="reset">清除筛选</button>'
    : '';
  el.innerHTML = `<div class="summary-text">共 <strong>${view.filtered.length}</strong> 场${scope}${tagHtml}</div>${reset}`;
}

function dateHeadingMarkup(group, nowMs) {
  const parts = partsOf(group.startMs);
  const isToday = group.key === dayKey(nowMs);
  return `
    <div class="date-heading ${isToday ? 'is-today' : ''}">
      <span class="date-day">${parts.day}</span>
      <span class="date-info"><span class="date-month">${parts.month}月</span><span class="date-weekday">${WEEKDAYS[parts.weekday]}</span></span>
      ${isToday ? '<span class="date-today">今天</span>' : ''}
      <span class="date-rule" aria-hidden="true"></span>
      <span class="date-count">${group.events.length} 场</span>
    </div>`;
}

function eventCardMarkup(event, nowMs) {
  const status = statusOf(event, nowMs);
  const startMs = toMs(event.startAt);
  const timing = resolveEventTiming(event);
  const start = formatClock(startMs);
  const end = timing ? endClockText(timing) : '';
  const estimated = timing?.endAtEstimated;
  const theme = event.title && event.title !== event.company
    ? `<p class="event-title"><span>主题</span>${escapeHtml(event.title)}</p>`
    : '';
  const sourceUrl = safeExternalUrl(event.url);
  const placeUrl = safeExternalUrl(event.placeUrl);
  const placeContent = placeUrl
    ? `<a class="place-link" href="${escapeHtml(placeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(event.place)} ${ICONS.external}</a>`
    : escapeHtml(event.place);
  const cls = schoolClass(event.schoolId);

  return `
    <article class="event-card ${cls} ${status === 'ended' ? 'is-ended' : ''}" data-key="${escapeHtml(event.key)}">
      <div class="event-time" aria-label="举办时间 ${escapeHtml(fullTimeText(event))}">
        <span class="time-start">${start}</span>
        ${end ? `<span class="time-end">${end}</span>` : ''}
        ${estimated ? '<span class="time-note" title="来源未公布结束时间，按开始后两小时估算">估算</span>' : ''}
      </div>
      <div class="event-main">
        <div class="event-tags">
          <span class="school-pill ${cls}" title="${escapeHtml(event.schoolName)}"><span class="school-dot"></span>${escapeHtml(event.schoolShort || event.schoolName)}</span>
          <span class="mode-pill mode-${escapeHtml(event.mode)}">${event.mode === 'online' ? '线上' : '线下'}</span>
          <span class="type-text">${escapeHtml(event.type)}</span>
          <span class="status-pill status-${status}">${STATUS_LABEL[status]}</span>
        </div>
        <h3 class="event-company">${escapeHtml(event.company)}</h3>
        ${theme}
        <div class="event-meta">
          <div class="meta-row">
            ${ICONS.pin}
            <span class="meta-label">地点</span>
            <span class="meta-value">${placeContent}</span>
          </div>
        </div>
      </div>
      <div class="event-actions">
        <button type="button" class="detail-btn" data-action="open" data-key="${escapeHtml(event.key)}">查看详情 ${ICONS.arrow}</button>
        ${sourceUrl ? `<a class="source-link" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">来源原文 ${ICONS.external}</a>` : ''}
      </div>
    </article>`;
}

function emptyStateMarkup({ title, text, actions = [], art = ICONS.search }) {
  return `
    <div class="empty-state">
      <div class="empty-art">${art}</div>
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(text)}</p>
      <div class="empty-actions">${actions.join('')}</div>
    </div>`;
}

function eventListEmptyMarkup(nowMs) {
  if (!state.data) {
    return emptyStateMarkup({
      title: '暂时无法获取宣讲会信息',
      text: state.error || '服务暂时不可用，请稍后重试。',
      art: ICONS.inbox,
      actions: ['<button type="button" class="btn-primary" data-empty-action="retry">重新加载</button>'],
    });
  }
  const filters = state.filters;
  const activeCount = state.data.events.filter((event) => statusOf(event, nowMs) !== 'ended').length;
  if (filters.q.trim()) {
    return emptyStateMarkup({
      title: '没有找到匹配的宣讲会',
      text: '没有公司、学校、地点或主题包含这些关键词。换一个更短的关键词，或清除筛选再试试。',
      actions: ['<button type="button" class="btn-primary" data-empty-action="reset">清除筛选</button>'],
    });
  }
  if (filters.status === 'ended') {
    return emptyStateMarkup({
      title: '当前条件下没有已结束的场次',
      text: '可以放宽学校或形式筛选，也可以直接看看接下来可参加的宣讲会。',
      art: ICONS.inbox,
      actions: [
        activeCount > 0 ? '<button type="button" class="btn-primary" data-empty-action="show-upcoming">查看可参加的场次</button>' : '',
        '<button type="button" class="btn-secondary" data-empty-action="reset">重置全部筛选</button>',
      ].filter(Boolean),
    });
  }
  if (filters.status === 'all' || filters.school !== 'all' || filters.mode !== 'all' || filters.day === 'today') {
    return emptyStateMarkup({
      title: '当前条件下没有宣讲会',
      text: '可能是这个筛选组合暂时没有安排。试试放宽学校、形式或时间范围。',
      art: ICONS.inbox,
      actions: ['<button type="button" class="btn-primary" data-empty-action="reset">清除筛选</button>'],
    });
  }
  return emptyStateMarkup({
    title: '近期暂无已发布的场次',
    text: '各高校官网目前都没有发布接下来可参加的宣讲会。可以看看近期已结束的场次，或稍后刷新再试。',
    art: ICONS.calendar,
    actions: [
      '<button type="button" class="btn-primary" data-empty-action="show-ended">查看近期已结束</button>',
      '<button type="button" class="btn-secondary" data-empty-action="refresh">立即刷新</button>',
    ],
  });
}

function renderEvents(view) {
  const list = $('event-list');
  const loadMore = $('load-more');
  if (!state.data) {
    list.setAttribute('aria-busy', state.loading ? 'true' : 'false');
    list.innerHTML = state.loading ? SKELETON_CARDS_HTML : eventListEmptyMarkup(Date.now());
    loadMore.hidden = true;
    return;
  }

  const { nowMs } = view;
  const filters = state.filters;
  const active = sortActive(view.filtered.filter((event) => statusOf(event, nowMs) !== 'ended'));
  const ended = sortEnded(view.filtered.filter((event) => statusOf(event, nowMs) === 'ended'));
  const showActive = filters.status !== 'ended';
  const showEnded = filters.status !== 'upcoming';
  const totalDisplayable = (showActive ? active.length : 0) + (showEnded ? ended.length : 0);

  if (!totalDisplayable) {
    list.innerHTML = eventListEmptyMarkup(nowMs);
    loadMore.hidden = true;
    list.setAttribute('aria-busy', 'false');
    return;
  }

  let html = '';
  let rendered = 0;
  const renderGroups = (events) => {
    for (const group of groupByDay(events, nowMs)) {
      const remaining = state.visibleCount - rendered;
      if (remaining <= 0) break;
      const visible = group.events.slice(0, remaining);
      if (!visible.length) continue;
      html += dateHeadingMarkup(group, nowMs);
      for (const event of visible) html += eventCardMarkup(event, nowMs);
      rendered += visible.length;
    }
  };

  if (showActive && active.length) renderGroups(active);
  if (showEnded && ended.length) {
    if (showActive && active.length) {
      html += '<div class="ended-divider" role="separator">近期已结束</div>';
    }
    renderGroups(ended);
  }

  list.innerHTML = html;
  list.setAttribute('aria-busy', 'false');
  const left = totalDisplayable - rendered;
  loadMore.hidden = left <= 0;
  if (left > 0) loadMore.textContent = `加载更多 · 还有 ${left} 场`;
}

function renderWeek(nowMs) {
  const list = $('week-list');
  const badge = $('week-badge');
  if (!state.data) {
    badge.textContent = '—';
    list.innerHTML = `<li class="side-placeholder">${state.loading ? '正在整理接下来的场次…' : '暂时无法获取场次信息'}</li>`;
    return;
  }
  const active = sortActive(state.data.events.filter((event) => statusOf(event, nowMs) !== 'ended'));
  const upcoming = active.slice(0, 5);
  badge.textContent = `${upcoming.length} 场`;
  if (!upcoming.length) {
    list.innerHTML = '<li class="side-placeholder">近期暂时没有可参加的场次。可以查看已结束的宣讲会，或稍后再来刷新。</li>';
    return;
  }
  list.innerHTML = upcoming.map((event) => {
    const startMs = toMs(event.startAt);
    const parts = partsOf(startMs);
    const status = statusOf(event, nowMs);
    const when = status === 'ongoing' ? `正在进行 · ${formatClock(startMs)}` : `${relativeDay(startMs, nowMs)} ${formatClock(startMs)}`;
    return `
      <li>
        <button type="button" class="week-item" data-action="open" data-key="${escapeHtml(event.key)}" aria-label="查看 ${escapeHtml(event.company)} 详情">
          <span class="week-date"><strong>${parts.day}</strong><span>${parts.month}月</span></span>
          <span class="week-info">
            <span class="week-company">${escapeHtml(event.company)}</span>
            <span class="week-meta">${escapeHtml(when)} · ${escapeHtml(event.schoolShort || event.schoolName)}</span>
            <span class="week-place" title="${escapeHtml(event.place)}">${escapeHtml(event.place)}</span>
          </span>
        </button>
      </li>`;
  }).join('');
}

function renderSources(nowMs) {
  const list = $('source-list');
  const countBadge = $('sources-count');
  if (!state.data) {
    countBadge.textContent = '—';
    list.innerHTML = `<li class="side-placeholder">${state.loading ? '正在连接各校官网…' : '来源状态暂时不可用'}</li>`;
    return;
  }
  const sources = state.data.sources || [];
  const ok = sources.filter((source) => source.status === 'ok').length;
  countBadge.textContent = `${ok}/${sources.length}`;
  countBadge.title = `${ok} 个来源正常，共 ${sources.length} 个来源`;
  list.innerHTML = sources.map((source) => {
    const href = safeExternalUrl(source.listingUrl);
    const stateClass = source.status === 'ok' ? '' : source.status === 'error' ? 'is-error' : 'is-pending';
    const stateLabel = source.status === 'ok' ? '已连接' : source.status === 'error' ? '访问异常' : '连接中';
    const fetched = source.fetchedAt ? formatFetched(source.fetchedAt, nowMs) : '';
    let meta;
    if (source.status === 'error') meta = source.count > 0 ? `展示上次缓存 · ${source.count} 场${fetched ? ` · ${fetched}` : ''}` : '暂无可用缓存';
    else if (source.status === 'pending') meta = '等待连接';
    else meta = `${source.count} 场${fetched ? ` · ${fetched}` : ''}`;
    const error = source.status === 'error' && source.error
      ? `<p class="source-error">${escapeHtml(source.error)}</p>`
      : '';
    return `
      <li class="source-item">
        <div class="source-top">
          ${href
            ? `<a class="source-link-main" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.name)} ${ICONS.external}</a>`
            : `<span class="source-link-main">${escapeHtml(source.name)}</span>`}
          <span class="source-state ${stateClass}">${stateLabel}</span>
        </div>
        <div class="source-meta"><span>${escapeHtml(meta)}</span></div>
        ${source.note ? `<span class="source-note">${escapeHtml(source.note)}</span>` : ''}
        ${error}
      </li>`;
  }).join('');
}

/* --------------------------------------------------------------------------
   Dialog
   -------------------------------------------------------------------------- */

function closeDialog() {
  for (const id of ['event-dialog', 'install-dialog']) {
    const dialog = $(id);
    if (dialog?.open) dialog.close();
  }
}

function openEventDialog(key) {
  const event = state.data?.events.find((item) => item.key === key);
  if (!event) return;
  const dialog = $('event-dialog');
  const nowMs = Date.now();
  const status = statusOf(event, nowMs);
  const theme = event.title && event.title !== event.company
    ? `<p class="dialog-theme"><span>宣讲主题 ·</span> ${escapeHtml(event.title)}</p>`
    : '';
  const sourceUrl = safeExternalUrl(event.url);
  const placeUrl = safeExternalUrl(event.placeUrl);
  const placeHtml = placeUrl
    ? `<a class="place-link" href="${escapeHtml(placeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(event.place)} ${ICONS.external}</a>`
    : escapeHtml(event.place);

  dialog.innerHTML = `
    <div class="dialog-card">
      <button type="button" class="dialog-close" data-action="close" aria-label="关闭详情">${ICONS.close}</button>
      <p class="dialog-kicker">EVENT DETAILS · 宣讲会详情</p>
      <h2 class="dialog-title" id="dialog-title">${escapeHtml(event.company)}</h2>
      ${theme}
      <div class="dialog-tags ${schoolClass(event.schoolId)}">
        <span class="school-pill ${schoolClass(event.schoolId)}"><span class="school-dot"></span>${escapeHtml(event.schoolName)}</span>
        <span class="mode-pill mode-${escapeHtml(event.mode)}">${event.mode === 'online' ? '线上' : '线下'}</span>
        <span class="type-text">${escapeHtml(event.type)}</span>
        <span class="status-pill status-${status}">${STATUS_LABEL[status]}</span>
      </div>
      <dl class="dialog-list">
        <div class="dialog-row"><dt>公司 / 单位</dt><dd>${escapeHtml(event.company)}</dd></div>
        <div class="dialog-row"><dt>举办时间</dt><dd>${escapeHtml(fullTimeText(event))}</dd></div>
        <div class="dialog-row"><dt>举办地点</dt><dd>${placeHtml}</dd></div>
        <div class="dialog-row"><dt>形式 / 类型</dt><dd>${event.mode === 'online' ? '线上' : '线下'} · ${escapeHtml(event.type)}</dd></div>
        <div class="dialog-row"><dt>信息来源</dt><dd>${escapeHtml(event.schoolName)}就业信息网<br><small>页面显示内容整理自学校官网，具体安排以原文为准</small></dd></div>
      </dl>
      <div class="dialog-actions">
        <button type="button" class="btn-primary" data-action="copy">${ICONS.copy}复制宣讲信息</button>
        <button type="button" class="btn-secondary" data-action="share" id="dialog-share-btn">${ICONS.share}分享给同学</button>
        ${sourceUrl ? `<a class="btn-secondary" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">查看来源原文 ${ICONS.external}</a>` : ''}
      </div>
    </div>`;
  const shareButton = $('dialog-share-btn');
  if (shareButton && typeof navigator.share !== 'function') shareButton.hidden = true;
  state.dialogKey = key;
  document.body.classList.add('modal-open');
  if (!dialog.open) dialog.showModal();
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy path (e.g. non-secure context).
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.className = 'clipboard-helper';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function buildEventShareText(event, { includeSource = true } = {}) {
  return [
    `【${event.schoolName}】${event.company}`,
    event.title && event.title !== event.company ? `宣讲主题：${event.title}` : '',
    `举办时间：${fullTimeText(event)}`,
    `举办地点：${event.place}`,
    `形式：${event.mode === 'online' ? '线上' : '线下'} · ${event.type}`,
    includeSource ? `来源：${event.url}` : '',
  ].filter(Boolean).join('\n');
}

async function copyDialogEvent() {
  const event = state.data?.events.find((item) => item.key === state.dialogKey);
  if (!event) return;
  const text = buildEventShareText(event);
  const ok = await copyText(text);
  showToast(ok ? '已复制宣讲信息，可以直接发给同学' : '复制失败，请手动选择文字复制');
}

async function shareDialogEvent() {
  const event = state.data?.events.find((item) => item.key === state.dialogKey);
  if (!event) return;
  if (typeof navigator.share !== 'function') {
    await copyDialogEvent();
    return;
  }
  try {
    await navigator.share({
      title: `${event.company} · ${event.schoolShort || event.schoolName}宣讲会`,
      text: buildEventShareText(event, { includeSource: false }),
      // Open the app filtered to this company (including recent ended talks),
      // not the third-party source page; the copied text still carries the source.
      url: `${window.location.origin}/?view=all&q=${encodeURIComponent(event.company)}`,
    });
  } catch (error) {
    if (error?.name === 'AbortError') return;
    showToast('系统分享暂时不可用，可以复制信息后发送给同学');
  }
}

/* --------------------------------------------------------------------------
   Toast
   -------------------------------------------------------------------------- */

function showToast(message) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.add('is-visible');
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    toast.classList.remove('is-visible');
    state.toastTimer = null;
  }, 2800);
}

/* --------------------------------------------------------------------------
   Installable mobile app (PWA)
   -------------------------------------------------------------------------- */

function isIOSDevice() {
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isAndroidDevice() {
  return /Android/i.test(navigator.userAgent || '');
}

function detectStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function syncStandaloneClass() {
  state.isStandalone = detectStandalone();
  document.body.classList.toggle('is-standalone', state.isStandalone);
  document.body.classList.toggle('is-installed', state.isInstalled);
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const register = () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .catch((error) => console.warn('[pwa] Service Worker 注册失败', error));
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

function installDismissedUntil() {
  try {
    return Number(localStorage.getItem(INSTALL_DISMISS_KEY) || 0);
  } catch {
    return 0;
  }
}

function hideInstallBanner() {
  const banner = $('install-banner');
  if (banner) banner.hidden = true;
  document.body.classList.remove('has-install-banner');
}

function updateInstallBanner() {
  const banner = $('install-banner');
  if (!banner) return;
  const phoneWidth = window.matchMedia('(max-width: 820px)').matches;
  const shouldShow = phoneWidth
    && !state.isStandalone
    && !state.isInstalled
    && installDismissedUntil() <= Date.now()
    && (Boolean(state.installPrompt) || isIOSDevice());
  if (!shouldShow) {
    hideInstallBanner();
    return;
  }
  banner.hidden = false;
  document.body.classList.add('has-install-banner');
}

function armInstallBanner(delay = INSTALL_BANNER_DELAY_MS) {
  if (state.installBannerTimer) return;
  state.installBannerTimer = setTimeout(() => {
    state.installBannerTimer = null;
    updateInstallBanner();
  }, delay);
}

function dismissInstallBanner() {
  try {
    localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now() + INSTALL_DISMISS_MS));
  } catch {
    // Ignore storage failures; the banner stays hidden for this page view.
  }
  hideInstallBanner();
}

function setupPwa() {
  state.isNativeApp = detectNativeApp();
  if (state.isNativeApp) {
    state.isInstalled = true;
    document.body.classList.add('is-native-app');
    syncStandaloneClass();
    return;
  }
  syncStandaloneClass();
  const modeMedia = window.matchMedia('(display-mode: standalone)');
  if (typeof modeMedia.addEventListener === 'function') {
    modeMedia.addEventListener('change', () => {
      syncStandaloneClass();
      updateInstallBanner();
    });
  }
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.installPrompt = event;
    armInstallBanner();
  });
  window.addEventListener('appinstalled', () => {
    state.installPrompt = null;
    state.isInstalled = true;
    syncStandaloneClass();
    hideInstallBanner();
    showToast('已安装到手机，可以从桌面打开');
  });
  window.addEventListener('resize', updateInstallBanner);
  $('install-banner-close')?.addEventListener('click', dismissInstallBanner);
  armInstallBanner();
  registerServiceWorker();
}

async function startInstall() {
  if (state.isStandalone || state.isInstalled) {
    showToast('已安装，可直接从手机桌面打开');
    return;
  }
  const promptEvent = state.installPrompt;
  if (promptEvent) {
    state.installPrompt = null;
    hideInstallBanner();
    try {
      promptEvent.prompt();
      const choice = await promptEvent.userChoice.catch(() => null);
      if (choice?.outcome === 'accepted') showToast('正在安装，完成后请从桌面打开“江城宣讲汇”');
      else showToast('已取消安装，可随时再点“安装到手机”');
    } catch {
      openInstallGuide();
    }
    return;
  }
  openInstallGuide();
}

function installStepMarkup(number, title, note = '') {
  return `
    <li class="install-step">
      <span class="install-step-num">${number}</span>
      <div class="install-step-copy">${title}${note ? `<small>${note}</small>` : ''}</div>
    </li>`;
}

function openInstallGuide() {
  const dialog = $('install-dialog');
  if (!dialog) return;

  let title;
  let intro;
  let platform = '';
  let steps = [];
  let note;

  if (state.isStandalone || state.isInstalled) {
    title = '已安装，随时查看宣讲会';
    intro = '你正在以 App 模式运行“江城宣讲汇”，无需重复安装。';
    platform = '当前以独立应用方式打开';
    note = '联网时会自动获取各校官网最新信息；离线时也能打开界面，并查看上次成功缓存的内容。';
  } else if (isIOSDevice()) {
    title = '安装到 iPhone / iPad';
    intro = 'iOS 通过 Safari 把网页添加到主屏幕。添加后，它会以独立的全屏窗口打开，和普通 App 一样出现在桌面。';
    platform = 'iPhone / iPad · Safari';
    steps = [
      installStepMarkup(1, '用 <strong>Safari</strong> 打开本页面', '如果你在微信、QQ 或抖音里，先点右上角菜单，选择“在浏览器中打开”。'),
      installStepMarkup(2, '点击底部工具栏的 <strong>分享</strong> 按钮', '图标通常是一个带向上箭头的方框；iPad 上在右上角。'),
      installStepMarkup(3, '向下滑动，选择 <strong>添加到主屏幕</strong>', '若没有看到，先点“编辑操作”添加“添加到主屏幕”。'),
      installStepMarkup(4, '点击右上角 <strong>添加</strong>', '桌面会出现“江城宣讲汇”图标，之后从桌面打开即可。'),
    ];
    note = '无需应用商店，占用空间很小。首次打开请保持联网获取最新宣讲会；离线时显示上次缓存并提示连接状态。';
  } else if (isAndroidDevice()) {
    title = '安装到安卓手机';
    intro = '如果浏览器支持应用安装，点击“安装到手机”会直接弹出安装确认；没有弹窗时，可以按下面的步骤手动添加。';
    platform = 'Android · Chrome / Edge / 系统浏览器';
    steps = [
      installStepMarkup(1, '用手机浏览器打开本页面', '推荐 Chrome、Edge 或手机自带浏览器。微信/QQ 内置浏览器请先切换到系统浏览器。'),
      installStepMarkup(2, '点击浏览器右上角菜单（⋮ 或 …）', ''),
      installStepMarkup(3, '选择 <strong>“安装应用”</strong> 或 <strong>“添加到主屏幕”</strong>', '不同品牌浏览器的叫法可能略有不同。'),
      installStepMarkup(4, '确认添加，返回桌面打开“江城宣讲汇”', '首次启动保持联网，之后打开会自动获取最新信息。'),
    ];
    note = '请确保页面通过 HTTPS 打开。安装后为独立窗口，无需应用商店；离线可打开界面并查看上次缓存。';
  } else {
    title = '安装到手机或电脑';
    intro = '“江城宣讲汇”是可安装的网页应用（PWA）：iPhone、安卓和电脑都能使用，无需应用商店。用手机浏览器打开本页面，按提示添加到主屏幕即可。';
    platform = 'PWA · 跨平台安装';
    steps = [
      installStepMarkup(1, '用手机浏览器打开本页面', '安卓推荐 Chrome / Edge / 系统浏览器；iPhone 推荐 Safari。'),
      installStepMarkup(2, '点击页面上的“安装到手机”，或浏览器菜单里的安装入口', 'Chrome / Edge 地址栏右侧通常会出现安装图标；桌面端菜单中为“安装江城宣讲汇”。'),
      installStepMarkup(3, '确认后，从桌面图标启动', '启动后是独立窗口，联网自动更新，离线可看上次缓存。'),
    ];
    note = '如果当前地址是本机 localhost，请先让手机能访问公网 HTTPS 地址，再在手机上安装。';
  }

  dialog.innerHTML = `
    <div class="dialog-card install-card">
      <button type="button" class="dialog-close" data-action="close" aria-label="关闭安装说明">${ICONS.close}</button>
      <p class="install-kicker">INSTALL APP · 安装应用</p>
      <h2 class="install-title" id="install-dialog-title">${title}</h2>
      <p class="install-intro">${intro}</p>
      ${platform ? `<span class="install-platform"><span class="school-dot"></span>${platform}</span>` : ''}
      ${steps.length ? `<ol class="install-steps">${steps.join('')}</ol>` : ''}
      <p class="install-note">${note}</p>
      <div class="install-actions">
        <button type="button" class="btn-primary" data-action="close">知道了</button>
      </div>
    </div>`;
  document.body.classList.add('modal-open');
  if (!dialog.open) dialog.showModal();
}

/* --------------------------------------------------------------------------
   Data loading & caching
   -------------------------------------------------------------------------- */

function readLocalCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (!raw || !Number.isFinite(raw.savedAt) || !raw.data) return null;
    if (!Array.isArray(raw.data.events) || !Array.isArray(raw.data.sources) || !raw.data.meta) return null;
    if (Date.now() - raw.savedAt > CACHE_MAX_AGE_MS) return null;
    return raw;
  } catch {
    return null;
  }
}

function writeLocalCache(snapshot) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: Date.now(), data: snapshot }));
  } catch {
    // Private browsing or a full quota: the server cache still works.
  }
}

function applySnapshot(payload, { fromServer }) {
  if (!payload || !Array.isArray(payload.events) || !Array.isArray(payload.sources) || !payload.meta) {
    throw new Error('服务返回的数据格式不正确');
  }
  state.data = payload;
  state.loading = false;
  state.error = null;
  if (fromServer) {
    state.hasServerData = true;
    state.networkError = null;
    state.localCacheSavedAt = 0;
    writeLocalCache(payload);
  }
  state.lastFetchAt = Date.now();
  renderAll({ rebuildFilters: true });
  if (payload.meta.refreshing) {
    scheduleFollowUp(3500);
  } else {
    if (state.followUpTimer) clearTimeout(state.followUpTimer);
    state.followUpTimer = null;
    state.followUps = 0;
  }
}

async function loadEvents() {
  if (state.fetchController) state.fetchController.abort();
  const controller = new AbortController();
  state.fetchController = controller;
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await apiFetch(EVENTS_ENDPOINT, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    let payload = null;
    try { payload = await response.json(); } catch { /* handled below */ }
    if (state.fetchController !== controller) return;
    if (!response.ok) {
      throw new Error(payload?.error?.message || `请求失败（HTTP ${response.status}）`);
    }
    applySnapshot(payload, { fromServer: true });
  } catch (error) {
    if (state.fetchController !== controller) return;
    const message = describeClientError(error, '网络连接不可用，请检查网络后重试');
    state.networkError = message;
    state.loading = false;
    if (!state.data) state.error = message;
    renderAll({ rebuildFilters: false });
  } finally {
    clearTimeout(timeoutId);
    if (state.fetchController === controller) state.fetchController = null;
  }
}

async function retryInitialLoad() {
  if (state.loading && state.fetchController) return;
  state.loading = true;
  state.error = null;
  state.networkError = null;
  renderAll({ rebuildFilters: true });
  await loadEvents();
}

function scheduleFollowUp(delay = 3500) {
  if (state.followUpTimer) return;
  if (state.followUps >= 8) return;
  state.followUps += 1;
  state.followUpTimer = setTimeout(() => {
    state.followUpTimer = null;
    if (document.visibilityState !== 'visible' || state.fetchController) {
      scheduleFollowUp(2500);
      return;
    }
    loadEvents();
  }, delay);
}

function startCooldown(seconds) {
  state.cooldownUntil = Date.now() + Math.max(0, seconds) * 1000;
  if (state.cooldownTimer) clearInterval(state.cooldownTimer);
  state.cooldownTimer = setInterval(() => {
    if (Date.now() >= state.cooldownUntil) {
      clearInterval(state.cooldownTimer);
      state.cooldownTimer = null;
      state.cooldownUntil = 0;
    }
    renderRefreshButton();
  }, 500);
  renderRefreshButton();
}

async function manualRefresh() {
  if (state.manualRefreshing) return;
  const remaining = Math.ceil((state.cooldownUntil - Date.now()) / 1000);
  if (remaining > 0) {
    showToast(`刚刚已刷新，${remaining} 秒后可再次手动刷新`);
    return;
  }
  state.manualRefreshing = true;
  renderRefreshButton();
  renderHeaderStatus();
  try {
    const response = await apiFetch(REFRESH_ENDPOINT, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    let payload = null;
    try { payload = await response.json(); } catch { /* handled below */ }
    if (response.status === 429) {
      const seconds = Number(payload?.error?.retryAfterSeconds) || Number(payload?.retryAfterSeconds) || 10;
      startCooldown(seconds);
      if (payload?.current) {
        try { applySnapshot(payload.current, { fromServer: true }); } catch { /* keep current UI */ }
      }
      showToast(`数据刚刚已更新，${seconds} 秒后可再次手动刷新`);
      return;
    }
    if (!response.ok) {
      throw new Error(payload?.error?.message || `刷新失败（HTTP ${response.status}）`);
    }
    applySnapshot(payload, { fromServer: true });
    const cooldown = Number(payload?.meta?.refreshCooldownSeconds) || 20;
    if (cooldown > 0) startCooldown(cooldown);
    showToast('已从各校官网获取最新信息');
  } catch (error) {
    showToast(describeClientError(error, '网络连接不可用，刷新失败，请稍后重试'));
  } finally {
    state.manualRefreshing = false;
    renderRefreshButton();
    renderHeaderStatus();
  }
}

/* --------------------------------------------------------------------------
   Filters & actions
   -------------------------------------------------------------------------- */

function resetFilters() {
  state.filters = { ...DEFAULT_FILTERS };
  state.visibleCount = PAGE_SIZE;
  const input = $('search-input');
  if (input) input.value = '';
  renderAll();
}

/** PWA shortcuts and shareable links: /?view=today|online|offline|all|ended&school=whu&q=... */
function applyLaunchParams() {
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view');
  if (view === 'today') {
    Object.assign(state.filters, { day: 'today', status: 'upcoming' });
  } else if (view === 'online') {
    state.filters.mode = 'online';
  } else if (view === 'offline') {
    state.filters.mode = 'offline';
  } else if (view === 'ended') {
    Object.assign(state.filters, { status: 'ended', day: 'any' });
  } else if (view === 'all') {
    Object.assign(state.filters, { status: 'all', day: 'any' });
  }
  const school = params.get('school');
  if (['whut', 'hust', 'hzau', 'ccnu', 'cug', 'wust', 'hubu', 'scuec', 'wit', 'wtu', 'whpu', 'hbut', 'hbtcm', 'jhun', 'whu', 'zuel'].includes(school)) state.filters.school = school;
  const query = params.get('q');
  if (query) state.filters.q = query.slice(0, 80);
  const input = $('search-input');
  if (input && state.filters.q) input.value = state.filters.q;
}

function applyFilterChange(patch, { resetPage = true } = {}) {
  Object.assign(state.filters, patch);
  if (resetPage) state.visibleCount = PAGE_SIZE;
  const input = $('search-input');
  if (input && Object.prototype.hasOwnProperty.call(patch, 'q') && input.value !== patch.q) input.value = patch.q;
  renderAll();
}

function handleQuickAction(action) {
  if (action === 'clear') {
    resetFilters();
    return;
  }
  if (action === 'today') {
    const nextDay = state.filters.day === 'today' ? 'any' : 'today';
    const patch = { day: nextDay };
    if (nextDay === 'today' && state.filters.status === 'ended') patch.status = 'upcoming';
    applyFilterChange(patch);
  }
  if (action === 'online') {
    applyFilterChange({ mode: state.filters.mode === 'online' ? 'all' : 'online' });
  }
  if (action === 'offline') {
    applyFilterChange({ mode: state.filters.mode === 'offline' ? 'all' : 'offline' });
  }
}

async function handleEmptyAction(action) {
  if (action === 'retry') {
    await retryInitialLoad();
  } else if (action === 'reset') {
    resetFilters();
  } else if (action === 'show-ended') {
    applyFilterChange({ status: 'ended', day: 'any' });
  } else if (action === 'show-upcoming') {
    applyFilterChange({ status: 'upcoming' });
  } else if (action === 'refresh') {
    await manualRefresh();
  }
}

/* --------------------------------------------------------------------------
   Event wiring
   -------------------------------------------------------------------------- */

async function readLocalVersion() {
  const response = await fetch('./version.json', { cache: 'no-store' });
  if (!response.ok) throw new Error('无法读取本地版本');
  const data = await response.json();
  if (!Number.isInteger(data?.versionCode)) throw new Error('本地版本格式无效');
  return data;
}

async function readRemoteManifest() {
  if (!state.isNativeApp) {
    const response = await fetch('/api/update', { cache: 'no-store' });
    if (!response.ok) throw new Error('无法获取更新信息');
    return await response.json();
  }
  const { createCapacitorHttpAdapter, createHttpClient } = await import('./native/http.js');
  const http = createHttpClient(createCapacitorHttpAdapter());
  const response = await http.request(UPDATE_MANIFEST_URL, { retries: 0, timeoutMs: 10_000 });
  if (!response.ok) throw new Error(`上游返回 HTTP ${response.status}`);
  return await response.json();
}

function setupSettings() {
  const toggle = $('settings-toggle');
  const drawer = $('settings-drawer');
  const themeSwitch = $('theme-switch');
  const updateHint = $('update-hint');
  const updateDownload = $('update-download');
  const updateButton = $('check-update');
  let checkingUpdate = false;
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const colorScheme = document.querySelector('meta[name="color-scheme"]');
  const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
  let preference;
  try { preference = localStorage.getItem(THEME_KEY); } catch { /* optional storage */ }
  if (preference !== 'light' && preference !== 'dark') preference = null;

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    themeColor.content = theme === 'dark' ? '#141f1a' : '#0e6b4c';
    colorScheme.content = theme;
    for (const button of themeSwitch.querySelectorAll('[data-theme-choice]')) {
      button.setAttribute('aria-pressed', String(button.dataset.themeChoice === theme));
    }
  }

  const applyPreference = () => applyTheme(preference ?? (systemTheme.matches ? 'dark' : 'light'));
  applyPreference();
  systemTheme.addEventListener('change', applyPreference);
  themeSwitch.addEventListener('click', (event) => {
    const button = event.target.closest('[data-theme-choice]');
    if (!button) return;
    preference = button.dataset.themeChoice;
    applyPreference();
    try { localStorage.setItem(THEME_KEY, preference); } catch { /* optional storage */ }
  });

  toggle.addEventListener('click', () => {
    drawer.showModal();
    toggle.setAttribute('aria-expanded', 'true');
    document.body.classList.add('modal-open');
  });
  $('settings-close').addEventListener('click', () => drawer.close());
  drawer.addEventListener('click', (event) => {
    if (event.target === drawer) drawer.close();
  });
  drawer.addEventListener('close', () => {
    toggle.setAttribute('aria-expanded', 'false');
    updateHint.textContent = '';
    updateDownload.hidden = true;
    if (!document.querySelector('dialog[open]')) document.body.classList.remove('modal-open');
  });

  async function checkForUpdate() {
    if (checkingUpdate) return;
    checkingUpdate = true;
    updateButton.disabled = true;
    updateHint.textContent = '正在检查更新…';
    updateDownload.hidden = true;
    try {
      const [local, remote] = await Promise.all([readLocalVersion(), readRemoteManifest()]);
      if (!Number.isInteger(remote?.versionCode) || typeof remote?.apkUrl !== 'string' || !remote.apkUrl.startsWith('https://')) {
        throw new Error('更新清单格式无效');
      }
      if (remote.versionCode > local.versionCode) {
        const note = Array.isArray(remote.notes) && remote.notes[0] ? `：${remote.notes[0]}` : '';
        updateHint.textContent = `发现新版本 ${remote.versionName || remote.versionCode}${note}`;
        updateDownload.href = remote.apkUrl;
        updateDownload.hidden = false;
      } else {
        updateHint.textContent = `已是最新版本 ${local.versionName}`;
      }
    } catch {
      updateHint.textContent = '检查更新失败，请稍后重试';
    } finally {
      updateButton.disabled = false;
      checkingUpdate = false;
    }
  }

  updateButton.addEventListener('click', checkForUpdate);
  updateDownload.addEventListener('click', (event) => {
    event.preventDefault();
    const url = updateDownload.getAttribute('href');
    if (!url || !url.startsWith('https://')) return;
    if (state.isNativeApp) window.open(url, '_system');
    else window.open(url, '_blank', 'noopener');
  });

  function showCurrentPage() {
    const showingAbout = location.hash === '#about-page';
    const about = $('about-page');
    const changed = about.hidden === showingAbout;
    $('main').hidden = showingAbout;
    about.hidden = !showingAbout;
    if (showingAbout && drawer.open) drawer.close();
    if (changed) {
      const target = showingAbout ? about : document.getElementById(location.hash.slice(1)) || $('top');
      if (showingAbout) $('about-page-title').focus({ preventScroll: true });
      target?.scrollIntoView();
    }
  }

  window.addEventListener('hashchange', showCurrentPage);
  $('open-about').addEventListener('click', () => drawer.close());
  showCurrentPage();
}

function bindEvents() {
  $('filters').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.school) {
      applyFilterChange({ school: button.dataset.school });
    } else if (button.dataset.status) {
      applyFilterChange({ status: button.dataset.status });
    } else if (button.dataset.mode) {
      applyFilterChange({ mode: button.dataset.mode });
    }
  });

  document.querySelector('.hero-quick').addEventListener('click', (event) => {
    const button = event.target.closest('[data-quick]');
    if (button) handleQuickAction(button.dataset.quick);
  });

  let searchTimer = null;
  const searchInput = $('search-input');
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      applyFilterChange({ q: searchInput.value });
    }, 180);
  });
  $('search-form').addEventListener('submit', (event) => {
    event.preventDefault();
    clearTimeout(searchTimer);
    applyFilterChange({ q: searchInput.value });
    searchInput.blur();
  });

  $('refresh-btn').addEventListener('click', manualRefresh);
  $('load-more').addEventListener('click', () => {
    state.visibleCount += PAGE_SIZE;
    renderAll();
  });

  document.addEventListener('click', (event) => {
    const installTrigger = event.target.closest('[data-install-trigger]');
    if (installTrigger) {
      event.preventDefault();
      startInstall();
      return;
    }
    const actionEl = event.target.closest('[data-action]');
    if (actionEl) {
      const action = actionEl.dataset.action;
      if (action === 'open') { openEventDialog(actionEl.dataset.key); return; }
      if (action === 'close') { closeDialog(); return; }
      if (action === 'copy') { copyDialogEvent(); return; }
      if (action === 'share') { shareDialogEvent(); return; }
    }
    const emptyEl = event.target.closest('[data-empty-action]');
    if (emptyEl) handleEmptyAction(emptyEl.dataset.emptyAction);
  });

  for (const id of ['event-dialog', 'install-dialog']) {
    const dialog = $(id);
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) closeDialog();
    });
    dialog.addEventListener('close', () => {
      if (id === 'event-dialog') state.dialogKey = null;
      if (!document.querySelector('dialog[open]')) document.body.classList.remove('modal-open');
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') renderTimeChanges();
    if (document.visibilityState === 'visible' && Date.now() - state.lastFetchAt > POLL_INTERVAL_MS) {
      if (!state.fetchController) loadEvents();
    }
  });
}

function startPolling() {
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    renderTimeChanges();
    if (state.loading && !state.data) return;
    if (state.fetchController || state.manualRefreshing) return;
    if (Date.now() - state.lastFetchAt < POLL_INTERVAL_MS) return;
    loadEvents();
  }, 60_000);
}

/* --------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------- */

async function init() {
  setupSettings();
  bindEvents();
  setupPwa();
  applyLaunchParams();
  if (state.isNativeApp) {
    try {
      const engineModule = await import('./native/runtime.js');
      nativeRuntime = engineModule.createNativeRuntime();
      console.info('[native] 手机端抓取引擎已启用：', nativeRuntime.transport);
    } catch (error) {
      state.error = '手机端抓取引擎加载失败，请重新安装应用';
      state.loading = false;
      console.error('[native] 抓取引擎加载失败', error);
      renderAll({ rebuildFilters: true });
      return;
    }
  }
  const cached = readLocalCache();
  if (cached) {
    state.data = cached.data;
    state.loading = false;
    state.hasServerData = false;
    state.localCacheSavedAt = cached.savedAt;
    state.lastFetchAt = cached.savedAt;
  }
  renderAll({ rebuildFilters: true });
  startPolling();
  loadEvents();
}

init();
