/* Optional server / PWA mode.
 *
 * The phone APP has its own scrapers in ../public/native/sources.js. To keep a
 * single source of truth, this module re-exports those browser-compatible
 * adapters with a Node `fetch`-backed HTTP client instead of CapacitorHttp. */

import { createFetchAdapter, createHttpClient } from '../public/native/http.js';
import * as native from '../public/native/sources.js';

export const {
  PAST_WINDOW_DAYS,
  DAY_MS,
  SOURCE_URLS,
  SCHOOLS,
  WLLM_SCHOOLS,
  combineShanghai,
  dateTimeToIso,
  normalizeEvent,
  decodeEntities,
  cleanText,
  decodeHzauPage,
  parseHzauList,
  parseHzauCompany,
  companyFromHzauTitle,
  parseHustList,
  parseWhuList,
  parseZuelList,
  fetchZuel,
} = native;

export const SHANGHAI_OFFSET = '+08:00';

const http = createHttpClient(createFetchAdapter());
const withHttp = (fn) => (options = {}) => fn({ ...options, http });

export const fetchWhut = withHttp(native.fetchWhut);
export const fetchHust = withHttp(native.fetchHust);
export const fetchHzau = withHttp(native.fetchHzau);
export const fetchWhu = withHttp(native.fetchWhu);

export const fetch91wllm = withHttp(native.fetch91wllm);

/** Keep the old utility export for compatibility; the aggregator does its own filtering. */
export function filterByWindow(events, now = new Date(), windowDays = PAST_WINDOW_DAYS) {
  const cutoff = now.getTime() - windowDays * DAY_MS;
  return events.filter((event) => {
    const endMs = new Date(event.endAt || event.startAt).getTime();
    const startMs = new Date(event.startAt).getTime();
    return Math.max(Number.isFinite(endMs) ? endMs : 0, Number.isFinite(startMs) ? startMs : 0) >= cutoff;
  });
}

export const SOURCE_DEFS = native.SOURCE_DEFS.map((def) => ({ ...def, fetch: withHttp(def.fetch) }));
