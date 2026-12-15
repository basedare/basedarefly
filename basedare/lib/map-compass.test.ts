import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chooseMapCompassEvent,
  mapCompassArea,
  mapCompassHorizon,
  mapCompassPinMatches,
  MAP_COMPASS_COOLDOWN_MS,
  MAP_COMPASS_SAMPLE_MAX_AGE_MS,
  MAP_COMPASS_SOURCE_MAX_AGE_MS,
  readMapCompass,
  sampleMapCompass,
  type MapCompassCandidate,
  type MapCompassSnapshot,
} from './map-compass';

const now = new Date('2026-12-15T09:00:00.000Z'); // 5 PM Manila, device zone does not matter.
const d = (value: number | string) => new Date(value);
const area = mapCompassArea(9.7908, 126.1583)!;
const goodHeaders = new Headers({ 'cache-control': 'private, no-store', 'x-basedare-compass-source': 'database' });
const row = (overrides: Partial<MapCompassCandidate> = {}): MapCompassCandidate => ({
  slug: 'reviewed-happy-hour', title: 'Happy hour', summary: 'A listed food and drink event.',
  startsAt: d('2026-12-15T08:00:00.000Z'), endsAt: d('2026-12-15T10:00:00.000Z'),
  publishedAt: d('2026-12-14T06:00:00.000Z'),
  lastConfirmedAt: d('2026-12-14T06:00:00.000Z'),
  expiresAt: d('2026-12-15T12:00:00.000Z'), status: 'PUBLISHED', category: 'nightlife',
  trustLevel: 'SOURCE_CHECKED', timezone: 'Asia/Manila', sourceUrl: 'https://fixture.invalid/schedule',
  signal: { status: 'PUBLISHED', reviewedAt: d('2026-12-14T06:00:00.000Z') },
  venue: { id: 'venue-one', slug: 'fictional-cafe', name: 'Fixture Cafe', status: 'ACTIVE', latitude: 9.791, longitude: 126.159 },
  ...overrides,
});
const choose = (rows = [row()], checked = now) => chooseMapCompassEvent(rows, area, checked);
const wire = (rows = [row()], checked = now): MapCompassSnapshot => ({ checkedAt: checked.toISOString(), item: choose(rows, checked) });

test('Map Compass uses a rounded public browsing cell, not precise positions, outside Siargao, or arbitrarily large areas', () => {
  assert.deepEqual(area, { latitude: 9.79, longitude: 126.16, radiusKm: 5 });
  assert.deepEqual(mapCompassArea(9.790999532, 126.1581971, 20), area);
  assert.equal(mapCompassArea(14.6, 121, 5), null);
  assert.equal(mapCompassArea(NaN, 126.16), null);
  assert.equal(mapCompassArea(9.79, 126.16, -1), null);
  assert.equal(mapCompassArea(9.79, 126.16, 3)?.radiusKm, 3);
});

test('only an actual reviewed public, recent, available local venue schedule can be suggested', () => {
  const base = row();
  for (const bad of [
    row({ status: 'CANCELLED' }), row({ status: 'PENDING' }), row({ publishedAt: null }),
    row({ signal: null }), row({ signal: { status: 'NEW', reviewedAt: now } }),
    row({ signal: { status: 'PUBLISHED', reviewedAt: null } }),
    row({ signal: { status: 'PUBLISHED', reviewedAt: d(now.getTime() + 1) } }),
    row({ trustLevel: 'ADVERTISER_BOOSTED' }), row({ timezone: 'UTC' }), row({ venue: { ...base.venue, status: 'PAUSED' } }),
    row({ venue: { ...base.venue, latitude: 9.99 } }), row({ sourceUrl: null }), row({ sourceUrl: 'file:///tmp/foo' }),
    row({ title: 'A safe title\nActually misleading' }),
    row({ slug: '../unsafe' }), row({ lastConfirmedAt: d(now.getTime() - MAP_COMPASS_SOURCE_MAX_AGE_MS) }),
    row({ lastConfirmedAt: d(now.getTime() + 1) }),
    row({ category: 'surf' }), row({ title: 'Surf at night', category: 'music' }),
    row({ summary: 'A snorkeling competition', category: 'community' }),
  ]) assert.equal(choose([bad]), null, JSON.stringify({ slug: bad.slug, title: bad.title, status: bad.status }));
});

