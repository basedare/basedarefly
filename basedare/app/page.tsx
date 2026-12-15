'use client';

import './home-horizon.css';
import '@/components/home/opaline.css';
import { useVisualActivity } from '@/hooks/useVisualActivity';
import { triggerHaptic } from '@/lib/mobile-haptics';

import React, { Suspense, useState, useEffect, useCallback } from "react";
import { AnimatePresence, motion } from "framer-motion";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

// === CORE COMPONENTS ===
import ViewToggle from "@/components/ViewToggle";
import { LiquidInput } from "@/components/LiquidInput";
import InitProtocolButton from "@/components/InitProtocolButton";
import HoneyGooAccent from "@/components/HoneyGooAccent";
import HomeGridRadar from "@/components/home/HomeGridRadar";
import { useHomeDareAvailability, type HomeDareAvailabilityResult } from "@/components/home/HomeDareAvailability";
import RoleChoiceCards from "@/components/home/RoleChoiceCards";
import MarketsSection from "@/components/home/MarketsSection";
import DiscoveryLink from '@/components/DiscoveryLink';
import { useDiscovery } from '@/components/DiscoveryProvider';

import { useView } from "@/app/context/ViewContext";
import {
  getClientPerformanceHints,
  runAfterPageIdle,
  shouldPreferLightweightClient,
} from "@/lib/client-performance";
import { MANAGED_FIELD_SPRINT } from "@/lib/financial-canon";
import { BUSINESS_DEFINITION } from '@/lib/business-request';
import type { DareLoopCategory } from '@/lib/dare-loop-presentation';

const HeroEllipticalStream = dynamic(() => import("@/components/HeroEllipticalStream"), {
  loading: () => <div className="h-[560px] w-full md:h-[680px]" aria-hidden="true" />,
});
const HomeActivityFeed = dynamic(() => import("@/components/home/HomeActivityFeed"), {
  loading: () => <div className="min-h-[24rem] w-full rounded-[28px] border border-white/10 bg-white/[0.025]" aria-hidden="true" />,
});
const TruthProtocol = dynamic(() => import("@/components/TruthProtocol"));
const BusinessDossier = dynamic(() => import("@/components/BusinessDossier"));
const MetallicText = dynamic(() => import("@/components/MetallicText"), {
  loading: () => <div className="h-full w-full" aria-hidden="true" />,
});
const ParticleNetwork = dynamic(() => import("@/components/ParticleNetwork"));
const GradualBlurOverlay = dynamic(() => import("@/components/GradualBlurOverlay"));
const PeeBearConveyor = dynamic(() => import("@/components/PeeBearConveyor"));
const PeeBearOrb = dynamic(() => import("@/components/PeeBearOrb"));
const RealityShift = dynamic(() => import("@/components/RealityShift"));
const MatrixRain = dynamic(() => import("@/components/MatrixRain"));

// Keep the actual headline and actions visible on the first paint, even while
// the URL-aware home content hydrates. The original loader remains elsewhere.
function HomeIntro({ ready = true, availability = null, desktop = false }: {
  ready?: boolean;
  availability?: HomeDareAvailabilityResult;
  desktop?: boolean;
}) {
  const { ref: stageRef, active } = useVisualActivity(true);
  const [paused, setPaused] = useState(false);
  const moving = ready && active && !paused;
  const IntroLink = ready ? DiscoveryLink : Link;
  const inventory = availability && availability !== 'unavailable' ? availability : null;
  const hasListings = !!inventory && inventory.listedCount > 0 && inventory.dares.some(dare => dare.remainingSlots > 0);
  return (
    <section className="bd-horizon" data-moving={moving} data-paused={paused} aria-labelledby="home-headline">
      <div ref={stageRef} className="bd-horizon__stage">
        <div className="bd-horizon__sky" aria-hidden="true" />
        <div className="bd-horizon__light" aria-hidden="true" />
        <div className="bd-orbit-plane bd-orbit-plane--rear" aria-hidden="true"><span><i /></span></div>
        <div className="bd-horizon__art">
          {!ready
            ? <div className="bd-horizon__poster" aria-hidden="true" />
            : desktop ? <HeroEllipticalStream paused={!moving} /> : <PeeBearOrb paused={!moving} />}
        </div>
        <div className="bd-orbit-plane bd-orbit-plane--front" aria-hidden="true"><span><i /></span></div>
        {active && ready && (
          <button type="button" className="bd-orbit-pause"
            aria-label={paused ? 'Play orbit animation' : 'Pause orbit animation'}
            onClick={() => setPaused(p => !p)}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
              <path d={paused ? 'M5 3v12l10-6z' : 'M4 3h3v12H4zM11 3h3v12h-3z'} />
            </svg>
          </button>
        )}
      </div>
      <div className="bd-horizon__copy">
        <h1 id="home-headline">
          Do the dare.<br />
          <em>Film it.</em>
        </h1>
        <p className="bd-horizon__intro">
          Find local challenges, free adventures and meetups near you.
        </p>
        <nav className="bd-horizon__actions" aria-label="Discover BaseDare">
          <IntroLink href="/map?source=home-intro" prefetch={false} className="bd-horizon__map">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
              <path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Explore the map
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" aria-hidden="true">
              <path d="M4 12h16m-7-7 7 7-7 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </IntroLink>
          <div className="bd-horizon__links">
            <IntroLink href="/earn?source=home-intro" prefetch={false}>Paid dares</IntroLink>
            <IntroLink href="/create" prefetch={false}>Post a dare</IntroLink>
          </div>
        </nav>
        {/* A listing is not proof that payouts are enabled. Keep the headline neutral. */}
        <div className="bd-horizon__status" role="status">
          {hasListings ? <>{inventory.listedCount} paid {inventory.listedCount === 1 ? 'listing' : 'listings'} · Check eligibility and reward terms.</> :
            inventory ? 'No paid dares listed right now.' :
            availability === 'unavailable' ? 'Paid listings couldn’t refresh.' : 'Checking paid dares…'}
        </div>
      </div>
    </section>
  );
}

function HomeContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { view, setView } = useView(); // Use global context
  // Chat removed for MVP
  const [dareInput, setDareInput] = useState('');
  const [, setSelectedStreamer] = useState('');
  const [showDossier, setShowDossier] = useState(false);
  const [triggerRealityShift, setTriggerRealityShift] = useState(false);
  const [triggerMatrixRain, setTriggerMatrixRain] = useState(false);
  const finishBusinessEntry = useCallback(() => {
    setTriggerMatrixRain(false);
    router.push('/brands/portal?from=home');
  }, [router]);
  useEffect(() => {
    if (!triggerMatrixRain) return;
    // A delayed decoration must never strand the business entry.
    const deadline = window.setTimeout(finishBusinessEntry, 1500);
    return () => window.clearTimeout(deadline);
  }, [triggerMatrixRain, finishBusinessEntry]);
  const [showBelowFoldSections, setShowBelowFoldSections] = useState(false);
  const availability = useHomeDareAvailability();
  const [category, setCategory] = useState<'ALL' | DareLoopCategory>('ALL');
  const { updateArea } = useDiscovery();
  const selectCategory = (next: 'ALL' | DareLoopCategory) => {
    if (next !== category) triggerHaptic('selection');
    setCategory(next);
    updateArea({ participation: next === 'ALL' ? 'all' : 'earn' });
  };
  const fundedDares = availability && availability !== 'unavailable'
    ? availability.dares.filter(dare => category === 'ALL' || dare.category === category)
    : [];
  const phpPerUsdc = availability && availability !== 'unavailable' ? availability.phpPerUsdc : undefined;
  const [useLightweightHome, setUseLightweightHome] = useState(true);
  const [desktopHero, setDesktopHero] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)');
    const update = () => setDesktopHero(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  // Internal residue on a public surface — only visible with ?dossier=1.
  const showInvestorDossier = searchParams.get('dossier') === '1';

  useEffect(() => {
    const hints = getClientPerformanceHints();
    const lightweight = hints.isConstrainedViewport || shouldPreferLightweightClient();
    setUseLightweightHome(lightweight);
    return runAfterPageIdle(() => {
      setShowBelowFoldSections(true);
    }, lightweight ? 4200 : 1200);
  }, []);

  // Custom view setter that triggers transitions
  const handleViewChange = (newView: 'FAN' | 'BUSINESS') => {
    // The switch is a business entry, just like the homepage business links.
    // Do not activate the separate legacy Control landing view.
    if (newView === 'BUSINESS') {
      if (!triggerMatrixRain) setTriggerMatrixRain(true);
      return;
    }
    if (view === 'BUSINESS' && newView === 'FAN') {
      // Control → Chaos: Sin City lightning strike
      setTriggerRealityShift(true);
    }
    setView(newView); // Updates global context
  };

  // Check URL params for mode on mount
  useEffect(() => {
    const mode = searchParams.get('mode');
    const fromControl = searchParams.get('from');

    if (mode === 'control') {
      router.replace('/brands/portal?from=home');
      return;
    }

    // Trigger reality shift when returning from Control pages
    if (fromControl === 'control') {
      const timeoutId = window.setTimeout(() => {
        setTriggerRealityShift(true);
        const url = new URL(window.location.href);
        url.searchParams.delete('from');
        window.history.replaceState({}, '', url.toString());
      }, 0);
      return () => window.clearTimeout(timeoutId);
    }
  }, [searchParams, router]);

  // Parse dare input to extract streamer tag and dare title
  const parseDareInput = (input: string) => {
    const tagMatch = input.match(/@\w+/);
    const streamerTag = tagMatch ? tagMatch[0] : '';
    // Remove "I dare @tag to" pattern and clean up the title
    const title = input
      .replace(/^I dare\s*/i, '')
      .replace(/@\w+\s*to\s*/i, '')
      .replace(/@\w+\s*/i, '')
      .trim();
    return { streamerTag, title };
  };

  // Handle Initiate Protocol click - navigate to /create with parsed data
  const handleInitiateProtocol = () => {
    const { streamerTag, title } = parseDareInput(dareInput);
    const params = new URLSearchParams();
    if (streamerTag) params.set('streamer', streamerTag);
    if (title) params.set('title', title);
    const href = `/create${params.toString() ? '?' + params.toString() : ''}`;
    // The ignition FX fires synchronously on press; defer the route hand-off one
    // beat so the burst lands on the stable home page, then navigate inside a
    // transition so React holds this page until /create is ready. Without this,
    // the heavy page swaps underneath the mid-animation zoom-punch layer and
    // flickers on mobile.
    window.setTimeout(() => {
      React.startTransition(() => {
        router.push(href);
      });
    }, 250);
  };

  return (
    <main className="home-street flex flex-col items-center min-h-screen bg-transparent font-sans selection:bg-purple-500/30 overflow-x-hidden relative">
      {view === 'FAN' ? (
        <div className="pointer-events-none fixed inset-0 z-[1] hidden lg:block" aria-hidden="true">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_18%_8%,rgba(34,211,238,0.08),transparent_32%),radial-gradient(circle_at_82%_12%,rgba(168,85,247,0.11),transparent_34%),radial-gradient(circle_at_50%_30%,rgba(245,197,24,0.035),transparent_30%)]" />
        </div>
      ) : null}
      {/* Control mode gets NO blur overlay: it soft-focused the copy mid-viewport
          and read as murk on the light theme. Atmosphere blur is a fan-mode effect. */}
      {view === 'FAN' ? (
        <div className="fixed inset-0 z-10 pointer-events-none">
          <GradualBlurOverlay intensity={useLightweightHome ? 'none' : 'full'} />
        </div>
      ) : null}
      {view === 'BUSINESS' || process.env.NEXT_PUBLIC_ENABLE_LEGACY_VIEW_SWITCH === 'true' ? <ViewToggle view={view} setView={handleViewChange} /> : (
        <div role="group" aria-label="Dare categories" className="bd-horizon-modes">
          <button type="button" aria-pressed={category === 'ALL'} onClick={() => selectCategory('ALL')} className={`min-h-9 rounded-full px-3 text-[10px] font-bold uppercase tracking-widest ${category === 'ALL' ? 'text-yellow-100' : 'text-white/60 hover:text-yellow-100'}`}>All dares</button>
          <ViewToggle categoryMode homePosition allSelected={category === 'ALL'} view={category === 'CONTROL' ? 'BUSINESS' : 'FAN'} setView={next => selectCategory(next === 'BUSINESS' ? 'CONTROL' : 'CHAOS')} />
        </div>
      )}

      {/* Reality Shift - Sin City lightning from Control to Chaos */}
      <RealityShift
        trigger={triggerRealityShift}
        onComplete={() => setTriggerRealityShift(false)}
      />

      {/* Matrix Rain - Digital rain from Chaos to Control */}
      <MatrixRain
        trigger={triggerMatrixRain}
        onComplete={finishBusinessEntry}
      />

      {view === 'FAN' ? (
        <HomeGridRadar
          floating
          showFunded
          dares={fundedDares}
          phpPerUsdc={phpPerUsdc}
          className="pointer-events-auto hidden xl:block"
          style={{ position: 'fixed', left: 18, bottom: 22, zIndex: 45 }}
        />
      ) : null}

      <AnimatePresence mode="wait" initial={false}>
        {view === 'FAN' && (
          <motion.div
            key="fan-view"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.8, ease: [0.4, 0, 0.2, 1] }}
            className="w-full flex flex-col items-center relative"
          >
            <div className="w-full flex flex-col items-center relative z-20 px-6 md:p-0">
              <HomeIntro availability={availability} desktop={desktopHero} />
              {!desktopHero ? <PeeBearConveyor /> : null}

              <div id="active-bounties" className="z-30 flex w-full justify-center px-4 pb-8 pt-5 md:px-6 md:pb-14 md:pt-12">
                <div className="opal-panel relative w-full max-w-[1680px] overflow-hidden rounded-[2rem] border border-white/10 bg-[radial-gradient(circle_at_16%_8%,rgba(184,127,255,0.11),transparent_32%),radial-gradient(circle_at_86%_92%,rgba(34,211,238,0.08),transparent_34%),linear-gradient(160deg,rgba(30,22,52,0.42),rgba(8,9,18,0.94))] px-4 py-5 shadow-[16px_22px_58px_rgba(0,0,0,0.48),-9px_-9px_24px_rgba(255,255,255,0.034),inset_0_1px_0_rgba(255,255,255,0.09),inset_0_-28px_42px_rgba(0,0,0,0.28)] backdrop-blur-xl md:px-6 md:py-8">
                  <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/28 to-transparent" />
                  <div className="pointer-events-none absolute inset-x-8 bottom-[17rem] hidden h-px bg-gradient-to-r from-transparent via-[#b87fff]/22 to-transparent lg:block" />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-[linear-gradient(180deg,rgba(184,127,255,0)_0%,rgba(34,211,238,0.045)_34%,rgba(245,197,24,0.035)_100%)]" />
                  <HoneyGooAccent className="absolute right-6 top-[-2px] z-20 hidden xl:block 2xl:right-10" size="md" />
                  <div className="opal-heading relative z-10 mb-5 flex flex-col items-center md:mb-7">
                    <h3
                      className="active-bounties-neon text-lg font-black italic uppercase tracking-[0.2em] md:text-xl"
                      style={{
                        color: '#c084fc',
                        textShadow: '0 0 10px rgba(168,85,247,0.6), 0 0 30px rgba(168,85,247,0.3), 0 0 60px rgba(168,85,247,0.15)',
                      }}
                    >
                      Live Around You
                    </h3>
                    <div className="bd-purple-pulse-line mt-2 h-px w-24 md:w-32" />
                  </div>

                  <div className="relative z-10">
                    <HomeActivityFeed availability={availability} category={category} />
                  </div>
                </div>
              </div>

              <section id="work-with-basedare" aria-label="Paid work and business briefs" className="relative z-30 mb-12 w-full max-w-3xl scroll-mt-28 px-6 text-center">
                <RoleChoiceCards />
              </section>

              <div className="w-full max-w-4xl px-6 mb-24 relative z-30">
                <div className="flex flex-col md:flex-row items-center justify-center gap-6">
                  <div className="w-full md:flex-[2]">
                    <LiquidInput
                      placeholder="Dare someone to…"
                      prefix="$"
                      className="text-xl"
                      value={dareInput}
                      onChange={setDareInput}
                      onStreamerSelect={setSelectedStreamer}
                    />
                  </div>
                  <div className="w-full md:w-[176px]">
                    <InitProtocolButton
                      className="w-full after:pointer-events-none after:absolute after:inset-[-6px] after:rounded-full after:border after:border-[#f5c518]/0 after:opacity-0 after:content-[''] after:transition-all after:duration-300 hover:after:border-[#f5c518]/20 hover:after:opacity-100 active:after:border-[#f5c518]/42 active:after:opacity-100 active:after:shadow-[0_0_34px_rgba(245,197,24,0.34)]"
                      stableHover
                      idleLabel="FUND THIS DARE"
                      onClick={handleInitiateProtocol}
                    />
                  </div>
                </div>
                <div className="mt-6 flex justify-center">
                  <Link
                    href="/map?source=home-nearby"
                    prefetch={false}
                    className="inline-flex min-h-10 items-center justify-center rounded-full px-3 font-mono text-xs tracking-[0.08em] text-[#F5C518] transition-colors hover:text-white md:text-sm"
                  >
                    Open the live map →
                  </Link>
                </div>
                <HomeGridRadar compact className="mt-4 flex justify-center md:hidden" />
              </div>

              <div id="markets" className="w-full scroll-mt-24">
                <MarketsSection />
              </div>

              {showBelowFoldSections ? (
                <>
                  {/* 5. TRUTH PROTOCOL - STATIC PILLARS */}
                  <TruthProtocol />
                </>
              ) : null}
            </div>
          </motion.div>
        )}

        {view === 'BUSINESS' && (
          <motion.div
            key="business-view"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.8, ease: [0.4, 0, 0.2, 1] }}
            className="control-mobile-stable w-full min-h-screen flex flex-col items-center -mt-20 pb-20 relative md:-mt-32 md:pb-24"
          >
            <style jsx global>{`
              @media (max-width: 767px) {
                .control-mobile-stable [style*="ferrofluidShift"],
                .control-mobile-stable [style*="spin"] {
                  animation: none !important;
                }

                .control-card-shell {
                  contain: paint;
                  transform: translateZ(0);
                  backface-visibility: hidden;
                }
              }
            `}</style>
            {/* Light Background with Particle Network */}
            <motion.div
              className="fixed inset-0 z-0"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.2, ease: [0.4, 0, 0.2, 1] }}
            >
              {/* Base light gradient */}
              <div className="absolute inset-0 bg-gradient-to-b from-zinc-100 via-zinc-50 to-white" />

              {/* Particle Network - fades in with delay for hypnotic effect */}
              <motion.div
                className="absolute inset-0 hidden lg:block"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 1.5, delay: 0.3, ease: [0.4, 0, 0.2, 1] }}
              >
                <ParticleNetwork
                  particleCount={100}
                  minDist={120}
                  particleColor="rgba(0, 0, 0, 0.5)"
                  lineColor="rgba(0, 0, 0,"
                  speed={0.25}
                />
              </motion.div>

              {/* Subtle vignette */}
              <div className="absolute inset-0 pointer-events-none"
                style={{
                  background: 'radial-gradient(ellipse at center, transparent 40%, rgba(255,255,255,0.8) 100%)'
                }}
              />
            </motion.div>

            {/* Control Mode Selection */}
            <div className="text-center mb-8 relative z-10">
              <div className="hidden w-full max-w-7xl mx-auto lg:block lg:h-[420px]">
                <MetallicText text="CONTROL MODE" className="w-full h-full" />
              </div>
              <h1 className="px-6 pt-32 text-5xl font-black uppercase italic leading-[0.9] tracking-[-0.08em] text-zinc-900 lg:hidden">
                Control Mode
              </h1>
              <p className="mx-auto mt-5 max-w-md px-6 text-base font-bold leading-7 text-zinc-800 md:max-w-lg md:px-0 md:text-lg lg:-mt-16">
                {BUSINESS_DEFINITION}
              </p>
            </div>

            <div className="relative z-10 mx-auto max-w-6xl px-6">
              <section className="control-card-shell relative overflow-hidden rounded-[30px] border border-yellow-200/20 bg-[radial-gradient(circle_at_12%_0%,rgba(245,197,24,0.18),transparent_34%),linear-gradient(145deg,rgba(15,15,18,0.98),rgba(4,4,6,0.99))] p-6 text-left shadow-[0_34px_90px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.1)] sm:p-8 lg:p-10">
                <div className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-yellow-100/55 to-transparent" />
                <div className="relative grid gap-8 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
                  <div>
                    <div className="inline-flex rounded-full border border-yellow-200/20 bg-yellow-300/[0.08] px-4 py-2 text-[10px] font-black uppercase tracking-[0.22em] text-yellow-100">
                      Content · Promotion · Participation
                    </div>
                    <h2 className="mt-5 max-w-3xl text-3xl font-black leading-[0.98] tracking-[-0.05em] text-white sm:text-4xl lg:text-5xl">
                      Get people creating, sharing and showing up.
                    </h2>
                    <p className="mt-4 max-w-2xl text-sm font-bold leading-6 text-white/62 sm:text-base sm:leading-7">
                      Bring people in, get creator content or help new customers discover your business. Start with your goal; review a proposed plan before anything goes live.
                    </p>
                    <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                      <Link href="/brands/portal?from=home" className="bd-action bd-action--gold min-h-12 px-6">
                        Grow my business →
                      </Link>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    {[
                      ['Brief', 'Your goal and deliverables'],
                      ['People', 'Creators and local participants'],
                      ['Rewards', 'Agreed before work starts'],
                      ['Results', 'Reviewed work and receipts'],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-[20px] border border-white/[0.08] bg-black/28 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                        <p className="text-[9px] font-black uppercase tracking-[0.2em] text-yellow-100/60">{label}</p>
                        <p className="mt-2 text-sm font-black leading-5 text-white/82">{value}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="relative mt-7 border-t border-white/[0.08] pt-5 text-center sm:text-left">
                  <Link href="/brands/portal?workspace=1" className="text-[11px] font-black uppercase tracking-[0.17em] text-cyan-100/72 transition hover:text-cyan-100">
                    Already running missions? Open your Buyer Workspace →
                  </Link>
                </div>
              </section>
            </div>

            <div aria-hidden="true" className="hidden relative z-10 mx-auto mb-6 max-w-3xl px-6 text-center">
              <div className="inline-flex rounded-full border border-zinc-400/70 bg-white/80 px-4 py-2 text-[10px] font-black uppercase tracking-[0.24em] text-zinc-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
                Start with one move
              </div>
              <p className="mx-auto mt-3 max-w-2xl text-sm font-bold leading-6 text-zinc-700">
                New buyer? Start with a content brief or local activity. Already operating missions? Open the Brand Portal.
              </p>
            </div>

            <div aria-hidden="true" className="hidden max-w-7xl items-stretch gap-5 px-6 md:grid-cols-2 lg:grid-cols-3 mx-auto relative z-10">
              {/* The canonical managed SKU leads the grid. */}
              <div
                onClick={() => router.push('/first-spark?from=home')}
                className="control-card-shell group relative h-full min-h-[320px] p-[2px] rounded-[28px] overflow-hidden cursor-pointer transition-all duration-300 md:hover:-translate-y-1"
              >
                <div
                  className="absolute inset-0 rounded-[28px] opacity-100 transition-all duration-700 group-hover:opacity-100"
                  style={{
                    background: 'linear-gradient(135deg, rgba(245,197,24,0.58), rgba(255,255,255,0.44), rgba(0,0,0,0.82), rgba(245,197,24,0.32))',
                    backgroundSize: '320% 320%',
                    animation: 'ferrofluidShift 4s ease infinite',
                  }}
                />
                <div
                  className="absolute inset-0 rounded-3xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"
                  style={{
                    background: 'conic-gradient(from 90deg at 50% 50%, transparent 0deg, rgba(245,197,24,0.18) 70deg, transparent 140deg, rgba(255,255,255,0.13) 220deg, transparent 360deg)',
                    animation: 'spin 7s linear infinite',
                  }}
                />

                <div className="relative flex h-full min-h-[316px] flex-col p-8 rounded-[26px] text-left overflow-hidden"
                  style={{
                    background: 'linear-gradient(165deg, #101012 0%, #050506 42%, #09090b 72%, #111113 100%)',
                    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), inset 0 -2px 12px rgba(0,0,0,0.78), 0 28px 52px -18px rgba(0,0,0,0.52)',
                  }}
                >
                  <div
                    className="absolute inset-0 pointer-events-none opacity-70 group-hover:opacity-100 transition-opacity duration-700"
                    style={{
                      background: 'radial-gradient(circle at 12% 0%, rgba(245,197,24,0.18), transparent 34%), linear-gradient(125deg, transparent 0%, rgba(255,255,255,0.04) 28%, transparent 58%, rgba(245,197,24,0.08) 100%)',
                    }}
                  />
                  <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-yellow-200/40 to-transparent" />

                  <div className="relative z-10 flex h-full flex-col">
                    <div className="text-4xl mb-4">⚡</div>
                    <div className="mb-3 inline-flex rounded-full border border-yellow-200/18 bg-yellow-300/[0.08] px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-yellow-100">
                      Start here
                    </div>
                    <h2 className="text-2xl font-bold mb-2 text-white">On-site checks</h2>
                    <p className="text-zinc-400 mb-4">
                      One clear question, four independent checks, reviewed evidence and one dated report in {MANAGED_FIELD_SPRINT.durationDaysMin}–{MANAGED_FIELD_SPRINT.durationDaysMax} days.
                    </p>
                    <div className="flex flex-wrap gap-2 text-xs">
                      <span className="px-2 py-1 bg-black/50 border border-yellow-200/20 text-yellow-100/80 rounded">${MANAGED_FIELD_SPRINT.invoiceTotalUsd.toLocaleString()} total</span>
                      <span className="px-2 py-1 bg-black/50 border border-zinc-700/50 text-zinc-300 rounded">${MANAGED_FIELD_SPRINT.serviceFeeUsd.toLocaleString()} service</span>
                      <span className="px-2 py-1 bg-black/50 border border-zinc-700/50 text-zinc-300 rounded">${MANAGED_FIELD_SPRINT.grossRewardPoolUsd} rewards</span>
                    </div>
                    <div className="mt-auto pt-6 flex items-center gap-2 text-yellow-100 font-semibold group-hover:text-white transition-colors duration-500">
                      Request ${MANAGED_FIELD_SPRINT.invoiceTotalUsd.toLocaleString()} on-site checks
                      <span className="group-hover:translate-x-2 transition-transform duration-500">→</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Brand Portal Card - Ferrofluid/Venom Black */}
              <div
                onClick={() => router.push('/brands/portal')}
                className="control-card-shell group relative h-full min-h-[320px] p-[2px] rounded-[28px] overflow-hidden cursor-pointer transition-all duration-300 md:hover:-translate-y-1"
              >
                {/* Ferrofluid Border Effect - organic black liquid metal */}
                <div
                  className="absolute inset-0 rounded-[28px] opacity-100 transition-all duration-700"
                  style={{
                    background: 'linear-gradient(135deg, rgba(0,0,0,0.88), rgba(255,255,255,0.42), rgba(0,0,0,0.78), rgba(255,255,255,0.18))',
                    backgroundSize: '400% 400%',
                    animation: 'ferrofluidShift 3s ease infinite',
                  }}
                />
                {/* Metallic sheen overlay */}
                <div
                  className="absolute inset-0 rounded-3xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"
                  style={{
                    background: 'conic-gradient(from 0deg at 50% 50%, transparent 0deg, rgba(255,255,255,0.15) 60deg, transparent 120deg, rgba(255,255,255,0.1) 180deg, transparent 240deg, rgba(255,255,255,0.12) 300deg, transparent 360deg)',
                    animation: 'spin 6s linear infinite',
                  }}
                />

                {/* Deep Black Glossy Panel - Venom aesthetic */}
                <div className="relative flex h-full min-h-[316px] flex-col p-8 rounded-[26px] text-left overflow-hidden"
                  style={{
                    background: 'linear-gradient(165deg, #101012 0%, #050506 42%, #09090b 72%, #111113 100%)',
                    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), inset 0 -2px 12px rgba(0,0,0,0.78), 0 28px 52px -18px rgba(0,0,0,0.52)',
                  }}
                >
                  {/* Ferrofluid surface sheen - mimics oil slick */}
                  <div
                    className="absolute inset-0 pointer-events-none opacity-60 group-hover:opacity-100 transition-opacity duration-700"
                    style={{
                      background: 'linear-gradient(125deg, transparent 0%, rgba(255,255,255,0.03) 25%, transparent 50%, rgba(255,255,255,0.05) 75%, transparent 100%)',
                    }}
                  />
                  {/* Metallic edge highlight */}
                  <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-zinc-600/30 to-transparent" />
                  {/* Venom-like organic shine blob */}
                  <div
                    className="absolute -top-20 -right-20 w-40 h-40 rounded-full opacity-0 group-hover:opacity-30 transition-all duration-1000 blur-2xl"
                    style={{ background: 'radial-gradient(circle, rgba(100,100,100,0.4) 0%, transparent 70%)' }}
                  />

                  <div className="relative z-10 flex h-full flex-col">
                    <div className="text-4xl mb-4">🏢</div>
                    <div className="mb-3 inline-flex rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-zinc-400">
                      Already operating
                    </div>
                    <h2 className="text-2xl font-bold mb-2 text-white">Brand Portal</h2>
                    <p className="text-zinc-400 mb-4">
                      Manage your briefs, contributor work, rewards and reviewed results in one place.
                    </p>
                    <div className="flex flex-wrap gap-2 text-xs">
                      <span className="px-2 py-1 bg-zinc-900 border border-zinc-700/50 text-zinc-400 rounded">Briefs</span>
                      <span className="px-2 py-1 bg-zinc-900 border border-zinc-700/50 text-zinc-400 rounded">Routing</span>
                      <span className="px-2 py-1 bg-zinc-900 border border-zinc-700/50 text-zinc-400 rounded">Receipts</span>
                    </div>
                    <div className="mt-auto pt-6 flex items-center gap-2 text-zinc-300 font-semibold group-hover:text-white transition-colors duration-500">
                      Open Brand Portal
                      <span className="group-hover:translate-x-2 transition-transform duration-500">→</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Shadow Army Card - Inverted Ferrofluid (Chrome/Mercury) */}
              <div
                onClick={() => router.push('/scouts/dashboard')}
                className="control-card-shell group relative h-full min-h-[320px] p-[2px] rounded-[28px] overflow-hidden cursor-pointer transition-all duration-300 md:hover:-translate-y-1"
              >
                {/* Chrome/Mercury Border Effect */}
                <div
                  className="absolute inset-0 rounded-[28px] opacity-100 transition-all duration-700"
                  style={{
                    background: 'linear-gradient(135deg, rgba(34,211,238,0.42), rgba(255,255,255,0.38), rgba(0,0,0,0.78), rgba(34,211,238,0.24))',
                    backgroundSize: '400% 400%',
                    animation: 'ferrofluidShift 3s ease infinite',
                  }}
                />
                {/* Metallic sheen overlay - darker for contrast */}
                <div
                  className="absolute inset-0 rounded-3xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"
                  style={{
                    background: 'conic-gradient(from 180deg at 50% 50%, transparent 0deg, rgba(0,0,0,0.08) 60deg, transparent 120deg, rgba(0,0,0,0.05) 180deg, transparent 240deg, rgba(0,0,0,0.06) 300deg, transparent 360deg)',
                    animation: 'spin 6s linear infinite',
                  }}
                />

                {/* Glossy Chrome Panel */}
                <div className="relative flex h-full min-h-[316px] flex-col p-8 rounded-[26px] text-left overflow-hidden"
                  style={{
                    background: 'linear-gradient(165deg, #101012 0%, #050506 42%, #09090b 72%, #111113 100%)',
                    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), inset 0 -2px 12px rgba(0,0,0,0.78), 0 28px 52px -18px rgba(0,0,0,0.52)',
                  }}
                >
                  {/* Chrome surface sheen */}
                  <div
                    className="absolute inset-0 pointer-events-none opacity-40 group-hover:opacity-70 transition-opacity duration-700"
                    style={{
                      background: 'linear-gradient(125deg, transparent 0%, rgba(255,255,255,0.035) 25%, transparent 50%, rgba(34,211,238,0.06) 75%, transparent 100%)',
                    }}
                  />
                  {/* Metallic edge highlight */}
                  <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-zinc-400/30 to-transparent" />
                  {/* Chrome shine blob */}
                  <div
                    className="absolute -top-20 -right-20 w-40 h-40 rounded-full opacity-0 group-hover:opacity-20 transition-all duration-1000 blur-2xl"
                    style={{ background: 'radial-gradient(circle, rgba(34,211,238,0.22) 0%, transparent 70%)' }}
                  />

                  <div className="relative z-10 flex h-full flex-col">
                    <div className="text-4xl mb-4">🕵️</div>
                    <div className="mb-3 inline-flex rounded-full border border-cyan-200/18 bg-cyan-300/[0.08] px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-cyan-100">
                      Creator radar
                    </div>
                    <h2 className="text-2xl font-bold mb-2 text-white">Creator Radar</h2>
                    <p className="text-zinc-400 mb-4">
                      Compare creator trust, reviews, venue reach, first marks, and proof history before routing a campaign.
                    </p>
                    <div className="flex flex-wrap gap-2 text-xs">
                      <span className="px-2 py-1 bg-zinc-900 border border-cyan-200/20 text-cyan-100/80 rounded">Trust</span>
                      <span className="px-2 py-1 bg-zinc-900 border border-zinc-700/50 text-zinc-300 rounded">Reviews</span>
                      <span className="px-2 py-1 bg-zinc-900 border border-zinc-700/50 text-zinc-300 rounded">Venue Reach</span>
                    </div>
                    <div className="mt-auto pt-6 flex items-center gap-2 text-cyan-100 font-semibold group-hover:text-white transition-colors duration-500">
                      Open Creator Radar
                      <span className="group-hover:translate-x-2 transition-transform duration-500">→</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Investor Dossier - internal, gated behind ?dossier=1 */}
            {showInvestorDossier ? (
              <>
                <div className="mt-12 relative z-10">
                  <button
                    onClick={() => setShowDossier(!showDossier)}
                    className="text-zinc-500 hover:text-zinc-800 text-sm flex items-center gap-2 transition"
                  >
                    <span>📊</span>
                    <span>{showDossier ? 'Hide Investor Dossier' : 'View Investor Dossier'}</span>
                    <span className={`transition-transform ${showDossier ? 'rotate-180' : ''}`}>▼</span>
                  </button>
                </div>

                <AnimatePresence>
                  {showDossier && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="w-full mt-8 overflow-hidden relative z-10"
                    >
                      <BusinessDossier />
                    </motion.div>
                  )}
                </AnimatePresence>
              </>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Chat removed for MVP */}
    </main>
  );
}

function HomeFallback() {
  return (
    <main className="home-street flex min-h-screen flex-col items-center bg-transparent font-sans relative overflow-x-hidden">
      <div className="relative z-20 w-full px-6 md:p-0"><HomeIntro ready={false} /></div>
    </main>
  );
}

export default function Home() {
  return (
    <Suspense fallback={<HomeFallback />}>
      <HomeContent />
    </Suspense>
  );
}
