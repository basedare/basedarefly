'use client';

import { CHAOS_QUESTS } from '@/lib/chaos-quests';
import { useState } from 'react';
import { Content, Overlay } from '@radix-ui/react-dialog';
import Image from 'next/image';
import { X } from 'lucide-react';
import { Dialog, DialogClose, DialogDescription, DialogPortal, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import AdventureCard from '@/components/adventures/AdventureCard';
import AdventurePreferenceControls from '@/components/adventures/AdventurePreferenceControls';
import { DEFAULT_ADVENTURE_PREFERENCES, matchingAdventureSuggestions, type ActivityArea } from '@/lib/home-activities';
import { adventureHref } from '@/lib/adventure-progress';
import MapPeeBear, { type MapCompanion } from './MapPeeBear';
import MapPeeBearPicker from './MapPeeBearPicker';

/** Anywhere prompts are browsed here, never attached to invented map pins. */
export default function MapFreeAdventures({ area, now, companion }: { area: ActivityArea; now: Date; companion?: MapCompanion }) {
  const [ideasOpen, setIdeasOpen] = useState(false);
  const [freePick, setFreePick] = useState(0);
  const [preferences, setPreferences] = useState(DEFAULT_ADVENTURE_PREFERENCES);
  const [chaosOnly, setChaosOnly] = useState(true);
  const eligible = matchingAdventureSuggestions(area, now, preferences);
  const matches = chaosOnly ? CHAOS_QUESTS.filter((item) => eligible.some((match) => match.id === item.id)) : eligible;
  return <Dialog onOpenChange={setIdeasOpen}>
    {companion && <MapPeeBear {...companion} ideasOpen={ideasOpen} freePick={freePick} />}
    <DialogTrigger asChild>
      <button type="button" className="atlas-idea-button">
        <Image className="atlas-idea-bear" src="/assets/peebear-head.webp" alt="" width={32} height={25} unoptimized />
        Free Ideas
      </button>
    </DialogTrigger>
    <DialogPortal>
      <Overlay className="atlas-free-ideas-backdrop" />
      <Content className="atlas-free-ideas-sheet flex flex-col gap-4 overflow-hidden rounded-3xl border border-white/15 bg-[#0b0b14] p-4 text-white sm:p-6">
        <div className="shrink-0 pr-10"><DialogTitle className="text-2xl font-black">A little chaos. Zero cost.</DialogTitle><DialogDescription className="mt-2 text-sm leading-6 text-white/65">Pick a free adventure. No account, upload or public post needed.</DialogDescription></div>
        <div className="min-h-0 overflow-y-auto overscroll-contain pb-3">
          <MapPeeBearPicker area={area} onPick={() => setFreePick(count => count + 1)} />
          <div className="flex flex-wrap gap-2" aria-label="Adventure collection">{[{ label: 'Chaos Quests', chaos: true }, { label: 'All free adventures', chaos: false }].map((tab) => <button key={tab.label} type="button" aria-pressed={chaosOnly === tab.chaos} onClick={() => setChaosOnly(tab.chaos)} className={`min-h-11 rounded-full border px-4 text-sm font-bold ${chaosOnly === tab.chaos ? 'border-amber-200/40 bg-amber-200/10 text-amber-100' : 'border-white/15 text-white/65'}`}>{tab.label}</button>)}</div>
          <details className="my-3 rounded-xl border border-white/10 px-3"><summary className="min-h-11 cursor-pointer py-3 text-sm font-bold text-white/75">Adjust time & mood</summary><AdventurePreferenceControls value={preferences} onChange={setPreferences} /></details>
          <p className="mb-3 text-sm leading-6 text-white/60">{chaosOnly ? 'Play anywhere suitable. Choose a safe spot; these aren’t scheduled events.' : `Exploring ${area.label}. These are self-guided ideas, with no host or cash reward.`}</p>
          {matches.length ? <div className="grid gap-4 sm:grid-cols-2">{matches.map((activity) => <AdventureCard key={activity.id} activity={activity} href={`${adventureHref(activity.id, undefined, area, preferences)}${adventureHref(activity.id, undefined, area, preferences).includes('?') ? '&' : '?'}from=map`} />)}</div> : <p role="status" className="bd-well p-4 text-sm leading-6">Nothing fits these choices. Try more time or another mood.</p>}
        </div>
        <DialogClose type="button" className="atlas-free-ideas-close" aria-label="Close Free Ideas">
          <X size={18} aria-hidden="true" />
        </DialogClose>
      </Content>
    </DialogPortal>
  </Dialog>;
}
