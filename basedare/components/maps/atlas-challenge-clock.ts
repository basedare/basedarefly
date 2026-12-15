import type { ChallengeDeadline } from '../../lib/discovery-challenge-window';

const MINUTE_MS = 60_000;
const SAMPLE_MAX_AGE_MS = MINUTE_MS;
const SAMPLE_MAX_RTT_MS = 5_000;

export type AtlasDeadlineSample = Readonly<{
  deadline: ChallengeDeadline;
  checkedAtMs: number;
  expiresAtMs: number;
  receivedAt: number;
  roundTripMs: number;
}>;

export type AtlasDeadlineReading =
  | { phase: 'open'; short: string; spoken: string; nextMs: number }
  | { phase: 'checking'; reason: 'boundary' | 'refresh'; nextMs: number | null }
  | { phase: 'closed'; nextMs: null };

function utcMillis(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null;
  const millis = Date.parse(value);
  return Number.isFinite(millis) && new Date(millis).toISOString() === value ? millis : null;
}

/**
 * Call only after a successful same-origin /api/dares/nearby read; pair the
 * payload with the headers and monotonic timestamps of that same fetch.
 */
export function sampleAtlasDeadline(
  value: ChallengeDeadline | null | undefined,
  headers: Pick<Headers, 'get'>,
  sentAt: number,
  receivedAt: number,
): AtlasDeadlineSample | null {
  if (!value || value.kind !== 'challenge-closes') return null;
  const cacheDirectives = headers.get('cache-control')?.toLowerCase().split(',').map(part => part.trim());
  const age = headers.get('age');
  if (headers.get('x-basedare-data-source') !== 'database' || !cacheDirectives?.includes('no-store') ||
      (age !== null && !/^0+$/.test(age))) return null;
  const roundTripMs = receivedAt - sentAt;
  if (!Number.isFinite(roundTripMs) || sentAt < 0 || roundTripMs < 0 || roundTripMs > SAMPLE_MAX_RTT_MS) return null;

  const checkedAtMs = utcMillis(value.checkedAt);
  const expiresAtMs = utcMillis(value.expiresAt);
  if (checkedAtMs === null || expiresAtMs === null || expiresAtMs <= checkedAtMs) return null;
  return { deadline: value, checkedAtMs, expiresAtMs, receivedAt, roundTripMs };
}

function timeLeft(remainingMs: number) {
  if (remainingMs < MINUTE_MS) return { short: '<1 min', spoken: 'less than one minute' };
  const total = Math.floor(remainingMs / MINUTE_MS);
  const days = Math.floor(total / 1_440);
  const hours = Math.floor((total % 1_440) / 60);
  const minutes = total % 60;
  const parts: [number, string, string][] = [[days, 'd', 'day'], [hours, 'h', 'hour'], [minutes, ' min', 'minute']];
  const positive = parts.filter(([value]) => value !== 0);
  return {
    short: positive.map(([value, abbreviation]) => String(value) + abbreviation).join(' '),
    spoken: positive.map(([value, , name]) => [value, name + (value === 1 ? '' : 's')].join(' ')).join(' '),
  };
}

export function readAtlasDeadline(sample: AtlasDeadlineSample, now: number): AtlasDeadlineReading {
  const elapsedSinceReceipt = now - sample.receivedAt;
  if (!Number.isFinite(elapsedSinceReceipt) || elapsedSinceReceipt < 0) {
    return { phase: 'checking', reason: 'refresh', nextMs: null };
  }
  // The server check happened between send and receipt. Use the earliest
  // plausible close for the action gate; only call it closed once the
  // latest plausible close has passed. No device wall-clock dependency.
  const latestRemaining = sample.expiresAtMs - sample.checkedAtMs - elapsedSinceReceipt;
  if (latestRemaining <= 0) return { phase: 'closed', nextMs: null };
  const earliestRemaining = latestRemaining - sample.roundTripMs;
  const freshnessRemaining = SAMPLE_MAX_AGE_MS - elapsedSinceReceipt - sample.roundTripMs;
  if (earliestRemaining <= 0) {
    return { phase: 'checking', reason: 'boundary', nextMs: Math.ceil(latestRemaining) };
  }
  if (freshnessRemaining <= 0) return { phase: 'checking', reason: 'refresh', nextMs: null };
  const nextLabelChange = earliestRemaining < MINUTE_MS ? earliestRemaining : (earliestRemaining % MINUTE_MS) + 1;
  return {
    phase: 'open',
    ...timeLeft(earliestRemaining),
    nextMs: Math.max(1, Math.ceil(Math.min(nextLabelChange, freshnessRemaining))),
  };
}

export function formatAtlasDeadlineTime(iso: string, venueTimeZone?: string | null): string {
  const millis = utcMillis(iso);
  if (millis === null) return '';
  const options: Intl.DateTimeFormatOptions = {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  };
  try {
    return new Intl.DateTimeFormat('en', { ...options, timeZone: venueTimeZone ?? 'UTC' }).format(millis);
  } catch {
    return new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' }).format(millis);
  }
}
