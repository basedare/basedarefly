"use client";

import { useMemo, useRef, useState } from "react";
import Link from 'next/link';
import PlanShareButton from '@/components/community/PlanShareButton';
import { usePeeBearDialogue } from '@/hooks/usePeeBearDialogue';
import { isSiargaoVenueFeaturedOnNight } from '@/lib/siargao-nightlife';
import Image from "next/image";
import {
  ChevronRight,
  Compass,
  Footprints,
  MoonStar,
  Sparkles,
  Waves,
  X,
} from "lucide-react";
import type {
  TonightActivity,
  TonightSnapshot,
} from "@/components/maps/useTonightActivity";
import type { AdventureSpriteKind } from "@/lib/map-adventure-policy";
import type { SiargaoSurfSignal } from "@/lib/siargao-surf-signal";
import { rankTonightActivities } from "@/lib/tonight-recommendations";
import { formatRecommendationTime, solarElevation } from "@/lib/recommendation-policy";
import MapFreeAdventures from './MapFreeAdventures';
import type { ActivityArea } from '@/lib/home-activities';
import MapSurfGuide from "./MapSurfGuide";
import { getSiargaoNightGuide, getSiargaoNightGuideForWeekday, type SiargaoWeekday } from "@/lib/siargao-nightlife";
import IntentDiscovery from '@/components/discovery/IntentDiscovery';

type AdventureMapOverlayProps = {
  adventureArea: ActivityArea;
  discoveryRadiusKm?: number;
  nightPlaces: Array<{ id: string; slug: string; name: string }>;
  now: Date;
  timeZone?: string;
  enabled: boolean;
  panelOpen: boolean;
  selectedNight: SiargaoWeekday | null;
  onSelectedNightChange: (night: SiargaoWeekday | null) => void;
  loading: boolean;
  error: string | null;
  snapshot: TonightSnapshot | null;
  obscured: boolean;
  onDismissSelection: () => void;
  onToggle: () => void;
  onPanelOpenChange: (open: boolean) => void;
  onSelectActivity: (activity: TonightActivity) => void;
  onExploreSecrets: () => void;
  intent: MapAttentionIntent | null;
  placeSuggestions: MapAttentionPlaceSuggestion[];
  trailCount: number;
  guideOpen: boolean;
  onIntentChange: (intent: MapAttentionIntent | null) => void;
  onSelectPlace: (slug: string) => void;
  onOpenTrail: () => void;
  onGuideOpenChange: (open: boolean) => void;
  fieldStationLabel?: string | null;
  fieldStationFallback?: boolean;
  surfSignal: SiargaoSurfSignal | null;
  siargaoGuideAvailable?: boolean;
};

export type MapAttentionIntent = "meet" | "discover" | "now" | "tonight";

export type MapAttentionPlaceSuggestion = {
  venueId: string;
  slug: string;
  name: string;
  description: string;
  meta: string;
  reason: string;
  sprite: AdventureSpriteKind;
};

const INTENT_OPTIONS: Array<{
  id: MapAttentionIntent;
  label: string;
  detail: string;
  sprite: MapAttentionPlaceSuggestion["sprite"];
}> = [
  {
    id: "meet",
    label: "Meet people",
    detail: "Meetups and things to do together",
    sprite: "gathering",
  },
  {
    id: "discover",
    label: "Find something interesting",
    detail: "Places with a story",
    sprite: "rumor",
  },
  {
    id: "now",
    label: "Do something now",
    detail: "Free challenges and nearby ideas",
    sprite: "flag",
  },
];

const PEEBEAR_FIELD_LINES = [
  "Tap a named place for its lore.",
  "Purple stones are reviewed local rumors.",
  "Brighter halos mean more verified activity.",
  "Zoom closer and the hidden details come into focus.",
];

