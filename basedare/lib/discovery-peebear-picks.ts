import { z } from 'zod';
import { adventureHref } from './adventure-progress';
import {
  SIARGAO_ACTIVITY_AREA,
  suggestionsForArea,
  type ActivityArea,
  type ActivitySuggestion,
} from './home-activities';
import { inSiargaoChallengeArea } from './siargao-challenge';

export const peeBearPickContextSchema = z.object({
  mood: z.enum(['any', 'create', 'explore', 'unwind']),
  company: z.enum(['solo', 'together']),
  maxMinutes: z.union([z.literal(10), z.literal(15), z.literal(30), z.literal(60), z.literal(120)]),
  budget: z.literal('free'),
  after: z.string().max(64).regex(/^[a-z0-9][a-z0-9-]*$/).optional(),
}).strict();

export type PeeBearPickContext = z.infer<typeof peeBearPickContextSchema>;

export type PeeBearPick = {
  id: string;
  title: string;
  summary: string;
  minutes: number;
  pricePhp: 0;
  requiresCompanion: boolean;
  href: string;
  reason: string;
};

export type PeeBearPickResult = {
  contract: 'basedare.peebear-pick-v1';
  asOf: string;
  kind: 'SELF_GUIDED_FREE';
  pick: PeeBearPick | null;
  hasAnother: boolean;
  note: string;
};

/** No unverified venue facts, free text or raw viewer coordinates go into a pick link. */
function coarseBrowsingArea(selected: ActivityArea): ActivityArea {
  if (inSiargaoChallengeArea(selected)) return { ...SIARGAO_ACTIVITY_AREA };
  return {
    lat: Math.round(selected.lat * 100) / 100,
    lng: Math.round(selected.lng * 100) / 100,
    label: 'Selected map area',
    timeZone: selected.timeZone,
  };
}

function explain(activity: ActivitySuggestion, context: PeeBearPickContext) {
  const why = [
    context.mood === 'create' ? 'Make something' :
      context.mood === 'explore' ? 'Explore at your own pace' :
      context.mood === 'unwind' ? 'Take a breather' : 'Try a self-guided idea',
    `${activity.minutes} min`,
    'Free',
  ];
  if (activity.requiresCompanion) why.push('Bring a willing friend');
  return why.join(' · ');
}

/**
 * Local, no side effects. Filter the existing curated catalogue first using
 * current area/daypart and volunteered constraints. Rotate with the previous
 * visible ID only; reset is a request without that ID.
 */
export function buildPeeBearPick(
  selected: ActivityArea,
  context: PeeBearPickContext,
  now: Date,
): PeeBearPickResult {
  const area = coarseBrowsingArea(selected);
  const candidates = suggestionsForArea(area, now).filter((item) =>
    item.minutes <= context.maxMinutes &&
    (context.mood === 'any' || item.moods.includes(context.mood)) &&
    (context.company === 'together' || !item.requiresCompanion)
  );
  // Two authored defaults make the “create” choice tangible; other eligible
  // options keep the original rotated catalogue order. No popularity override.
  const priority = (item: ActivitySuggestion) =>
    context.company === 'together' && item.requiresCompanion ? 10 :
      context.mood === 'create' && item.id === 'zero-peso-blockbuster' ? 2 :
      context.mood === 'create' && item.id === 'coconut-ceo' ? 1 : 0;
  candidates.sort((a, b) => priority(b) - priority(a));
  const previous = candidates.findIndex((item) => item.id === context.after);
  const item = candidates.length ? candidates[(previous + 1) % candidates.length] : null;
  return {
    contract: 'basedare.peebear-pick-v1',
    kind: 'SELF_GUIDED_FREE',
    asOf: now.toISOString(),
    pick: item ? {
      id: item.id,
      title: item.title,
      summary: item.summary,
      minutes: item.minutes,
      pricePhp: 0,
      requiresCompanion: Boolean(item.requiresCompanion),
      href: adventureHref(item.id, undefined, area, { minutes: context.maxMinutes, mood: context.mood }),
      reason: explain(item, context),
    } : null,
    hasAnother: candidates.length > 1,
    note: item ? 'Self-guided. Film or share only if you want. No reward or host is promised.' :
      'Nothing fits those choices just now. Try more time or a different mood.',
  };
}
