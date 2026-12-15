import { calculateDistance } from './geo';
import { tonightWindow } from './tonight';

const MINUTE = 60_000;
export const MAP_COMPASS_TIME_ZONE = 'Asia/Manila';
export const MAP_COMPASS_LOOKAHEAD_MS = 120 * MINUTE;
export const MAP_COMPASS_VISIT_BUFFER_MS = 15 * MINUTE;
export const MAP_COMPASS_SOURCE_MAX_AGE_MS = 7 * 24 * 60 * MINUTE;
export const MAP_COMPASS_SAMPLE_MAX_AGE_MS = 130_000; // Existing Tonight refresh is 120 seconds.
export const MAP_COMPASS_COOLDOWN_MS = 10 * MINUTE; // Explicit hide; in-memory only.
const MAX_RTT_MS = 8_000;
const EVENT_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PUBLIC_CATEGORIES: ReadonlySet<string> = new Set(['music', 'food', 'market', 'wellness', 'sports', 'nightlife', 'community']);
const TRUST_LEVELS: ReadonlySet<string> = new Set(['SOURCE_CHECKED', 'VENUE_CONFIRMED', 'VENUE_POSTED']);
// A generic time suggestion must not send someone into water, on a hike or out
// on a boat. Surf depth/forecast stays exclusively in the existing Surf guide.
const OUTDOOR_RISK = /\b(surf(?:ing|board)?|paddl(?:e|ing|eboard)|snorkel(?:ling|ing)?|div(?:e|ing)|scuba|kayak(?:ing)?|swim(?:ming)?|freediv(?:e|ing)|boat(?:ing)?|reef|waterfall|island[- ]hopping|hik(?:e|ing)|cliff[- ]?jump(?:ing)?)\b/i;

export type MapCompassArea = Readonly<{ latitude: number; longitude: number; radiusKm: number }>;
type ScheduleStatus = 'source-checked' | 'venue-schedule';

export type MapCompassEvent = Readonly<{
  venueId: string;
  venueSlug: string;
  venueName: string;
  slug: string;
  title: string;
  startsAt: string;
  endsAt: string;
  eligibleUntil: string;
  scheduleSource: ScheduleStatus;
}>;

export type MapCompassSnapshot = Readonly<{
  checkedAt: string;
  item: MapCompassEvent | null;
}>;

export type MapCompassCandidate = {
  slug: string;
  title: string;
  summary: string | null;
  category: string;
  status: string;
  timezone: string;
  startsAt: Date;
  endsAt: Date | null;
  expiresAt: Date;
  publishedAt: Date | null;
  lastConfirmedAt: Date;
  sourceUrl: string | null;
  trustLevel: string;
  signal: { status: string; reviewedAt: Date | null } | null;
  venue: { id: string; slug: string; name: string; status: string; latitude: number; longitude: number };
};

/** Focus on Siargao's public browsing area, rounded to a geographic cell.
 * This is NOT the visitor's recorded location or a persistent targeting key. */
export function mapCompassArea(latitude: number, longitude: number, radiusKm = 5): MapCompassArea | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !Number.isFinite(radiusKm) ||
      latitude < 9.70 || latitude > 10.13 || longitude < 125.95 || longitude > 126.24 || radiusKm <= 0) return null;
  return {
    latitude: Math.round(latitude * 100) / 100,
    longitude: Math.round(longitude * 100) / 100,
    radiusKm: Math.min(5, radiusKm),
  };
}

function textOf(value: unknown, limit: number): string | null {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value)) return null;
  const trimmed = value.trim().replace(/ {2,}/g, ' ');
  return trimmed.length && trimmed.length <= limit ? trimmed : null;
}

function eventSlug(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 180 && EVENT_SLUG.test(value);
}

function hasPublicSource(value: string | null) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
  } catch { return false; }
}

function utcMillis(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) return null;
  const millis = Date.parse(value);
  return Number.isFinite(millis) && new Date(millis).toISOString() === value ? millis : null;
}

export function mapCompassHorizon(now: Date) {
  return new Date(Math.min(now.getTime() + MAP_COMPASS_LOOKAHEAD_MS, tonightWindow(now, MAP_COMPASS_TIME_ZONE).endUtc.getTime()));
}

/** One organic result: documented schedules only, eligibility before rank.
 * Venue trust describes the published schedule, not current attendance or a
 * verified on-now host report; this existing table has no such live signal. */
