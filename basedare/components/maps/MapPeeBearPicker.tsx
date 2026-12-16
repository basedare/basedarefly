'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronDown, Sparkles } from 'lucide-react';
import { ADVENTURE_MOODS, ADVENTURE_TIME_OPTIONS, type ActivityArea } from '@/lib/home-activities';
import { buildMapPeeBearRequest, coarsePeeBearRequestArea, readMapPeeBearPick, type MapPickChoices } from './map-peebear-pick';

const INITIAL: MapPickChoices = { mood: 'create', maxMinutes: 15, company: 'solo' };
const TIMEOUT_MS = 5000;
type Result = NonNullable<ReturnType<typeof readMapPeeBearPick>>;
type PickState = { areaKey: string; phase: 'loading' | 'ready' | 'unavailable'; result: Result | null };

type PickerProps = { area: ActivityArea; onPick?: () => void };

function PickFields({ area, onPick }: PickerProps) {
  const coarseArea = coarsePeeBearRequestArea(area);
  const areaKey = JSON.stringify(coarseArea);
  const [choices, setChoices] = useState<MapPickChoices>(INITIAL);
  const [responseState, setResponseState] = useState<PickState | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const displayed = responseState?.areaKey === areaKey ? responseState : null;
  const result = displayed?.result;
  const loading = displayed?.phase === 'loading';

  useEffect(() => () => {
    const pending = requestRef.current;
    requestRef.current = null;
    pending?.abort();
  }, [areaKey]);

  const cancel = () => {
    const pending = requestRef.current;
    requestRef.current = null;
    pending?.abort();
  };
  const setChoice = (next: MapPickChoices) => {
    cancel();
    setResponseState(null);
    setChoices(next);
  };
  const choose = async (after?: string) => {
    if (!coarseArea) return;
    cancel();
    const previous = after ? result ?? null : null;
    const controller = new AbortController();
    requestRef.current = controller;
    setResponseState({ areaKey, phase: 'loading', result: previous });
    const timer = window.setTimeout(() => {
      if (requestRef.current !== controller) return;
      requestRef.current = null;
      controller.abort();
      setResponseState({ areaKey, phase: 'unavailable', result: previous });
    }, TIMEOUT_MS);
    try {
      const request = await fetch('/api/discovery', {
        method: 'POST',
        mode: 'same-origin',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildMapPeeBearRequest(coarseArea, choices, after)),
        signal: controller.signal,
      });
      const answer = request.ok ? readMapPeeBearPick(await request.json(), coarseArea, choices) : null;
      if (requestRef.current !== controller) return;
      if (answer?.pick) onPick?.();
      setResponseState({ areaKey, phase: answer ? 'ready' : 'unavailable', result: answer ?? previous });
    } catch {
      if (requestRef.current === controller) {
        setResponseState({ areaKey, phase: 'unavailable', result: previous });
      }
    } finally {
      window.clearTimeout(timer);
      if (requestRef.current === controller) requestRef.current = null;
    }
  };
  const reset = () => {
    cancel();
    setResponseState(null);
    setChoices(INITIAL);
  };
  const selectClass = 'mt-1 block min-h-11 w-full rounded-xl border border-white/15 bg-[#141223] px-2 text-base font-semibold text-white';
  return (
    <div className="border-t border-violet-100/10 px-3 pb-3 pt-2">
      <p className="mb-2 text-xs leading-5 text-[#cbc0df]">Uses this map area and your choices. No exact location, account, or payment needed.</p>
      <form aria-label="PeeBear pick preferences" className="grid grid-cols-2 gap-2 sm:grid-cols-3" onSubmit={event => { event.preventDefault(); if (!loading) void choose(); }}>
        <label className="col-span-2 text-xs font-semibold text-[#e5d9f5] sm:col-span-1">Mood
          <select className={selectClass} value={choices.mood}
            onChange={event => {
              const mood = ADVENTURE_MOODS.find(item => item.id === event.target.value)?.id;
              if (mood) setChoice({ ...choices, mood });
            }}>
            {ADVENTURE_MOODS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-[#e5d9f5]">Time
          <select className={selectClass} value={choices.maxMinutes}
            onChange={event => {
              const maxMinutes = ADVENTURE_TIME_OPTIONS.find(item => String(item) === event.target.value);
              if (maxMinutes) setChoice({ ...choices, maxMinutes });
            }}>
            {ADVENTURE_TIME_OPTIONS.map(minutes => <option key={minutes} value={minutes}>{minutes} min</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-[#e5d9f5]">Company
          <select className={selectClass} value={choices.company}
            onChange={event => setChoice({ ...choices, company: event.target.value === 'together' ? 'together' : 'solo' })}>
            <option value="solo">Solo</option>
            <option value="together">Together</option>
          </select>
        </label>
        <div className="col-span-full flex flex-wrap items-center gap-2 pt-1">
          <button disabled={loading || !coarseArea} type="submit" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#e8c36c] bg-[#f9df95] px-3 text-sm font-black text-[#22170b] disabled:opacity-65">
            <Sparkles size={15} aria-hidden="true" /> Pick a free idea
          </button>
          {displayed || choices !== INITIAL ? <button type="button" className="min-h-11 rounded-xl px-3 text-sm font-semibold text-[#ded1f4]" onClick={reset}>Reset pick</button> : null}
        </div>
      </form>
      <div role="status" aria-live="polite" className="text-xs leading-5 text-[#e0d4f1]">
        {loading ? <p className="mt-2">Finding one idea…</p> : displayed?.phase === 'unavailable' ? (
          <p className="mt-2">PeeBear couldn’t make a pick. You can still browse the free ideas below.</p>
        ) : displayed?.phase === 'ready' && !result?.pick ? (
          <p className="mt-2">Nothing fits those choices right now. Try more time or browse the ideas below.</p>
        ) : displayed?.phase === 'ready' && result?.pick ? <p className="sr-only">Suggested idea: {result.pick.title}.</p> : null}
      </div>
      {result?.pick ? (
        <article className="mt-2 rounded-2xl border border-violet-100/20 bg-[#221934] p-3" aria-label="PeeBear’s suggested idea">
          <p className="text-xs font-bold text-[#fbe29a]">Free · {result.pick.minutes} min · Self-guided</p>
          <h3 className="mt-1 text-base font-black text-white">{result.pick.title}</h3>
          <p className="mt-1 text-sm leading-5 text-[#e4dbf1]">{result.pick.summary}</p>
          <p className="mt-2 text-xs leading-5 text-[#e1caed]"><strong>Why this fits:</strong> {result.pick.reason}</p>
          <p className="text-xs leading-5 text-[#c7b9d7]">Filming is optional. There’s no host or cash reward.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link href={result.pick.href} prefetch={false} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-violet-100/30 px-3 text-sm font-black text-white">
              Open idea <ArrowRight size={15} aria-hidden="true" />
            </Link>
            {result.hasAnother ? <button type="button" disabled={loading} onClick={() => void choose(result.pick?.id)}
              className="min-h-11 rounded-xl px-3 text-sm font-bold text-[#e7d6f9] disabled:opacity-65">Another idea</button> : null}
          </div>
        </article>
      ) : null}
    </div>
  );
}

export default function MapPeeBearPicker({ area, onPick }: PickerProps) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  return (
    <section className="mb-3 rounded-2xl border border-violet-100/20 bg-[#161126]">
      <button type="button" aria-expanded={expanded} aria-controls={expanded ? panelId : undefined}
        onClick={() => setExpanded(!expanded)}
        className="flex min-h-11 w-full items-center justify-between gap-3 px-3 text-left text-sm font-black text-[#f3e9ff]">
        <span className="flex items-center gap-2"><Sparkles size={16} aria-hidden="true" /> Let PeeBear pick</span>
        <ChevronDown size={16} aria-hidden="true" className={expanded ? 'rotate-180' : undefined} />
      </button>
      {expanded ? <div id={panelId}><PickFields area={area} onPick={onPick} /></div> : null}
    </section>
  );
}
