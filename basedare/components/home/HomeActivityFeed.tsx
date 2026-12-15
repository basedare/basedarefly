'use client';
import { ACTIVITY_TYPE_LABELS } from '@/lib/product-copy';

import AdventureCover from '@/components/adventures/AdventureCover';
import AdventurePreferenceControls from '@/components/adventures/AdventurePreferenceControls';
import FeaturedSiargaoChallenge from '@/components/adventures/FeaturedSiargaoChallenge';
import SharedAdventures from '@/components/adventures/SharedAdventures';
import Link from '@/components/DiscoveryLink';
import { useDiscovery } from '@/components/DiscoveryProvider';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, LocateFixed, MapPin, RefreshCw, Sparkles } from 'lucide-react';
import { useGeolocation } from '@/hooks/useGeolocation';
import { trackClientEvent } from '@/lib/analytics';
import type { LivePlanSnapshot } from '@/lib/live-plans';
import { ACTIVITY_SUGGESTIONS, SIARGAO_ACTIVITY_AREA, homePlanTime, DEFAULT_ADVENTURE_PREFERENCES, matchingAdventureSuggestions, visibleHomePlans, visibleHomePosts, type ActivityArea, type ActivityFilter, type HomeLocalPost } from '@/lib/home-activities';
import { useAdventureProgress } from '@/hooks/useAdventureProgress';
import { activeAdventure, adventureHref } from '@/lib/adventure-progress';
import '@/components/PremiumBentoGrid.css';
import ActivityRail from './ActivityRail';
import { PARTICIPATION_FILTERS } from '@/lib/participation-filter';
import { formatPhp, formatUsdc } from '@/lib/basecash-shared';
import { selectLocalPaidDares, type DareLoopCategory } from '@/lib/dare-loop-presentation';
import type { HomeDareAvailabilityResult } from './HomeDareAvailability';

const OPEN_KEY = 'basedare:home-activity-open:v1';
const cardClass = 'flex min-w-0 flex-col rounded-[1.55rem] border border-white/10 bg-[linear-gradient(145deg,rgba(36,26,59,0.8),rgba(6,7,14,0.98))] p-5 shadow-[0_12px_28px_rgba(0,0,0,0.3),inset_0_1px_0_rgba(255,255,255,0.06)]';
const actionClass = 'bd-action mt-5';


function recordOpen(id: string, kind: string, planId?: string) {
  trackClientEvent('home_activity_opened', { activity_id: id, activity_kind: kind, plan_id: planId, plan_type: planId ? kind : undefined, source: 'home' });
  try { sessionStorage.setItem(OPEN_KEY, JSON.stringify({ id, at: Date.now() })); } catch { /* Optional attribution. */ }
}

