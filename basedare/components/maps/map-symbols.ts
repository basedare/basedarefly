import type { AdventureSpriteKind } from '../../lib/map-adventure-policy';
import { resolveMapRelicSignal, type MapRelicSignalKind } from '../../lib/map-relic-system';

export const MAP_PLACE_LABELS = {
  cafe: 'Cafés & food',
  beer: 'Bars & nightlife',
  wine: 'Cocktail bars',
  surf: 'Surf places on land',
  rental: 'Rentals & lessons',
  fitness: 'Fitness & sport',
  wellness: 'Wellness',
  palm: 'Outdoors & docks',
  gathering: 'Stays & gatherings',
  rumor: 'Local posts & other places',
  flag: 'Standalone dare',
} as const satisfies Record<AdventureSpriteKind, string>;

export const BOAT_CREW_SPRITE = '/assets/map/graffiti-v1/banca-boat.webp';

export const MAP_RELIC_GLYPH = {
  spark: '✦',
  dare: 'ϟ',
  crew: '••',
  event: '▦',
  update: '',
  none: '',
} as const satisfies Record<MapRelicSignalKind, string>;

const blankSignal = {
  selected: false, challengeLiveCount: 0, communitySparkLive: false, liveTonight: false, approvedCount: 0,
};

export const MAP_BADGE_EXAMPLES = [
  { name: 'Free challenge', detail: 'No cash reward.', ...resolveMapRelicSignal({ ...blankSignal, challengeLiveCount: 1, communitySparkLive: true }) },
  { name: 'Crew or plan', detail: 'Someone is making a plan.', ...resolveMapRelicSignal({ ...blankSignal, localSignalLabel: 'MEET' }) },
  { name: 'Tonight', detail: 'Listed for this evening.', ...resolveMapRelicSignal({ ...blankSignal, liveTonight: true }) },
  { name: 'Recent update', detail: 'A verified visit or contribution.', ...resolveMapRelicSignal({ ...blankSignal, approvedCount: 1 }) },
  { name: 'Paid dare', detail: 'A reward applies only when the dare is funded and open.', ...resolveMapRelicSignal({ ...blankSignal, challengeLiveCount: 1 }) },
] as const;