function getActivityMeta(activity: TonightActivity, now: Date, timeZone?: string) {
  const start = activity.startsAt ? new Date(activity.startsAt).getTime() : null;
  const timing = start == null ? "Available brief" : start > now.getTime()
    ? `Scheduled ${formatRecommendationTime(activity.startsAt!, timeZone)}` : "Recently started · host reported";
  const parts = [timing];
  if (activity.reward?.amountUsdc) parts.unshift(`${activity.reward.amountUsdc} USDC`);
  if (activity.goingCount) parts.push(`${activity.goingCount} RSVP${activity.goingCount === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

export default function AdventureMapOverlay({
  adventureArea,
  discoveryRadiusKm = 25,
  nightPlaces,
  now,
  timeZone,
  enabled,
  panelOpen,
  selectedNight,
  onSelectedNightChange: setSelectedNight,
  loading,
  error,
  snapshot,
  obscured,
  onDismissSelection,
  onToggle,
  onPanelOpenChange,
  onSelectActivity,
  onExploreSecrets,
  intent,
  placeSuggestions,
  trailCount,
  guideOpen,
  onIntentChange,
  onSelectPlace,
  onOpenTrail,
  onGuideOpenChange,
  fieldStationLabel,
  fieldStationFallback = false,
  surfSignal,
  siargaoGuideAvailable = true,
}: AdventureMapOverlayProps) {
  const [guideLineIndex, setGuideLineIndex] = useState(0);
  const [guideSpeechOpen, setGuideSpeechOpen] = useState(false);
  const [surfPanelOpen, setSurfPanelOpen] = useState(false);
  const currentNight = getSiargaoNightGuide(now);
  const nightGuide = selectedNight ? getSiargaoNightGuideForWeekday(selectedNight) : currentNight;
  const browsingAnotherNight = siargaoGuideAvailable && nightGuide.weekday !== currentNight.weekday;
  const destinationTimeZone = timeZone ?? snapshot?.window.tz;
  const scheduledTonightActivities = useMemo(() => rankTonightActivities(
    (snapshot?.activities ?? []).filter((activity) => activity.type === "meetup"),
    { now, window: "tonight", timeZone: destinationTimeZone }
  ).map(({ item }) => item), [now, snapshot?.activities, destinationTimeZone]);
  const rankedActivities = useMemo(() => {
    if (!intent || intent === "discover") return [];
    const source = intent === "meet" || intent === "tonight"
      ? (snapshot?.activities ?? []).filter((activity) => activity.type === "meetup") : snapshot?.activities ?? [];
    return rankTonightActivities(source, { now, window: intent === "tonight" ? "tonight" : "now", timeZone: destinationTimeZone });
  }, [intent, now, snapshot?.activities, destinationTimeZone]);
  const focalActivity = rankedActivities[0]?.item ?? null;
  const focalReason = rankedActivities[0]?.assessment.reason ?? null;
  const scheduledTonightCount = scheduledTonightActivities.length;
  const goingCount = scheduledTonightActivities.reduce((total, activity) => total + (activity.goingCount ?? 0), 0);
  const surfDaylight = (
    (solarElevation(now, 9.803, 126.159) ?? -90) > 0 &&
    (solarElevation(new Date(now.getTime() + 45 * 60_000), 9.803, 126.159) ?? -90) > 0
  );
  const showSurfPanel = siargaoGuideAvailable && surfPanelOpen && !panelOpen && !guideOpen;
  const showSurfSignal = siargaoGuideAvailable && Boolean(surfSignal) && (showSurfPanel || (intent === "discover" && surfDaylight));
  const showPanel = enabled && panelOpen && !obscured;
  const showIntentCard = !obscured && !panelOpen && !intent && guideOpen;
  const showRecommendationCard = !obscured && !panelOpen && Boolean(intent) && guideOpen;
  const showGuideDock = (enabled || guideSpeechOpen) && !obscured && !showSurfPanel;
  const guideLines = useMemo(() => {
    const personalLine =
      showSurfPanel
        ? surfDaylight
          ? "Check the surf model, then open a break or Kanaway for boat access. Confirm conditions locally."
          : "Let’s plan a daylight session. You can still browse the breaks and tides tonight."
        : intent === "meet"
        ? goingCount > 0
          ? `${goingCount} RSVPs across scheduled public activities nearby.`
          : "I’ll show public activities when people opt in."
        : intent === "now"
        ? focalActivity
          ? `${focalActivity.title} fits this time window.`
          : "I’m checking nearby options that fit the time of day."
        : intent === "tonight"
        ? focalActivity && !browsingAnotherNight
          ? `${focalActivity.title} is scheduled for tonight.`
          : siargaoGuideAvailable ? `${nightGuide.headline} is the usual ${nightGuide.weekday} rhythm.` : "Let’s check published plans for tonight nearby."
        : intent === "discover"
        ? "Purple stones mark reviewed clues, not random pins."
        : "Tell me what would make your next two hours better.";

    return [
      personalLine,
      ...((siargaoGuideAvailable && !showSurfPanel && (panelOpen || intent === "tonight")) ? [`${nightGuide.lateVenue} is usually the late option, ${nightGuide.lateHoursLabel}. Check with the host; this is a weekly pattern, not a confirmed event.`] : []),
      ...(surfSignal && showSurfSignal
        ? [`Offshore model: ${surfSignal.headline} ${surfSignal.guidance}`]
        : []),
      trailCount > 0
        ? `Your trail remembers ${trailCount} verified ${
            trailCount === 1 ? "place" : "places"
          }.`
        : "Your first verified place will start a permanent trail.",
      ...PEEBEAR_FIELD_LINES,
    ];
  }, [
    focalActivity,
    siargaoGuideAvailable,
    browsingAnotherNight,
    panelOpen,
    nightGuide.lateVenue,
    nightGuide.lateHoursLabel,
    goingCount,
    intent,
    nightGuide.headline,
    nightGuide.weekday,
    surfSignal,
    showSurfSignal,
    showSurfPanel,
    surfDaylight,
    trailCount,
  ]);

  const guideText = guideLines[guideLineIndex % guideLines.length];
  const dialogue = usePeeBearDialogue(guideText, showGuideDock && (guideSpeechOpen || showPanel) && !showIntentCard);
  const tonightPlaces = siargaoGuideAvailable ? nightPlaces.filter(p => isSiargaoVenueFeaturedOnNight(p.name,p.slug,nightGuide.weekday)).slice(0,5) : [];

  const guideEntryRef = useRef<HTMLDivElement>(null);
  const lastGuideRef = useRef<HTMLButtonElement | null>(null);
  const closeAtlasGuide = () => {
    setSurfPanelOpen(false);
    setGuideSpeechOpen(false);
    onPanelOpenChange(false);
    onGuideOpenChange(false);
    lastGuideRef.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <div id="atlas-map-guide-content" onKeyDown={event => {
        if (event.key === "Escape" && (showPanel || showIntentCard || showSurfPanel)) {
          event.stopPropagation();
          closeAtlasGuide();
        }
      }} className="map-guide-controls pointer-events-none absolute left-3 top-3 z-[15] flex max-w-[min(22rem,calc(100%-5.25rem))] flex-col items-start gap-2 md:left-5 md:top-5">
        <div className="pointer-events-auto hidden flex-wrap items-center gap-2 md:flex">
          <button
            type="button"
            aria-pressed={enabled}
            aria-label={
              enabled ? "Turn Adventure mode off" : "Turn Adventure mode on"
            }
            onClick={onToggle}
            className={`group inline-flex min-h-11 items-center gap-2 rounded-full border px-2 pr-2.5 shadow-[0_14px_30px_rgba(0,0,0,0.38),inset_0_1px_0_rgba(255,255,255,0.13)] backdrop-blur-xl transition sm:gap-2.5 sm:px-2.5 sm:pr-3.5 ${
              enabled
                ? "border-[#f5c518]/36 bg-[linear-gradient(180deg,rgba(35,28,12,0.94),rgba(8,9,17,0.94))] text-[#fff0a8]"
                : "border-white/14 bg-[linear-gradient(180deg,rgba(255,255,255,0.08),rgba(7,8,15,0.94))] text-white/72 hover:border-white/24 hover:text-white"
            }`}
          >
            <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#f5c518]/28 bg-black/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
              <Image
                src="/assets/peebear-head.webp"
                alt=""
                width={1200}
                height={670}
                unoptimized
                className="adventure-guide-mini"
                aria-hidden="true"
              />
            </span>
            <span className="text-left">
              <span className="hidden text-[9px] font-black uppercase tracking-[0.2em] text-white/40 sm:block">
                Adventure
              </span>
              <span className="block text-[10px] font-black uppercase tracking-[0.08em] sm:mt-0.5 sm:text-[11px]">
                {enabled ? "Adventure on" : "Adventure"}
              </span>
            </span>
            <Sparkles
              className={`hidden h-3.5 w-3.5 sm:block ${
                enabled ? "text-cyan-200" : "text-white/34"
              }`}
            />
          </button>

          {enabled ? (
            <button
              type="button"
              onClick={onExploreSecrets}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-violet-200/22 bg-[linear-gradient(180deg,rgba(41,24,64,0.92),rgba(8,7,17,0.95))] px-3 text-[9px] font-black uppercase tracking-[0.11em] text-violet-50 shadow-[0_10px_24px_rgba(0,0,0,0.3),inset_0_1px_0_rgba(255,255,255,0.1)] backdrop-blur-xl transition hover:border-violet-100/36"
            >
              <span
                className="adventure-sprite adventure-sprite--rumor-mini"
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Find secrets</span>
              <span className="sm:hidden">Secrets</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={onOpenTrail}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-emerald-200/16 bg-[linear-gradient(180deg,rgba(17,42,36,0.88),rgba(5,9,13,0.95))] px-3 text-[10px] font-black uppercase tracking-[0.12em] text-emerald-50/80 shadow-[0_14px_30px_rgba(0,0,0,0.3),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-xl transition hover:border-emerald-100/28"
          >
            <Footprints className="h-3.5 w-3.5 text-emerald-200" />
            Trail · {trailCount}
          </button>
        </div>

        <div role="group" ref={guideEntryRef} className="atlas-guide-chips pointer-events-auto flex flex-wrap items-center gap-1.5" aria-label="Map guides" onClickCapture={event => {
          const target = event.target;
          if (target instanceof Element) {
            const chip = target.closest("button");
            if (chip instanceof HTMLButtonElement && guideEntryRef.current?.contains(chip)) lastGuideRef.current = chip;
          }
        }}>
          {siargaoGuideAvailable ? <button type="button" aria-expanded={showSurfPanel && !obscured} onClick={() => {
            onDismissSelection();
            onPanelOpenChange(false);
            onGuideOpenChange(false);
            setGuideSpeechOpen(false);
            setSurfPanelOpen(!showSurfPanel || obscured);
          }} className="min-h-11 rounded-full border border-cyan-200/25 bg-[#091822]/95 px-3 text-[10px] font-black text-cyan-50 shadow-lg"><Waves className="mr-1.5 inline h-3.5 w-3.5" />Surf</button> : null}
          <button type="button" aria-expanded={showPanel} onClick={() => {
            onDismissSelection();
            setSurfPanelOpen(false);
            onGuideOpenChange(false);
            if (!enabled) onToggle();
            setSelectedNight(null);
            setGuideLineIndex(0);
            setGuideSpeechOpen(true);
            onPanelOpenChange(!showPanel);
          }} className="min-h-11 rounded-full border border-cyan-200/25 bg-[#091822]/95 px-3 text-[10px] font-black text-cyan-50 shadow-lg"><MoonStar className="mr-1.5 inline h-3.5 w-3.5" />Tonight{scheduledTonightCount > 0 ? ` · ${scheduledTonightCount}` : ""}</button>
          <button type="button" aria-label="Open PeeBear suggestions" aria-expanded={showIntentCard} onClick={() => {
            onDismissSelection();
            setSurfPanelOpen(false);
            onPanelOpenChange(false);
            onIntentChange(null);
            onGuideOpenChange(true);
            if (!enabled) onToggle();
            setGuideSpeechOpen(false);
          }} className="min-h-11 rounded-full border border-[#f5c518]/25 bg-[#211b0d]/95 px-3 text-[10px] font-black text-[#fff0a8] shadow-lg">Ask PeeBear</button>
        </div>
        {!obscured ? <MapFreeAdventures area={adventureArea} now={now} /> : null}
        {showSurfPanel && !obscured ? <MapSurfGuide surfSignal={surfSignal} daylight={surfDaylight} onSelectPlace={onSelectPlace} onClose={closeAtlasGuide} /> : null}

        {showIntentCard ? (
          <section className="map-attention-card pointer-events-auto relative mt-1 max-h-[min(26rem,55dvh)] w-[min(24rem,calc(100vw-4rem))] overflow-y-auto rounded-[26px] border border-[#f5c518]/24 bg-[radial-gradient(circle_at_92%_0%,rgba(34,211,238,0.13),transparent_34%),radial-gradient(circle_at_5%_0%,rgba(245,197,24,0.16),transparent_36%),linear-gradient(180deg,rgba(18,20,31,0.97),rgba(5,7,14,0.985))] p-3 shadow-[0_28px_64px_rgba(0,0,0,0.56),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-xl sm:p-4">
            <div className="sticky -top-3 z-10 -mx-1 mb-3 flex items-center justify-between gap-2 rounded-2xl bg-[#10121d]/95 px-1 py-1 backdrop-blur-xl sm:-top-4">
              <button type="button" onClick={() => {
                setSurfPanelOpen(false);
                setGuideSpeechOpen(false);
                onPanelOpenChange(false);
                onIntentChange(null);
                onGuideOpenChange(false);
              }} className="bd-action !min-h-11 !px-3 !text-[10px] !normal-case !tracking-normal"><Compass className="h-3.5 w-3.5 text-emerald-100" /> Free roam</button>
              <button type="button" onClick={closeAtlasGuide} aria-label="Close PeeBear suggestions"
                className="map-guide-close grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/10 text-white/70 transition hover:border-white/20 hover:text-white"><X className="h-3.5 w-3.5" /></button>
            </div>
            <p className="mb-2 text-[9px] font-black uppercase tracking-[0.24em] text-[#f8dd72]/70">{fieldStationLabel ? `${fieldStationLabel} · Field Station` : "PeeBear’s picks"}</p>
            <IntentDiscovery area={{ ...adventureArea, radiusKm: discoveryRadiusKm }} surface="map" />
            {fieldStationFallback ? (
              <p className="mt-2 rounded-xl border border-cyan-200/12 bg-cyan-300/[0.05] px-3 py-2 text-[10px] leading-4 text-cyan-50/62">
                That specific layer is quiet nearby right now, so I’m starting with useful choices instead.
              </p>
            ) : null}
            <details className="mt-3 border-t border-white/[0.07] pt-1">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold text-white/60 [&::-webkit-details-marker]:hidden">More PeeBear picks <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></summary>
              <div className="mt-1 grid gap-2">
              {INTENT_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onIntentChange(option.id)}
                  className="map-attention-choice group flex min-h-12 items-center gap-2 rounded-[18px] border border-white/9 bg-white/[0.035] px-2.5 text-left transition hover:-translate-y-0.5 hover:border-cyan-100/24 hover:bg-cyan-300/[0.055] sm:min-h-14 sm:gap-3 sm:px-3"
                >
                  <span
                    className={`adventure-sprite adventure-sprite--${option.sprite}`}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-black text-white">
                      {option.label}
                    </span>
                    <span className="mt-0.5 block text-[10px] font-semibold text-white/44">
                      {option.detail}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-white/28 transition group-hover:text-cyan-100" />
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  if (!enabled) onToggle();
                  setSurfPanelOpen(false);
                  setSelectedNight(null);
                  setGuideSpeechOpen(true);
                  setGuideLineIndex(0);
                  onIntentChange("tonight");
                  onGuideOpenChange(false);
                  onPanelOpenChange(true);
                }}
                className="group flex min-h-10 items-center gap-2 rounded-[14px] border border-[#f5c518]/18 bg-[#f5c518]/[0.055] px-2.5 py-1.5 text-left transition hover:border-[#f5c518]/34 hover:bg-[#f5c518]/[0.09]"
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border border-[#f5c518]/18 bg-black/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]">
                  <MoonStar className="h-3.5 w-3.5 text-[#f8dd72]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-black text-white">
                    See what’s on tonight
                  </span>
                  <span className="mt-0.5 line-clamp-1 block text-[9px] font-semibold text-white/44">
                    Nightlife ideas and published events
                  </span>
                </span>
                {scheduledTonightCount > 0 ? (
                  <span className="shrink-0 rounded-full border border-[#f5c518]/16 bg-[#f5c518]/[0.07] px-1.5 py-0.5 text-[8px] font-black uppercase tracking-[0.1em] text-[#f8dd72]/72">
                    {scheduledTonightCount} scheduled
                  </span>
                ) : null}
                <ChevronRight className="h-4 w-4 shrink-0 text-white/28 transition group-hover:text-[#f8dd72]" />
              </button>
              </div>
            </details>
          </section>
        ) : null}

        {showRecommendationCard ? (
          <section className="map-attention-card pointer-events-auto relative mt-1 max-h-[min(21rem,45dvh)] w-[min(24rem,calc(100vw-4rem))] overflow-y-auto rounded-[24px] border border-cyan-100/15 bg-[linear-gradient(180deg,rgba(13,21,32,0.95),rgba(5,7,14,0.975))] p-3.5 shadow-[0_24px_54px_rgba(0,0,0,0.46),inset_0_1px_0_rgba(255,255,255,0.09)] backdrop-blur-xl">
            <button
              type="button"
              onClick={() => onGuideOpenChange(false)}
              aria-label="Close PeeBear recommendations"
              className="absolute right-2.5 top-2.5 grid h-8 w-8 place-items-center rounded-full border border-white/10 bg-black/30 text-white/48 transition hover:border-white/20 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.22em] text-cyan-100/52">
                  {fieldStationLabel ? `${fieldStationLabel} sent you here` : "For your next move"}
                </p>
                <p className="mt-1 text-sm font-black text-white">
                  {intent === "meet"
                    ? "People, without the social gamble"
                    : intent === "discover"
                    ? "A place worth having a story about"
                    : intent === "tonight"
                    ? siargaoGuideAvailable ? "The island’s usual rhythm, checked against published plans" : "Published plans for tonight nearby"
                    : "Something useful you can do now"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onIntentChange(null)}
                className="mr-8 shrink-0 rounded-full border border-white/10 bg-white/[0.035] px-2.5 py-1.5 text-[9px] font-black uppercase tracking-[0.12em] text-white/48 transition hover:text-white"
              >
                Change
              </button>
            </div>

            <div className="mt-3 grid gap-2">
              {focalActivity ? (
                <button
                  type="button"
                  onClick={() => onSelectActivity(focalActivity)}
                  className="group flex min-h-16 items-center gap-3 rounded-[18px] border border-[#f5c518]/24 bg-[#f5c518]/[0.08] px-3 text-left transition hover:border-[#f5c518]/42 hover:bg-[#f5c518]/[0.12]"
                >
                  <span
                    className={`adventure-sprite adventure-sprite--${
                      focalActivity.type === "dare" ? "flag" : "gathering"
                    }`}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[9px] font-black uppercase tracking-[0.16em] text-[#f8dd72]/72">
                      Best match for this window
                    </span>
                    <span className="mt-1 line-clamp-1 block text-sm font-black text-white">
                      {focalActivity.title}
                    </span>
                    <span className="mt-1 block text-[10px] font-bold text-white/50">
                      {getActivityMeta(focalActivity, now, timeZone ?? snapshot?.window.tz)}
                    </span>
                    <span className="mt-1 block text-[10px] leading-4 text-cyan-100/70">{focalReason}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-[#f8dd72]" />
                </button>
              ) : null}

              {rankedActivities.slice(1, 3).map(({ item: activity, assessment }) => (
                <button
                  key={`${activity.type}:${activity.id}`}
                  type="button"
                  onClick={() => onSelectActivity(activity)}
                  className="flex min-h-14 items-center gap-3 rounded-[17px] border border-white/9 bg-white/[0.035] px-3 py-2 text-left transition hover:border-cyan-100/22"
                >
                  <span className={`adventure-sprite adventure-sprite--${activity.type === "dare" ? "flag" : "gathering"}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[8px] font-black uppercase tracking-[0.15em] text-cyan-100/48">Another plan</span>
                    <span className="mt-1 block text-xs font-black text-white">{activity.title}</span>
                    <span className="mt-1 block text-[9px] text-white/48">{getActivityMeta(activity, now, destinationTimeZone)}</span>
                    <span className="mt-1 block text-[10px] leading-4 text-cyan-100/70">{assessment.reason}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-cyan-100/48" />
                </button>
              ))}

              {placeSuggestions
                .filter((place) => !rankedActivities.slice(0, 3).some(({ item }) => item.place.venueId === place.venueId))
                .slice(0, Math.max(0, 3 - rankedActivities.length))
                .map((place, index) => (
                  <button
                    key={place.slug}
                    type="button"
                    onClick={() => onSelectPlace(place.slug)}
                    className="group flex min-h-14 items-center gap-3 rounded-[17px] border border-white/9 bg-white/[0.035] px-3 text-left transition hover:border-violet-100/22 hover:bg-violet-300/[0.045]"
                  >
                    <span
                      className={`adventure-sprite adventure-sprite--${place.sprite}`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[8px] font-black uppercase tracking-[0.15em] text-violet-100/48">
                        {!focalActivity && index === 0
                          ? "Best match"
                          : (!focalActivity && index === 1) ||
                            (focalActivity && index === 0)
                          ? "Easy alternative"
                          : "Another option"}
                      </span>
                      <span className="mt-0.5 line-clamp-1 text-xs font-black text-white">
                        {place.name}
                      </span>
                      <span className="mt-1 line-clamp-2 text-[9px] font-semibold text-white/46">
                        {place.description}
                      </span>
                      <span className="mt-1 line-clamp-1 text-[9px] font-semibold text-white/42">
                        {place.meta}
                      </span>
                      <span className="my-1 block text-[10px] leading-4 text-cyan-100/70">{place.reason}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-white/24 transition group-hover:text-violet-100" />
                  </button>
                ))}

              {!focalActivity && placeSuggestions.length === 0 ? (
                <button
                  type="button"
                  onClick={() => onIntentChange("discover")}
                  className="flex min-h-14 items-center gap-3 rounded-[17px] border border-violet-200/18 bg-violet-300/[0.055] px-3 text-left"
                >
                  <Compass className="h-5 w-5 text-violet-100" />
                  <span>
                    <span className="block text-xs font-black text-white">
                      Explore for later
                    </span>
                    <span className="mt-1 block text-[9px] text-white/44">
                      Nothing suitable right now. Explore places for later.
                    </span>
                  </span>
                </button>
              ) : null}
            </div>
          </section>
        ) : null}

        {showPanel ? (
          <div className="map-attention-card pointer-events-auto relative max-h-[44dvh] md:max-h-[min(30rem,55dvh)] w-[min(24rem,calc(100vw-4rem))] overflow-y-auto rounded-[24px] border border-white/12 bg-[radial-gradient(circle_at_8%_0%,rgba(245,197,24,0.14),transparent_34%),radial-gradient(circle_at_95%_15%,rgba(34,211,238,0.13),transparent_32%),linear-gradient(180deg,rgba(18,20,31,0.96),rgba(5,7,14,0.975))] p-3.5 shadow-[0_24px_54px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.11)] backdrop-blur-xl">
            <button
              type="button"
              onClick={() => onPanelOpenChange(false)}
              aria-label="Close Tonight panel"
              className="absolute right-2.5 top-2.5 grid h-8 w-8 place-items-center rounded-full border border-white/10 bg-black/30 text-white/44 transition hover:border-white/20 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>

            <p className="text-[9px] font-black uppercase tracking-[0.24em] text-cyan-100/52">
              {siargaoGuideAvailable ? browsingAnotherNight ? `${nightGuide.weekday} in Siargao` : "Tonight in Siargao" : "Tonight nearby"}
            </p>
            {siargaoGuideAvailable ? <><label className="mt-3 block text-[10px] font-bold text-white/65">
              Pick a night
              <select aria-label="Pick a night" value={selectedNight ?? "tonight"} onChange={(event) => {
                setSelectedNight(event.target.value === "tonight" ? null : event.target.value as SiargaoWeekday);
                setGuideLineIndex(0);
                setGuideSpeechOpen(true);
              }} className="mt-1 block min-h-11 w-full rounded-xl border border-white/15 bg-[#101521] px-3 text-xs text-white">
                <option value="tonight">Tonight · {currentNight.weekday}</option>
                {(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as SiargaoWeekday[]).map((day) => <option key={day} value={day}>{day} · usual rhythm</option>)}
              </select>
            </label>
            <div className="mt-3 rounded-[18px] border border-[#f5c518]/16 bg-[#f5c518]/[0.045] px-3.5 py-4">
              <p className="text-[9px] font-black uppercase tracking-[0.18em] text-[#f8dd72]/64">
                Usual {nightGuide.weekday} rhythm
              </p>
              <p className="mt-1.5 text-base font-black text-white">
                {nightGuide.headline}
              </p>
              <p className="mt-1.5 text-xs leading-5 text-white/48">
                {nightGuide.lateVenue} is the late option every night, usually {nightGuide.lateHoursLabel}.
                Check the host for changes.
              </p>
              {nightGuide.warmUpHeadline ? (
                <p className="mt-2 rounded-xl border border-violet-200/12 bg-violet-300/[0.05] px-3 py-2 text-[10px] font-semibold leading-4 text-violet-50/62">
                  Warm-up: {nightGuide.warmUpHeadline}. {nightGuide.warmUpNote}
                </p>
              ) : null}
              <p className="mt-2 border-t border-white/8 pt-2 text-[9px] font-semibold leading-4 text-white/36">
                {nightGuide.disclaimer}
              </p>
            </div>

            </> : null}
            {tonightPlaces.length ? <div className="mt-3 space-y-2"><p className="text-[10px] font-bold text-white/60">Make your own plan · choose a time next</p>{tonightPlaces.map(place => <div key={place.slug} className="rounded-2xl border border-white/10 bg-black/20 p-3"><button className="min-h-11 text-left text-xs font-bold text-cyan-100" onClick={() => onSelectPlace(place.slug)}>{place.name} →</button><div className="flex flex-wrap gap-2"><Link className="bd-action inline-flex min-h-11 items-center rounded-full border border-yellow-200/25 bg-yellow-300/10 px-3 text-[10px] font-bold text-yellow-100" href={'/community/rally/new?venueId='+encodeURIComponent(place.id)+'&title='+encodeURIComponent('Meet at '+place.name)}>Start a meetup</Link><PlanShareButton href={'/map?place='+encodeURIComponent(place.slug)} title={'Meet at '+place.name} text={'Want to make a plan at '+place.name+'? Let’s agree a time and check what’s on with the venue.'} label="Invite a friend" analyticsSource="tonight-place"/></div></div>)}</div> : null}

            {browsingAnotherNight ? <p className="mt-2.5 text-[10px] leading-4 text-white/55">This is the usual weekly pattern. Choose Tonight to see currently published plans; these are not confirmed events for a future date.</p> : scheduledTonightActivities.length > 0 ? (
              <div className="mt-2.5 grid gap-2">
                <p className="px-1 text-[8px] font-black uppercase tracking-[0.18em] text-cyan-100/48">
                  Published plans for tonight
                </p>
                {scheduledTonightActivities.slice(0, 2).map((activity) => (
                  <button
                    key={`${activity.type}:${activity.id}`}
                    type="button"
                    onClick={() => onSelectActivity(activity)}
                    className="block w-full rounded-[17px] border border-cyan-100/14 bg-cyan-300/[0.045] px-3 py-3 text-left transition hover:border-cyan-100/28 hover:bg-cyan-300/[0.075]"
                  >
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="line-clamp-2 block text-xs font-black leading-4 text-white">
                          {activity.title}
                        </span>
                        <span className="mt-1 block text-[9px] font-bold text-white/48">
                          {activity.place.label} · {getActivityMeta(activity, now, timeZone ?? snapshot?.window.tz)}
                        </span>
                      </span>
                      <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-cyan-100/62" />
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-2.5 rounded-[14px] border border-white/8 bg-black/20 px-3 py-2 text-[9px] font-semibold leading-4 text-white/38">
                {loading
                  ? "Checking scheduled plans now."
                  : error
                  ? `Scheduled plans could not refresh: ${error}`
                  : "No suitable scheduled plan is published nearby yet."}
              </p>
            )}
          </div>
        ) : null}
      </div>

      {showGuideDock ? (
        <div
          className={`adventure-guide-dock pointer-events-auto absolute right-4 z-[16] max-w-[min(20rem,calc(100%-2rem))] items-end gap-2 text-left transition-[bottom] duration-200 md:right-6 ${
            showIntentCard ? "hidden md:flex" : "flex"
          } ${
            obscured
              ? "bottom-28"
              : "bottom-[calc(6.5rem+env(safe-area-inset-bottom))] xl:bottom-[calc(1.5rem+env(safe-area-inset-bottom))]"
          }`}
        >
          {enabled && !guideOpen && !showPanel && !obscured ? (
            <button
              type="button"
              onClick={() => {
                setGuideSpeechOpen(false);
                setSurfPanelOpen(false);
                onPanelOpenChange(false);
                onIntentChange(null);
                onGuideOpenChange(true);
              }}
              aria-label="Open the PeeBear guide"
              className="adventure-guide-ask bd-action bd-action--goldquiet mb-1 inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-[#f5c518]/24 bg-[linear-gradient(180deg,rgba(35,28,12,0.94),rgba(7,8,15,0.97))] px-3 text-[9px] font-black uppercase tracking-[0.12em] text-[#fff0a8] shadow-[0_14px_30px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.1)] backdrop-blur-xl transition hover:border-[#f5c518]/42"
            >
              <Sparkles className="h-3.5 w-3.5 text-cyan-200" />
              Ask PeeBear
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              if (showIntentCard) {
                onGuideOpenChange(false);
                setGuideSpeechOpen(true);
                return;
              }
              if (dialogue.speaking) { dialogue.finish(); return; }
              setGuideSpeechOpen(true);
              if (guideSpeechOpen) {
                setGuideLineIndex((current) => (current + 1) % guideLines.length);
              }
            }}
            aria-label={`${guideText} ${dialogue.speaking ? "Show the whole hint" : "Get another hint"}`}
            className="flex items-end gap-2 text-left"
          >
            {(guideSpeechOpen || showPanel) && !showIntentCard ? (
              <span className="adventure-guide-speech mb-2 max-w-[12rem] rounded-[17px] border border-cyan-100/18 bg-[linear-gradient(180deg,rgba(15,24,37,0.96),rgba(5,7,14,0.98))] px-3 py-2 text-[10px] font-bold leading-4 text-cyan-50/86 shadow-[0_16px_34px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.09)] backdrop-blur-xl sm:max-w-[15rem]">
                <span className="sr-only">{guideText}</span><span aria-hidden="true" className="relative block"><span className="invisible">{guideText}</span><span className="absolute inset-0">{dialogue.visible}<span className="ml-1 text-yellow-200">{dialogue.speaking ? '·' : '▾'}</span></span></span>
              </span>
            ) : null}
            <span className="adventure-guide-orb shrink-0" aria-hidden="true">
              <Image
                src="/assets/peebear-head.webp"
                alt=""
                width={1200}
                height={670}
                unoptimized
                className={`adventure-guide-face ${dialogue.speaking ? "peebear-speaking" : ""}`}
              />
              <span className="adventure-guide-orb__spark" />
            </span>
          </button>
        </div>
      ) : null}
    </>
  );
}
