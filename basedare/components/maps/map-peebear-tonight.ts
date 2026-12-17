import { formatRecommendationTime } from '../../lib/recommendation-policy';
import { rankTonightActivities } from '../../lib/tonight-recommendations';
import { isValidTimeZone } from '../../lib/tonight';
import { getSiargaoNightGuide, SIARGAO_TIME_ZONE } from '../../lib/siargao-nightlife';
import { isCurrentSiargaoSurfModel, type SiargaoSurfSignal } from '../../lib/siargao-surf-signal';
import { CLOUD_9_TIDE_SOURCE, getManilaDateKey } from '../../lib/siargao-tide-signal';
import type { MapCompassReading } from '../../lib/map-compass';
import type { TonightSnapshot } from './useTonightActivity';

export type PeeBearBriefing = readonly [string, string, string, string, string];

type BriefingContext = {
  snapshot: TonightSnapshot | null;
  now: Date;
  timeZone?: string;
  compass: MapCompassReading | null;
  siargao: boolean;
  areaLabel: string;
  surfSignal: SiargaoSurfSignal | null;
  loading: boolean;
};

function shortTitle(value: string, limit = 48) {
  const words = value.replace(/\s+/g, ' ').trim();
  const chars = Array.from(words);
  return chars.length > limit ? chars.slice(0, limit - 1).join('').trimEnd() + '…' : words;
}

function compactTime(value: string, zone?: string) {
  return formatRecommendationTime(value, zone).replace(/:00(?=\s[AP]M(?:\s|$))/, '');
}

function surfReport(signal: SiargaoSurfSignal | null, siargao: boolean, now: Date) {
  if (!siargao) return 'The surf and tide feed currently covers Siargao only.';
  if (!signal || !isCurrentSiargaoSurfModel(signal.modelTime, now)) return 'No current Siargao surf or tide report is available.';

  const height = signal.model?.swellHeightM;
  const period = signal.model?.swellPeriodSeconds;
  if (!Number.isFinite(height) || height < 0 || height > 25 ||
      !Number.isFinite(period) || period <= 0 || period > 40)
    return 'No current Siargao surf or tide report is available.';

  const stamp = compactTime(signal.modelTime, SIARGAO_TIME_ZONE);
  const model = 'Offshore model ' + stamp + ': ' + Number(height.toFixed(1)) + ' m at ' + Math.round(period) + 's.';
  const tide = signal.tide;
  const low = Date.parse(tide?.lowTime ?? '');
  const high = Date.parse(tide?.highTime ?? '');
  const day = getManilaDateKey(now);
  if (!tide || tide.station !== CLOUD_9_TIDE_SOURCE.station || tide.date !== day ||
      !Number.isFinite(low) || !Number.isFinite(high) || low >= high ||
      getManilaDateKey(new Date(low)) !== day || getManilaDateKey(new Date(high)) !== day)
    return model + ' Tide unavailable.';

  // This station feed returns two selected predictions, not a full tide curve.
  // Do not call either one "next" or infer the current tide or safe conditions.
  return model + ' Barrio predicted low ' + compactTime(tide.lowTime, SIARGAO_TIME_ZONE) +
    ', high ' + compactTime(tide.highTime, SIARGAO_TIME_ZONE) + '.';
}

/** Five brief facts from feeds the map already loaded. No new requests or advice. */
export function buildPeeBearBriefing({ snapshot, now, timeZone, compass, siargao, areaLabel, surfSignal, loading }: BriefingContext): PeeBearBriefing {
  // The hook only supplies a fresh snapshot for this center. Also enforce the
  // local cutoff, since a refresh can straddle the end of the Tonight window.
  const current = snapshot && Date.parse(snapshot.window.endUtc) > now.getTime() ? snapshot : null;
  const zone = timeZone ?? current?.window.tz;
  const destinationZone = zone && isValidTimeZone(zone) ? zone : undefined;
  const ranked = current ? rankTonightActivities(
    current.activities.filter(item => item.type === 'meetup' && item.visibility === 'public' && item.title.trim()),
    { now, window: 'tonight', timeZone: destinationZone }
  ) : [];
  const scheduled = ranked[0]?.item;
  let tonight: string;
  if (scheduled?.startsAt) {
    const when = new Intl.DateTimeFormat('en', { timeZone: destinationZone ?? 'UTC', weekday: 'short' })
      .format(new Date(scheduled.startsAt)) + ' ' + compactTime(scheduled.startsAt, destinationZone);
    tonight = 'Published meetup: ' + shortTitle(scheduled.title, 42) + ' · ' + when + '.';
  } else if (compass?.item && !compass.muted) {
    const { title, venueName } = compass.item;
    tonight = shortTitle(title, 30) + ' at ' + shortTitle(venueName, 23) + '. ' + compass.copy + '.';
  } else if (siargao) {
    const guide = getSiargaoNightGuide(now);
    tonight = 'Usual ' + guide.weekday + ' in Siargao: ' + guide.headline + '. Not confirmed.';
  } else if (loading) tonight = 'Tonight’s plans for this map area are still loading.';
  else tonight = current ? 'No published meetups for tonight in this map area.' : 'No Tonight schedule is available for this map area.';

  const label = shortTitle(areaLabel, 34);
  const area = label && label !== 'Selected map area'
    ? 'You’re viewing ' + label + '. Plans follow this map view.'
    : 'Plans follow the area shown on the map.';
  const radius = current?.center.radiusKm;
  const count = ranked.length;
  const inventory = count > 0 && radius && Number.isFinite(radius) && radius > 0
    ? count + ' public ' + (count === 1 ? 'meetup listed' : 'meetups listed') + ' within ' + radius + ' km of this map view.'
    : 'List shows a searchable view of places on the map.';
  return [
    surfReport(surfSignal, siargao, now),
    tonight,
    area,
    inventory,
    'Numbered pins group nearby places; the Map key explains the symbols.',
  ];
}