export default function HomeActivityFeed({ availability, category }: { availability: HomeDareAvailabilityResult; category: 'ALL' | DareLoopCategory }) {
  const { area, ready: areaReady, updateArea } = useDiscovery();
  const setArea = useCallback((value: ActivityArea) => updateArea(value), [updateArea]);
  const filter = area.participation.toUpperCase() as ActivityFilter;
  const setFilter = (value: ActivityFilter) => updateArea({ participation: value.toLowerCase() as typeof area.participation });
  const [snapshot, setSnapshot] = useState<{ areaKey: string; data: LivePlanSnapshot } | null>(null);
  const [failed, setFailed] = useState(false);
  const [localPosts, setLocalPosts] = useState<{ areaKey: string; posts: HomeLocalPost[] } | null>(null);
  const [postsFailed, setPostsFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [now, setNow] = useState(() => new Date());
  const [rotation, setRotation] = useState(0);
  const [preferences, setPreferences] = useState(DEFAULT_ADVENTURE_PREFERENCES);
  const { progress } = useAdventureProgress();
  const { coordinates, requestLocation, loading: locating, error: locationError } = useGeolocation({ maximumAge: 0, cacheTimeMs: 0 });
  const requestedLocation = useRef(false);
  const [areaNotice, setAreaNotice] = useState('');
  const [showLocationError, setShowLocationError] = useState(false);
  const siargaoSelected = area.lat === SIARGAO_ACTIVITY_AREA.lat && area.lng === SIARGAO_ACTIVITY_AREA.lng;
  const areaKey = `${area.lat}:${area.lng}:${area.radiusKm}`;
  const data = snapshot?.areaKey === areaKey ? snapshot.data : null;
  const effectiveArea = { ...area, timeZone: area.timeZone ?? data?.window.tz };

  useEffect(() => {
    if (requestedLocation.current && coordinates && !locating && !locationError) {
      setArea({ lat: Math.round(coordinates.lat * 1000) / 1000, lng: Math.round(coordinates.lng * 1000) / 1000, label: 'Near my location' });
      requestedLocation.current = false;
      setAreaNotice('Showing activities near your location.');
    }
  }, [coordinates, locating, locationError, setArea]);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    setLoading(true);
    setFailed(false);
    setPostsFailed(false);
    let disposed = false;
    const query = new URLSearchParams({ lat: String(area.lat), lng: String(area.lng), radiusKm: String(area.radiusKm), horizonHours: '72', limit: '40' });
    const localQuery = new URLSearchParams({ lat: String(area.lat), lng: String(area.lng), radiusKm: String(area.radiusKm), limit: '8' });
    const get = async (url: string) => {
        const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
        const body = await response.json();
        if (!response.ok || !body.success) throw new Error('Feed unavailable');
        return body;
    };
    void Promise.allSettled([get(`/api/live-plans?${query}`), get(`/api/local-signals?${localQuery}`)])
      .then(([plans, posts]) => {
        if (disposed) return;
        if (plans.status === 'fulfilled' && Array.isArray(plans.value.data?.plans)) setSnapshot({ areaKey, data: plans.value.data });
        else { setFailed(true); setSnapshot(null); }
        if (posts.status === 'fulfilled' && Array.isArray(posts.value.data?.signals)) {
          setLocalPosts({ areaKey, posts: posts.value.data.signals });
          setPostsFailed(Boolean(posts.value.warning));
        } else { setPostsFailed(true); setLocalPosts(null); }
      })
      .finally(() => { window.clearTimeout(timeout); if (!disposed) setLoading(false); });
    return () => { disposed = true; window.clearTimeout(timeout); controller.abort(); };
  }, [area.lat, area.lng, area.radiusKm, areaKey, refresh]);

  useEffect(() => {
    const restore = () => {
      try {
        const opened = JSON.parse(sessionStorage.getItem(OPEN_KEY) ?? 'null');
        if (opened && typeof opened.id === 'string' && Number.isFinite(opened.at) && Date.now() - opened.at < 24 * 3600000) {
          trackClientEvent('home_activity_returned', { activity_id: opened.id, source: 'home' });
        }
        sessionStorage.removeItem(OPEN_KEY);
      } catch { /* Storage is optional; activities stay usable. */ }
    };
    const returnToPage = () => {
      if (document.visibilityState !== 'visible') return;
      restore(); setNow(new Date()); setRefresh((value) => value + 1);
    };
    restore();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') { setNow(new Date()); setRefresh((value) => value + 1); }
    }, 60000);
    document.addEventListener('visibilitychange', returnToPage);
    window.addEventListener('pageshow', returnToPage);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', returnToPage); window.removeEventListener('pageshow', returnToPage); };
  }, []);

  // Keep all the original local activities, but source paid cards from the
  // same funding/eligibility-checked inventory as the paid dare list.
  const live = visibleHomePlans(data?.plans ?? [], effectiveArea, now, filter).filter(plan => plan.type !== 'paid_dare').slice(0, 6);
  const funded = availability && availability !== 'unavailable' ? availability : null;
  const paidDares = funded && areaReady && (filter === 'ALL' || filter === 'EARN')
    ? selectLocalPaidDares(funded.dares, area, category, now.getTime()).slice(0, 6)
    : [];
  const posts = filter === 'ALL' || filter === 'MEET' ? visibleHomePosts(localPosts?.areaKey === areaKey ? localPosts.posts : [], now, area.radiusKm)
    .filter((post) => !live.some((plan) => plan.title.toLowerCase() === post.title.toLowerCase() && plan.place.venueSlug === post.venueSlug)) : [];
  const showIdeas = filter === 'ALL' || filter === 'PLAY';
  const matchingIdeas = matchingAdventureSuggestions(effectiveArea, now, preferences, rotation);
  const ideas = showIdeas ? matchingIdeas.slice(0, Math.max(3 - live.length - posts.length, 1)) : [];
  const active = activeAdventure(progress, now.getTime());
  const activeIdea = ACTIVITY_SUGGESTIONS.find((item) => item.id === active?.activityId);
  const mapHref = `/map?lat=${area.lat}&lng=${area.lng}&source=home-activity`;

  return <section className="mx-auto w-full max-w-[1400px]" aria-label="Find your next move">
    {activeIdea && active ? <div className="bd-card mb-5 border-yellow-200/20 p-5" aria-label="Your current adventure">
      <p className="text-xs font-bold text-yellow-100">Continue your adventure · {active.steps.length}/{activeIdea.steps.length} steps</p>
      <h3 className="mt-2 text-xl font-black text-white">{activeIdea.title}</h3>
      <p className="mt-2 text-sm leading-6 text-white/60">{active.area.label} · Pick up where you left off. This free adventure doesn’t earn money or verified points.</p>
      <Link className="bd-action bd-action--gold mt-4 !text-sm" href={adventureHref(active.activityId, active.placeSlug, active.area)} onClick={() => recordOpen(active.activityId, 'adventure_resume')}>Continue adventure <ArrowRight size={16} aria-hidden="true" /></Link>
    </div> : null}
    <div className="opal-area mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <div className="min-w-0 flex-1"><p className="flex items-center gap-1.5 text-sm font-bold text-cyan-100"><MapPin size={15} className="shrink-0" aria-hidden="true" />{area.label}</p><p className="mt-0.5 pl-5 text-xs text-white/60">Within {area.radiusKm} km</p></div>
      <Link href={mapHref} className="bd-action bd-action--cyan shrink-0 gap-2 !px-3 !text-xs"><MapPin size={15} aria-hidden="true" />Open map <ArrowRight size={13} aria-hidden="true" /></Link>
    </div>
    <div className="opal-location mb-3 flex flex-wrap gap-2 text-xs">
        <button type="button" aria-pressed={siargaoSelected} className={`premium-filter-chip home-area-button flex-1 rounded-xl gap-1.5 px-3 sm:flex-none ${siargaoSelected ? 'premium-filter-chip--active' : ''}`} onClick={() => {
          requestedLocation.current = false;
          setShowLocationError(false);
          setArea(SIARGAO_ACTIVITY_AREA);
          setAreaNotice('Showing General Luna, Siargao. Choose an activity type below.');
        }}>{siargaoSelected ? <Check size={15} /> : <MapPin size={15} />}{siargaoSelected ? 'Siargao selected' : 'Browse Siargao'}</button>
        <button type="button" className="premium-filter-chip home-area-button flex-1 rounded-xl gap-1.5 px-3 sm:flex-none" disabled={locating} onClick={() => {
          requestedLocation.current = true;
          setShowLocationError(true);
          setAreaNotice('');
          requestLocation();
        }}><LocateFixed size={15} />{locating ? 'Locating…' : 'Use my location'}</button>
    </div>
    {showLocationError && locationError ? <p role="status" className="mb-3 text-xs text-amber-100/70">{locationError} Still browsing {area.label}.</p> : null}
    {areaNotice ? <p role="status" className="mb-3 text-xs text-cyan-100/80">{areaNotice}</p> : null}
    <div className="mb-4 border-b border-white/10 pb-3">
      <div className="home-activity-filters grid w-full grid-cols-2 gap-1.5 sm:grid-cols-4" role="group" aria-label="Activity filters">
        {PARTICIPATION_FILTERS.map(({ id, label }) => {
          const value = id.toUpperCase() as ActivityFilter;
          return <button key={id} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={`premium-filter-chip rounded-xl px-2 font-bold md:px-4 ${filter === value ? 'premium-filter-chip--active text-yellow-200' : ''}`}>{id === 'earn' ? 'Paid dares' : label}</button>;
        })}
      </div>
    </div>
    {(filter === 'ALL' || filter === 'EARN') ? <section className="opal-paid mb-5" aria-label="Paid dares nearby">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2">
        <h3 className="text-lg font-black text-white">{category === 'ALL' ? 'Paid dares nearby' : `${category} dares nearby`}</h3>
        <Link href="/earn" className="min-h-11 content-center text-xs font-bold text-yellow-100">All paid dares →</Link>
      </div>
      {funded && paidDares.length > 0 ? <ActivityRail key={`paid:${category}:${paidDares.map(dare => dare.shortId).join(':')}`} count={paidDares.length}>
        {paidDares.map(dare => <article key={dare.shortId} className={cardClass}>
          <p className="text-2xl font-black text-[#f5c518]">≈ {formatPhp(dare.creatorPayout * funded.phpPerUsdc)}</p>
          <p className="mt-1 text-xs text-white/70">{formatUsdc(dare.creatorPayout)} after approval · {dare.remainingSlots} paid {dare.remainingSlots === 1 ? 'slot' : 'slots'}</p>
          <p className={`mt-3 text-[10px] font-black uppercase tracking-widest ${dare.category === 'CHAOS' ? 'text-purple-300' : 'text-yellow-200'}`}>{dare.category}{dare.isMystery ? ' · Mystery drop' : ''}</p>
          <h4 className="mt-2 text-xl font-black leading-tight text-white">{dare.title}</h4>
          <p className="mt-2 text-xs text-cyan-100/75">{dare.locationLabel}</p>
          <p className="mt-2 line-clamp-3 text-sm text-white/60">{dare.description}</p>
          <div className="mt-auto"><Link href={`/earn/${encodeURIComponent(dare.shortId)}`} onClick={() => recordOpen(dare.shortId, 'paid_dare')} className={`${actionClass} bd-action--gold w-full`}>Do this <ArrowRight size={14} aria-hidden="true" /></Link></div>
        </article>)}
      </ActivityRail> : <div className="opal-availability rounded-2xl border border-amber-200/10 bg-black/20 px-3 py-3">
        <div className="flex items-start gap-2.5"><Sparkles size={17} className="mt-0.5 shrink-0 text-amber-200" aria-hidden="true" /><div className="min-w-0"><p role="status" className="text-sm font-bold text-white/85">{availability === 'unavailable' ? 'Couldn’t check funded dares right now.' : !funded || !areaReady ? 'Checking paid dares…' : 'No funded dares here yet.'}</p>
        {funded && areaReady ? <p className="mt-1 text-xs leading-5 text-white/60">Check back for the next drop or explore the map.</p> : null}</div></div>
      </div>}
    </section> : null}
    {filter !== 'EARN' ? failed ? <p role="status" className="mb-4 text-xs text-amber-100/70">Live activities couldn’t refresh. <button className="min-h-11 underline" onClick={() => setRefresh((v) => v + 1)}>Try again</button></p>
      : loading ? <p role="status" className="mb-4 text-xs text-white/50">Checking local activities…</p> : null : null}
    {(filter === 'ALL' || filter === 'MEET') && postsFailed ? <p className="mb-3 text-xs text-white/50">Community updates couldn’t refresh. Any published schedule below still needs checking with the venue.</p> : null}
    {!loading && !failed && !live.length && !posts.length && filter === 'MEET' ? <p className="mb-4 text-sm text-white/60">No published group plans in this area right now. <Link href="/adventures" className="ml-2 underline text-cyan-100">Try a free activity instead →</Link></p> : null}
    {showIdeas ? <div className="mb-4 mt-6">
      {!active && areaReady ? <FeaturedSiargaoChallenge area={effectiveArea} now={now} /> : null}
      <h3 className="mb-2 text-lg font-black text-white">Free adventures to try</h3>
      <details className="mb-2">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-bold text-cyan-100">Adjust time and mood</summary>
        <AdventurePreferenceControls value={preferences} onChange={(next) => {
          setPreferences(next); setRotation(0);
          trackClientEvent('adventure_preferences_changed', { ...next, source: 'home' });
        }} />
      </details>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="flex items-center gap-2 text-xs leading-5 text-white/55"><Sparkles size={14} className="shrink-0" aria-hidden="true" />{ideas.length ? 'Ideas for your time and mood · allow extra time to get there' : 'No ideas fit right now. Try another mood or a little more time.'}</p>
        {matchingIdeas.length > ideas.length ? <button className="inline-flex min-h-11 items-center gap-2 text-xs font-bold text-white/70" onClick={() => setRotation((v) => v + 1)}><RefreshCw size={13} aria-hidden="true" />Give me another idea</button> : null}
      </div>
      <p className="mt-1 text-xs text-white/45">Try these free ideas at your own pace, with no host or cash reward. Joining a published plan? Check its time and details below.</p>
    </div> : null}
    {live.length + posts.length + ideas.length > 0 ? <ActivityRail key={[filter, ...live.map((p) => p.id), ...posts.map((p) => p.id), ...ideas.map((p) => p.id)].join(':')} count={live.length + posts.length + ideas.length}>{live.map((plan) => <article key={plan.id} className={cardClass}>
      <p className="text-[10px] font-black uppercase tracking-widest text-yellow-100/80">{ACTIVITY_TYPE_LABELS[plan.type]}</p>
      <h4 className="mt-3 text-xl font-black leading-tight text-white">{plan.title}</h4>
      <p className="mt-3 text-xs text-cyan-100/75">{plan.place.label}</p>
      <p className="mt-2 text-xs text-white/60">{homePlanTime(plan, now, effectiveArea.timeZone)}</p>
      {plan.summary ? <p className="mt-3 line-clamp-3 text-sm text-white/60">{plan.summary}</p> : null}
      <p className="mt-3 text-[11px] text-white/45">{plan.trust.sourceLabel || plan.trust.label}</p>
      <div className="mt-auto"><Link href={plan.action.href} onClick={() => recordOpen(plan.id, plan.type, plan.sourceId)} className={`${actionClass} w-full`}>See details <ArrowRight size={14} /></Link></div>
    </article>)}{posts.map((post) => <article key={`post:${post.id}`} className={cardClass}>
      <p className="text-[10px] font-black uppercase tracking-widest text-emerald-100/80">Community post</p>
      <h4 className="mt-3 text-xl font-black text-white">{post.title}</h4>
      <p className="mt-3 text-xs text-cyan-100/70">{post.venueName || post.city}</p>
      {post.startsAt ? <p className="mt-2 text-xs text-white/60">{new Intl.DateTimeFormat('en', { timeZone: effectiveArea.timeZone ?? 'UTC', weekday: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(post.startsAt))}</p> : null}
      <p className="mt-3 line-clamp-3 text-sm text-white/60">{post.notes}</p>
      <p className="mt-3 text-[11px] text-white/45">{post.sourceAttribution}</p>
      <Link className={actionClass} href={post.venueSlug ? `/map?place=${encodeURIComponent(post.venueSlug)}&source=home-activity` : '/community'} onClick={() => recordOpen(post.id, 'local_post')}>See place and details <ArrowRight size={14} /></Link>
    </article>)}{ideas.map((idea) => <article key={idea.id} className={cardClass}>
      {idea.cover ? <div className="opal-cover"><AdventureCover activity={idea} /></div> : null}
      <p className="text-[10px] font-black uppercase tracking-widest text-violet-200/80">Free activity · {idea.minutes} min</p>
      <h4 className="mt-3 text-xl font-black leading-tight text-white">{idea.title}</h4>
      <p className="mt-3 text-sm text-white/60">{idea.summary}</p>
      <div className="mt-auto"><Link className={`${actionClass} w-full`} href={active?.activityId === idea.id ? adventureHref(active.activityId, active.placeSlug, active.area) : adventureHref(idea.id, undefined, effectiveArea, preferences)} onClick={() => recordOpen(idea.id, 'suggestion')}>{active?.activityId === idea.id ? 'Continue adventure' : 'Try this adventure'} <ArrowRight size={14} aria-hidden="true" /></Link></div>
    </article>)}</ActivityRail> : null}
    <details className="mt-4 border-t border-white/10 text-sm">
      <summary className="min-h-11 cursor-pointer py-3 font-bold text-white/70">More to explore</summary>
      <div className="grid grid-cols-2 gap-x-3 text-xs font-bold text-cyan-100/80 sm:flex sm:flex-wrap sm:gap-x-5">
        <Link className="min-h-11 py-3" href={adventureHref(undefined, undefined, effectiveArea, preferences)}>Free adventures →</Link>
        <Link className="min-h-11 py-3" href="/community">Community posts →</Link>
        <Link className="min-h-11 py-3" href="/earn">All paid dares →</Link>
        <Link className="min-h-11 py-3" href="/community/rally/new">Start a meetup →</Link>
      </div>
    </details>
  <SharedAdventures compact/>
</section>;
}
