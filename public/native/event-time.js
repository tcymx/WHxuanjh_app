const ESTIMATED_DURATION_MS = 2 * 60 * 60 * 1000;

/** Resolve source times and legacy cached records through the same rule. */
export function resolveEventTiming(event) {
  const { startAt, endAt, endAtEstimated } = event || {};
  const startMs = Date.parse(startAt);
  if (!Number.isFinite(startMs)) return null;

  const sourceEndMs = Date.parse(endAt);
  if (endAtEstimated !== true && sourceEndMs > startMs) {
    return { startMs, endMs: sourceEndMs, endAt, endAtEstimated: false };
  }

  const estimatedEnd = new Date(startMs + ESTIMATED_DURATION_MS);
  const endMs = estimatedEnd.getTime();
  if (!Number.isFinite(endMs)) return null;
  return { startMs, endMs, endAt: estimatedEnd.toISOString(), endAtEstimated: true };
}

export function statusFromTiming(timing, nowMs) {
  if (!timing) return 'ended';
  if (nowMs < timing.startMs) return 'upcoming';
  return nowMs <= timing.endMs ? 'ongoing' : 'ended';
}

export function eventStatus(event, nowMs = Date.now()) {
  return statusFromTiming(resolveEventTiming(event), nowMs);
}