export function chooseMapCompassEvent(candidates: readonly MapCompassCandidate[], area: MapCompassArea, now: Date): MapCompassEvent | null {
  const checkedAtMs = now.getTime();
  if (!Number.isFinite(checkedAtMs)) return null;
  const nightEnd = tonightWindow(now, MAP_COMPASS_TIME_ZONE).endUtc.getTime();
  const horizon = Math.min(checkedAtMs + MAP_COMPASS_LOOKAHEAD_MS, nightEnd);
  const eventRows: Array<{ item: MapCompassEvent; score: number; starts: number; distance: number }> = [];

  for (const row of candidates) {
    if (row.status !== 'PUBLISHED' || row.venue.status !== 'ACTIVE' ||
        row.signal?.status !== 'PUBLISHED' || row.timezone !== MAP_COMPASS_TIME_ZONE ||
        !PUBLIC_CATEGORIES.has(row.category) || !TRUST_LEVELS.has(row.trustLevel) ||
        !hasPublicSource(row.sourceUrl) || !eventSlug(row.slug) || !eventSlug(row.venue.slug) ||
        !mapCompassArea(row.venue.latitude, row.venue.longitude)) continue;

    const title = textOf(row.title, 90);
    const venueName = textOf(row.venue.name, 70);
    const venueId = textOf(row.venue.id, 150);
    if (!title || !venueName || !venueId || OUTDOOR_RISK.test([title, row.summary ?? ''].join(' '))) continue;
    const distance = calculateDistance(area.latitude, area.longitude, row.venue.latitude, row.venue.longitude);
    if (!Number.isFinite(distance) || distance > area.radiusKm) continue;

    const starts = row.startsAt.getTime();
    const ends = row.endsAt?.getTime() ?? NaN; // Don't infer a close time.
    const published = row.publishedAt?.getTime() ?? NaN;
    const reviewed = row.signal.reviewedAt?.getTime() ?? NaN;
    const confirmed = row.lastConfirmedAt.getTime();
    const expiry = row.expiresAt.getTime();
    if (![starts, ends, published, reviewed, confirmed, expiry].every(Number.isFinite) ||
        [published, reviewed, confirmed].some(ms => ms > checkedAtMs) ||
        starts >= horizon || ends <= starts || ends - Math.max(starts, checkedAtMs) <= MAP_COMPASS_VISIT_BUFFER_MS) continue;

    const eligibleUntil = Math.min(
      ends - MAP_COMPASS_VISIT_BUFFER_MS,
      expiry,
      confirmed + MAP_COMPASS_SOURCE_MAX_AGE_MS,
      nightEnd,
    );
    if (eligibleUntil <= Math.max(starts, checkedAtMs)) continue;

    const scheduleSource: ScheduleStatus = row.trustLevel === 'SOURCE_CHECKED' ? 'source-checked' : 'venue-schedule';
    eventRows.push({
      item: {
        title, venueId, venueName, slug: row.slug, venueSlug: row.venue.slug,
        startsAt: row.startsAt.toISOString(), endsAt: row.endsAt!.toISOString(),
        eligibleUntil: new Date(eligibleUntil).toISOString(), scheduleSource,
      },
      score: (starts <= checkedAtMs ? 2 : 0) + Number(scheduleSource === 'venue-schedule'),
      starts, distance,
    });
  }

  return eventRows.sort((a, b) => b.score - a.score || a.distance - b.distance ||
    a.starts - b.starts || a.item.slug.localeCompare(b.item.slug, 'en'))[0]?.item ?? null;
}

export type MapCompassSample = Readonly<{
  item: MapCompassEvent;
  checkedAtMs: number;
  receivedAt: number;
  roundTripMs: number;
  startsAtMs: number;
  eligibleUntilMs: number;
}>;