test('published open windows are bounded by explicit end, freshness, and a 15 minute visit cushion', () => {
  assert.equal(choose([row({ startsAt: d('2026-12-15T09:01:00.000Z'), endsAt: d('2026-12-15T09:16:00.000Z') })]), null);
  assert.equal(choose([row({ endsAt: d('2026-12-15T09:15:00.000Z') })]), null);
  assert.equal(choose([row({ endsAt: now })]), null);
  assert.equal(choose([row({ endsAt: null })]), null);
  assert.equal(choose([row({ startsAt: d('2026-12-15T11:00:00.000Z'), endsAt: d('2026-12-15T12:00:00.000Z') })]), null);
  assert.equal(choose([row({ expiresAt: now })]), null);
  assert.equal(choose([row({ expiresAt: d(now.getTime() + 2_000) })])?.eligibleUntil, '2026-12-15T09:00:02.000Z');
  assert.equal(choose()?.eligibleUntil, '2026-12-15T09:45:00.000Z');
  const nearlyStale = row({ lastConfirmedAt: d(now.getTime() - MAP_COMPASS_SOURCE_MAX_AGE_MS + 20_000) });
  assert.equal(choose([nearlyStale])?.eligibleUntil, '2026-12-15T09:00:20.000Z');
});

test('Manila midnight stays in the same tonight window, then the 4 AM boundary is strict', () => {
  const crossing = row({ startsAt: d('2026-12-15T15:30:00.000Z'), endsAt: d('2026-12-15T18:00:00.000Z'), expiresAt: d('2026-12-15T20:00:00.000Z') });
  const beforeMidnight = d('2026-12-15T15:50:00.000Z');
  const afterMidnight = d('2026-12-15T16:10:00.000Z');
  assert.equal(choose([crossing], beforeMidnight)?.eligibleUntil, '2026-12-15T17:45:00.000Z');
  assert.equal(choose([crossing], afterMidnight)?.slug, crossing.slug);
  const earlyReading = readMapCompass(sampleMapCompass(wire([crossing], beforeMidnight), goodHeaders, 10, 20), 20, 0);
  const lateReading = readMapCompass(sampleMapCompass(wire([crossing], afterMidnight), goodHeaders, 10, 20), 20, 0);
  assert.equal(earlyReading.copy, 'Scheduled through Wed 2 AM');
  assert.equal(lateReading.copy, 'Scheduled through 2 AM');
  const nearEnd = d('2026-12-15T19:40:00.000Z');
  assert.equal(mapCompassHorizon(nearEnd).toISOString(), '2026-12-15T20:00:00.000Z');
  const nextDay = row({ startsAt: d('2026-12-15T20:00:00.000Z'), endsAt: d('2026-12-15T22:00:00.000Z'), expiresAt: d('2026-12-16T00:00:00.000Z') });
  assert.equal(choose([nextDay], nearEnd), null);
  assert.equal(choose([nextDay], d('2026-12-15T20:00:00.000Z'))?.slug, nextDay.slug);
});

test('best result is deterministic without ad bids, popularity, viewer data or tracking in the public wire', () => {
  const base = row();
  const trusted = row({ slug: 'venue-checked', trustLevel: 'VENUE_CONFIRMED' });
  const later = row({ slug: 'later', trustLevel: 'VENUE_POSTED', startsAt: d('2026-12-15T09:25:00.000Z') });
  const near = row({ slug: 'very-near', venue: { ...base.venue, latitude: 9.790, longitude: 126.160 } });
  assert.equal(choose([base, trusted, later])?.slug, trusted.slug);
  assert.equal(choose([base, near])?.slug, near.slug);
  const privateKeys = ['viewer', 'lat', 'lng', 'sourceUrl', 'count', 'reward', 'ad', 'sponsor', 'creator', 'distance'];
  assert.deepEqual(Object.keys(choose([base])!).sort(), [
    'eligibleUntil', 'endsAt', 'scheduleSource', 'slug', 'startsAt', 'title', 'venueId', 'venueName', 'venueSlug',
  ]);
  assert.ok(privateKeys.every(key => !(key in choose([base])!)));
});

