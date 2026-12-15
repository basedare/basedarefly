import { adventureHref } from '../../lib/adventure-progress';
import { ACTIVITY_SUGGESTIONS, SIARGAO_ACTIVITY_AREA, type ActivityArea, type AdventurePreferences } from '../../lib/home-activities';
import { inSiargaoChallengeArea } from '../../lib/siargao-challenge';

export type MapPickChoices = { mood: AdventurePreferences['mood']; maxMinutes: AdventurePreferences['minutes']; company: 'solo' | 'together' };
type RequestArea = { lat: number; lng: number; radiusKm: 25; areaLabel: string; timeZone?: string };

export type MapPeeBearPick = {
  id: string;
  title: string;
  summary: string;
  minutes: number;
  href: string;
  reason: string;
};

const publishedIdeas = new Set(ACTIVITY_SUGGESTIONS.map(idea => idea.id));
const boundedKey = /^[a-z0-9][a-z0-9-]{0,63}$/;
const localOrigin = 'https://basedare.invalid';
const boundedText = (text: unknown, limit: number): text is string =>
  typeof text === 'string' && text.trim().length > 0 && text.length <= limit;

/** Accept only a map area; discard arbitrary labels and round to a ~5 km grid before any request. */
export function coarsePeeBearRequestArea(area: ActivityArea): RequestArea | null {
  const { lat, lng } = area;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 85.051129 || Math.abs(lng) > 180) return null;
  if (inSiargaoChallengeArea(area)) return {
    lat: SIARGAO_ACTIVITY_AREA.lat,
    lng: SIARGAO_ACTIVITY_AREA.lng,
    radiusKm: 25,
    areaLabel: SIARGAO_ACTIVITY_AREA.label,
    timeZone: SIARGAO_ACTIVITY_AREA.timeZone,
  };
  const coarse: RequestArea = { lat: Math.round(lat * 20) / 20, lng: Math.round(lng * 20) / 20, radiusKm: 25, areaLabel: 'Selected map area' };
  if (area.timeZone && area.timeZone.length <= 80) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: area.timeZone });
      coarse.timeZone = area.timeZone;
    } catch {
      // A stale or unrecognised time zone must not break the optional pick.
    }
  }
  return coarse;
}

export function buildMapPeeBearRequest(area: RequestArea, choices: MapPickChoices, after?: string) {
  return {
    ...area,
    pick: { mood: choices.mood, maxMinutes: choices.maxMinutes, company: choices.company, budget: 'free' as const, ...(after && boundedKey.test(after) ? { after } : {}) },
  };
}

export function readMapPeeBearPick(
  response: unknown,
  area: RequestArea,
  choices: MapPickChoices,
): { pick: MapPeeBearPick | null; hasAnother: boolean } | null {
  if (!response || typeof response !== 'object' || !('success' in response) || response.success !== true || !('data' in response) || !response.data || typeof response.data !== 'object') return null;
  const data = response.data as Record<string, unknown>;
  if (data.contract !== 'basedare.peebear-pick-v1' || data.kind !== 'SELF_GUIDED_FREE' || typeof data.hasAnother !== 'boolean') return null;
  if (data.pick === null) return { pick: null, hasAnother: false };
  if (!data.pick || typeof data.pick !== 'object') return null;
  const pick = data.pick as Record<string, unknown>;
  const { id, title, summary, minutes, pricePhp, requiresCompanion, href, reason } = pick;
  if (typeof id !== 'string' || !publishedIdeas.has(id) || !boundedKey.test(id) ||
      !boundedText(title, 150) || !boundedText(summary, 700) || !boundedText(reason, 200) ||
      typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes <= 0 || minutes > choices.maxMinutes ||
      pricePhp !== 0 || typeof requiresCompanion !== 'boolean' || (requiresCompanion && choices.company === 'solo') ||
      !boundedText(href, 500) || !href.startsWith('/') || href.startsWith('//') || href.includes('\\')) return null;
  const serverLink = new URL(href, localOrigin);
  if (serverLink.origin !== localOrigin || serverLink.pathname !== adventureHref(id)) return null;
  // Use our known route and the coarse request area, not an arbitrary response query.
  const localLink = new URL(adventureHref(id, undefined, { lat: area.lat, lng: area.lng, label: area.areaLabel, timeZone: area.timeZone }, {
    mood: choices.mood, minutes: choices.maxMinutes,
  }), localOrigin);
  localLink.searchParams.set('from', 'map');
  return { pick: { id, title, summary, minutes, href: localLink.pathname + localLink.search, reason }, hasAnother: data.hasAnother };
}
