import { formatRecommendationTime } from '../../lib/recommendation-policy';
import { rankTonightActivities } from '../../lib/tonight-recommendations';
import { isValidTimeZone } from '../../lib/tonight';
import { getSiargaoNightGuide } from '../../lib/siargao-nightlife';
import type { MapCompassReading } from '../../lib/map-compass';
import type { TonightSnapshot } from './useTonightActivity';

type SuggestionContext = {
  snapshot: TonightSnapshot | null;
  now: Date;
  timeZone?: string;
  compass: MapCompassReading | null;
  siargao: boolean;
  freeIdea?: { title: string; minutes: number };
  loading: boolean;
};

function shortTitle(value: string, limit = 48) {
  const words = value.replace(/\s+/g, ' ').trim();
  const chars = Array.from(words);
  return chars.length > limit ? chars.slice(0, limit - 1).join('').trimEnd() + '…' : words;
}

/** One line from the map's current public results. This never makes a request. */
export function mapPeeBearSuggestion({ snapshot, now, timeZone, compass, siargao, freeIdea, loading }: SuggestionContext) {
  // The caller supplies only a recently refreshed snapshot for the map's center.
  // Do not use a prior night's data even if that request completed recently.
  const current = snapshot && Date.parse(snapshot.window.endUtc) > now.getTime() ? snapshot : null;
  const zone = timeZone ?? current?.window.tz;
  const destinationZone = zone && isValidTimeZone(zone) ? zone : undefined;
  const scheduled = current && rankTonightActivities(
    current.activities.filter(item => item.type === 'meetup' && item.visibility === 'public' && item.title.trim()),
    { now, window: 'tonight', timeZone: destinationZone }
  )[0]?.item;

  if (scheduled?.startsAt) {
    const weekday = new Intl.DateTimeFormat('en', { timeZone: destinationZone ?? 'UTC', weekday: 'short' })
      .format(new Date(scheduled.startsAt));
    const time = formatRecommendationTime(scheduled.startsAt, destinationZone);
    return `Published meetup: ${shortTitle(scheduled.title)} · ${weekday} ${time}. Check with the host.`;
  }

  // Compass already excludes stale or unsourced schedules.
  if (compass?.item && !compass.muted) {
    const { title, venueName } = compass.item;
    return `${shortTitle(title)} at ${shortTitle(venueName, 28)}. ${compass.copy}. Check before going.`;
  }
  if (siargao) {
    const guide = getSiargaoNightGuide(now);
    return `Usual ${guide.weekday} in Siargao: ${guide.headline}. Not confirmed.`;
  }
  if (freeIdea) return `Free idea: ${shortTitle(freeIdea.title)}. ${freeIdea.minutes} minutes, self-guided.`;
  if (loading) return 'I’m checking for published plans in this map area.';
  return current ? 'No published meetups for tonight in this map area.' : 'I don’t have a schedule for this map area yet.';
}