test('cached, old, slow, malformed and overbroad wire data fail closed', () => {
  assert.ok(sampleMapCompass(wire(), goodHeaders, 10, 15));
  const mutated = (patch: object) => ({ ...wire(), item: { ...wire().item, ...patch } });
  assert.equal(sampleMapCompass(wire(), new Headers({ 'Cache-Control': 'private, no-store' }), 10, 15), null);
  const aged = new Headers(goodHeaders); aged.set('Age', '1');
  assert.equal(sampleMapCompass(wire(), aged, 10, 15), null);
  assert.equal(sampleMapCompass(wire(), goodHeaders, 10, 8_011), null);
  assert.equal(sampleMapCompass(wire(), goodHeaders, 10, 8), null);
  assert.equal(sampleMapCompass({ ...wire(), checkedAt: '2026-12-15T09:00:00+00:00' }, goodHeaders, 10, 15), null);
  assert.equal(sampleMapCompass(mutated({ slug: '../unsafe' }), goodHeaders, 10, 15), null);
  assert.equal(sampleMapCompass(mutated({ eligibleUntil: '2026-12-15T10:10:00.000Z' }), goodHeaders, 10, 15), null);
  assert.equal(sampleMapCompass({ ...wire(), item: null }, goodHeaders, 10, 15), null);
});

test('a current schedule never claims live or a crowd; uncertain starts do not badge early', () => {
  const event = row({ startsAt: d(now.getTime() + 1_000), trustLevel: 'VENUE_CONFIRMED' });
  const sample = sampleMapCompass(wire([event]), goodHeaders, 10, 100);
  const pending = readMapCompass(sample, 1_099, 0);
  const started = readMapCompass(sample, 1_100, 0);
  assert.deepEqual([pending.copy, pending.pin], ['Scheduled from 5 PM', false]);
  assert.deepEqual([started.copy, started.pin], ['Scheduled through 6 PM', true]);
  assert.doesNotMatch(started.copy, /host confirmed now|live|busy|going|people/i);
  assert.equal(started.item?.scheduleSource, 'venue-schedule');
  assert.equal(mapCompassPinMatches(started.item, 'venue-one', 'fictional-cafe'), true);
  assert.equal(mapCompassPinMatches(started.item, 'venue-one', 'different-venue'), false);
  assert.equal(mapCompassPinMatches(started.item, 'other', 'fictional-cafe'), false);
});

test('monotonic freshness and earliest confirmed removal fall back without reviving an expired item', () => {
  const sample = sampleMapCompass(wire(), goodHeaders, 10, 100);
  assert.equal(readMapCompass(sample, 99, 0).item, null);
  assert.ok(readMapCompass(sample, 100 + MAP_COMPASS_SAMPLE_MAX_AGE_MS - 91, 0).item);
  const stale = readMapCompass(sample, 100 + MAP_COMPASS_SAMPLE_MAX_AGE_MS - 90, 0);
  assert.deepEqual([stale.item, stale.pin], [null, false]);
  assert.match(stale.copy, /Free idea/);
  const expiring = sampleMapCompass(wire([row({ expiresAt: d(now.getTime() + 1_000) })]), goodHeaders, 10, 100);
  assert.ok(readMapCompass(expiring, 1_009, 0).item);
  assert.equal(readMapCompass(expiring, 1_010, 0).item, null);
});

test('dismissal is a bounded session cooldown regardless of a fresh venue result arriving during it', () => {
  const sample = sampleMapCompass(wire(), goodHeaders, 10, 40);
  const resume = 40 + MAP_COMPASS_COOLDOWN_MS;
  assert.equal(readMapCompass(sample, 40, resume).muted, true);
  assert.equal(readMapCompass(sample, resume - 1, resume).nextMs, 1);
  const fresh = sampleMapCompass(wire(), goodHeaders, resume - 90, resume - 20);
  assert.equal(readMapCompass(fresh, resume - 1, resume).item, null);
  assert.ok(readMapCompass(fresh, resume, resume).item);
  assert.equal(readMapCompass(sample, resume, resume).item, null);
});
