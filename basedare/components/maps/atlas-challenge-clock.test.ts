import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChallengeDeadline } from '../../lib/discovery-challenge-window';
import { formatAtlasDeadlineTime, readAtlasDeadline, sampleAtlasDeadline } from './atlas-challenge-clock';

const checkedAt = '2026-12-16T08:00:00.000Z';
const clean = new Headers({ 'Cache-Control': 'private, no-store', 'X-BaseDare-Data-Source': 'database' });
const payload = (afterMs: number): ChallengeDeadline => ({
  kind: 'challenge-closes', checkedAt, expiresAt: new Date(Date.parse(checkedAt) + afterMs).toISOString(),
});
function sample(ms: number, rtt = 0) {
  const value = sampleAtlasDeadline(payload(ms), clean, 100, 100 + rtt);
  assert.ok(value);
  return value;
}

test('unconfirmed, unknown-kind, or unavailable records never start a clock', () => {
  assert.equal(sampleAtlasDeadline(undefined, clean, 0, 10), null);
  assert.equal(sampleAtlasDeadline(null, clean, 0, 10), null);
  assert.equal(sampleAtlasDeadline({ ...payload(60_000), kind: 'opening' } as unknown as ChallengeDeadline, clean, 0, 10), null);
  assert.equal(sampleAtlasDeadline(payload(60_000), new Headers(), 0, 10), null);
});

test('explicit fallback, cache age, and reusable responses are rejected', () => {
  for (const values of [
    { 'Cache-Control': 'no-store', 'X-BaseDare-Data-Source': 'fallback' },
    { 'Cache-Control': 'public, max-age=30', 'X-BaseDare-Data-Source': 'database' },
    { 'Cache-Control': 'private, no-store', 'X-BaseDare-Data-Source': 'database', Age: '8' },
  ]) {
    assert.equal(sampleAtlasDeadline(payload(60_000), new Headers(Object.entries(values).filter((entry): entry is [string, string] => typeof entry[1] === 'string')), 0, 10), null);
  }
});

test('invalid, ambiguous, and already-closed server timestamps are rejected', () => {
  for (const expiresAt of [
    checkedAt, '2026-12-16T07:59:59.999Z', '2026-12-16', '2026-12-16T08:10:00',
    '2027-02-29T09:00:00.000Z', 'garbage',
  ]) assert.equal(sampleAtlasDeadline({ ...payload(60_000), expiresAt }, clean, 0, 10), null);
  assert.equal(sampleAtlasDeadline({ ...payload(60_000), checkedAt: 'garbage' }, clean, 0, 10), null);
});

test('reverse or excessively slow fetch timing never manufactures time', () => {
  assert.equal(sampleAtlasDeadline(payload(60_000), clean, 10, 0), null);
  assert.equal(sampleAtlasDeadline(payload(60_000), clean, 0, 5_001), null);
  assert.equal(sampleAtlasDeadline(payload(60_000), clean, 0, NaN), null);
});

test('minute labels do not round into the next hour or zero', () => {
  const reading = readAtlasDeadline(sample(59 * 60_000 + 50_000), 100);
  assert.deepEqual(reading, { phase: 'open', short: '59 min', spoken: '59 minutes', nextMs: 50_001 });
  assert.deepEqual(readAtlasDeadline(sample(60_000), 100), {
    phase: 'open', short: '1 min', spoken: '1 minute', nextMs: 1,
  });
  assert.deepEqual(readAtlasDeadline(sample(60_000), 101), {
    phase: 'open', short: '<1 min', spoken: 'less than one minute', nextMs: 59_999,
  });
  assert.equal(readAtlasDeadline(sample(60_000), 60_100).phase, 'closed');
});

test('server transit uncertainty never shows a fake zero or allows acting past the possible close', () => {
  const value = sample(20_300, 200);
  assert.equal(readAtlasDeadline(value, 20_399).phase, 'open');
  assert.deepEqual(readAtlasDeadline(value, 20_400), { phase: 'checking', reason: 'boundary', nextMs: 200 });
  assert.equal(readAtlasDeadline(value, 20_600).phase, 'closed');
  assert.equal(readAtlasDeadline(value, 999_999).phase, 'closed');
});

test('an old sample stops counting until the server confirms again', () => {
  const value = sample(3_600_000, 140);
  assert.deepEqual(readAtlasDeadline(value, 60_100), { phase: 'checking', reason: 'refresh', nextMs: null });
  assert.deepEqual(readAtlasDeadline(value, 239), { phase: 'checking', reason: 'refresh', nextMs: null });
});

test('readout supplies an absolute date with a verified timezone or explicit UTC', () => {
  assert.match(formatAtlasDeadlineTime('2026-12-16T08:34:00.000Z', 'Asia/Manila'), /4:34.*(?:GMT\+8|PST)/);
  assert.match(formatAtlasDeadlineTime('2026-12-16T08:34:00.000Z', 'not-zone'), /8:34.*UTC/);
  assert.equal(formatAtlasDeadlineTime('bad', 'UTC'), '');
});