export function sampleMapCompass(raw: unknown, headers: Pick<Headers, 'get'>, sentAt: number, receivedAt: number): MapCompassSample | null {
  if (!raw || typeof raw !== 'object' || !('checkedAt' in raw) || !('item' in raw) ||
      headers.get('x-basedare-compass-source') !== 'database') return null;
  const cacheDirectives = headers.get('cache-control')?.toLowerCase().split(',').map(part => part.trim());
  const age = headers.get('age');
  if (!cacheDirectives?.includes('no-store') || (age !== null && !/^0+$/.test(age))) return null;
  const roundTripMs = receivedAt - sentAt;
  if (!Number.isFinite(roundTripMs) || !Number.isFinite(sentAt) || sentAt < 0 ||
      roundTripMs < 0 || roundTripMs > MAX_RTT_MS) return null;

  const checkedAtMs = utcMillis(raw.checkedAt);
  if (checkedAtMs === null || !raw.item || typeof raw.item !== 'object') return null;
  const value = raw.item as Partial<MapCompassEvent>;
  const startsAtMs = utcMillis(value.startsAt);
  const endsAtMs = utcMillis(value.endsAt);
  const eligibleUntilMs = utcMillis(value.eligibleUntil);
  const title = textOf(value.title, 90);
  const venueName = textOf(value.venueName, 70);
  const venueId = textOf(value.venueId, 150);
  if (!title || !venueName || !venueId || !eventSlug(value.slug) || !eventSlug(value.venueSlug) ||
      (value.scheduleSource !== 'source-checked' && value.scheduleSource !== 'venue-schedule') ||
      startsAtMs === null || endsAtMs === null || eligibleUntilMs === null ||
      startsAtMs >= mapCompassHorizon(new Date(checkedAtMs)).getTime() ||
      eligibleUntilMs > tonightWindow(new Date(checkedAtMs), MAP_COMPASS_TIME_ZONE).endUtc.getTime() ||
      endsAtMs <= startsAtMs || eligibleUntilMs > endsAtMs - MAP_COMPASS_VISIT_BUFFER_MS ||
      eligibleUntilMs <= Math.max(checkedAtMs, startsAtMs)) return null;
  return {
    checkedAtMs, receivedAt, roundTripMs, startsAtMs, eligibleUntilMs,
    item: {
      title, venueName, venueId, slug: value.slug, venueSlug: value.venueSlug,
      startsAt: value.startsAt!, endsAt: value.endsAt!, eligibleUntil: value.eligibleUntil!, scheduleSource: value.scheduleSource,
    },
  };
}

export type MapCompassReading = Readonly<{
  item: MapCompassEvent | null;
  copy: string;
  pin: boolean;
  muted: boolean;
  nextMs: number | null;
}>;

const free = (nextMs: number | null = null, muted = false): MapCompassReading => ({
  item: null, copy: 'Free idea you can try anywhere · 15 min', pin: false, muted, nextMs,
});

function scheduleTime(value: string, checkedAtMs: number) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: MAP_COMPASS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
  const target = new Date(value);
  const time = new Intl.DateTimeFormat('en-US', { timeZone: MAP_COMPASS_TIME_ZONE, hour: 'numeric', minute: '2-digit' })
    .format(target).replace(/:00(?=\s[AP]M$)/, '').replace(/\u202f/g, ' ');
  if (day.format(target) === day.format(new Date(checkedAtMs))) return time;
  const later = new Intl.DateTimeFormat('en-US', { timeZone: MAP_COMPASS_TIME_ZONE, weekday: 'short' }).format(target);
  return later + ' ' + time;
}

/** Compare server-clock bounds against a monotonic receipt, not device time. */
export function readMapCompass(sample: MapCompassSample | null, tick: number, mutedUntil: number): MapCompassReading {
  if (!Number.isFinite(tick) || tick < 0) return free();
  if (mutedUntil > tick) return free(Math.ceil(mutedUntil - tick), true);
  if (!sample) return free();
  const elapsed = tick - sample.receivedAt;
  if (!Number.isFinite(elapsed) || elapsed < 0) return free();
  const earliest = sample.checkedAtMs + elapsed;
  const latest = earliest + sample.roundTripMs;
  const remaining = Math.min(
    sample.eligibleUntilMs - latest, MAP_COMPASS_SAMPLE_MAX_AGE_MS - elapsed - sample.roundTripMs,
  );
  if (remaining <= 0) return free();
  const scheduledWindowStarted = sample.startsAtMs <= earliest;
  const when = scheduleTime(scheduledWindowStarted ? sample.item.endsAt : sample.item.startsAt, earliest);
  const nextMs = Math.ceil(scheduledWindowStarted ? remaining : Math.min(remaining, sample.startsAtMs - earliest));
  return {
    item: sample.item,
    copy: (scheduledWindowStarted ? 'Scheduled through ' : 'Scheduled from ') + when,
    pin: scheduledWindowStarted,
    muted: false,
    nextMs: Math.max(1, nextMs),
  };
}

export function mapCompassPinMatches(item: MapCompassEvent | null, venueId: string, venueSlug: string) {
  return item?.venueId === venueId && item.venueSlug === venueSlug;
}
