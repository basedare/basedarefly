'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, Loader2, Send, Sparkles } from 'lucide-react';
import SquircleButton from '@/components/ui/SquircleButton';
import { BUSINESS_REQUESTS, PROMOTION_STARTERS, businessRequestKind, confirmedBusinessEnquiry, promotionStarterNotes, updatePromotionVenue } from '@/lib/business-request';
import { buildActivationStoryBrief, type ActivationBrandMemoryInput } from '@/lib/activation-brand-memory';
import {
  getActivationFunnelAttribution,
  getActivationFunnelSessionKey,
  trackActivationFunnelEvent,
} from '@/lib/activation-funnel-client';
import {
  MANAGED_FIELD_SPRINT_BUDGET_LABEL,
  MANAGED_FIELD_SPRINT_BUDGET_RANGE,
} from '@/lib/financial-canon';

type IntakeState = {
  company: string;
  contactName: string;
  email: string;
  buyerType: 'venue' | 'brand' | 'agency' | 'event' | 'other';
  city: string;
  venue: string;
  budgetRange:
    | 'discuss'
    | typeof MANAGED_FIELD_SPRINT_BUDGET_RANGE
    | '1500_5000'
    | '5000_15000'
    | '15000_plus';
  timeline: 'this_week' | 'this_month' | 'next_90_days' | 'exploring';
  goal: 'foot_traffic' | 'ugc' | 'launch' | 'event' | 'repeat_visits' | 'other';
  packageId: 'pilot-drop' | 'local-signal' | 'city-takeover';
  website: string;
  notes: string;
  companyWebsite: string;
  routedCreator: string;
  routedVenueId: string;
  routedVenueSlug: string;
  routedSource: string;
  routedMissionType: string;
  routedMissionTitle: string;
  routedCreatorSlots: string;
  routedPayout: string;
  routedTimeWindow: string;
  routedProofRequired: string;
  routedContentRequired: string;
  routedGuestMission: string;
  routedPerkLabel: string;
  deadWindowTime: string;
  deadWindowCheckInTarget: string;
  deadWindowPerk: string;
  deadWindowBaseline: string;
  offerId: '' | 'first-spark';
  brandMemory: Required<ActivationBrandMemoryInput>;
};

const INITIAL_STATE: IntakeState = {
  company: '',
  contactName: '',
  email: '',
  buyerType: 'venue',
  city: '',
  venue: '',
  budgetRange: MANAGED_FIELD_SPRINT_BUDGET_RANGE,
  timeline: 'this_month',
  goal: 'foot_traffic',
  packageId: 'local-signal',
  website: '',
  notes: '',
  companyWebsite: '',
  routedCreator: '',
  routedVenueId: '',
  routedVenueSlug: '',
  routedSource: '',
  routedMissionType: '',
  routedMissionTitle: '',
  routedCreatorSlots: '',
  routedPayout: '',
  routedTimeWindow: '',
  routedProofRequired: '',
  routedContentRequired: '',
  routedGuestMission: '',
  routedPerkLabel: '',
  deadWindowTime: '',
  deadWindowCheckInTarget: '',
  deadWindowPerk: '',
  deadWindowBaseline: '',
  offerId: '',
  brandMemory: {
    originStory: '',
    audience: '',
    vibe: '',
    avoid: '',
    rituals: '',
    desiredFeeling: '',
  },
};

const inputClass =
  'w-full rounded-[18px] border border-white/10 bg-black/28 px-4 py-3 text-base font-bold text-white outline-none transition placeholder:text-white/24 focus:border-yellow-200/40 focus:bg-black/38';
const labelClass = 'mb-2 block text-sm font-bold text-white/75';
const detailsClass =
  'rounded-[24px] border border-white/[0.08] bg-black/24 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]';
const summaryClass =
  'flex min-h-11 cursor-pointer list-none items-center text-sm font-bold text-white/75 transition hover:text-white';

const BUDGET_RANGE_LABELS: Record<IntakeState['budgetRange'], string> = {
  discuss: 'Let’s discuss',
  [MANAGED_FIELD_SPRINT_BUDGET_RANGE]: MANAGED_FIELD_SPRINT_BUDGET_LABEL,
  '1500_5000': '$1.5k-$5k custom scope',
  '5000_15000': '$5k-$15k',
  '15000_plus': '$15k+',
};

const PACKAGE_LABELS: Record<IntakeState['packageId'], string> = {
  'pilot-drop': 'Custom activity (approval required)',
  'local-signal': 'On-site checks — $2,500',
  'city-takeover': 'Custom multi-area fieldwork',
};

const GOAL_LABELS: Record<IntakeState['goal'], string> = {
  foot_traffic: 'Bring visitors',
  ugc: 'Creator content',
  launch: 'Launch push',
  event: 'Event energy',
  repeat_visits: 'Repeat visits',
  other: 'Custom goal',
};

const SOURCE_LABELS: Record<string, string> = {
  venue: 'Venue page',
  'brand-portal': 'Brand portal',
  map: 'Map pin',
  'venue-console': 'Venue console',
  control: 'Control room',
  scout: 'Creator radar',
  'spark-audit': 'Spark audit generator',
  'venue-scout-command': 'Venue scout command',
  'creator-passport': 'Creator passport',
  'available-creators': 'Available creators',
  'first-spark-route': 'First Spark route',
  'home-ready-creators': 'Ready creators rail',
  'home-business': 'Homepage business brief',
  'active-venues': 'Active venues',
  'venue-guest-mission': 'Venue guest mission',
  'first-spark-page': 'First Spark page',
  'creator-radar': 'Creator radar',
  'mission-control': 'Mission control',
};

function isBudgetRange(value: string | null | undefined): value is IntakeState['budgetRange'] {
  return value === 'discuss' || value === MANAGED_FIELD_SPRINT_BUDGET_RANGE || value === '1500_5000' || value === '5000_15000' || value === '15000_plus';
}

function isPackageId(value: string | null | undefined): value is IntakeState['packageId'] {
  return value === 'pilot-drop' || value === 'local-signal' || value === 'city-takeover';
}

function isGoal(value: string | null | undefined): value is IntakeState['goal'] {
  return value === 'foot_traffic' || value === 'ugc' || value === 'launch' || value === 'event' || value === 'repeat_visits' || value === 'other';
}

function isBuyerType(value: string | null | undefined): value is IntakeState['buyerType'] {
  return value === 'venue' || value === 'brand' || value === 'agency' || value === 'event' || value === 'other';
}

type ActivationIntakeFormProps = {
  routedCreator?: string | null;
  routedVenue?: string | null;
  routedVenueId?: string | null;
  routedVenueSlug?: string | null;
  routedCity?: string | null;
  routedSource?: string | null;
  routedBudgetRange?: string | null;
  routedPackageId?: string | null;
  routedGoal?: string | null;
  routedBuyerType?: string | null;
  routedOfferId?: string | null;
  routedAuditBrief?: string | null;
  routedMissionType?: string | null;
  routedMissionTitle?: string | null;
  routedCreatorSlots?: string | null;
  routedPayout?: string | null;
  routedTimeWindow?: string | null;
  routedProofRequired?: string | null;
  routedContentRequired?: string | null;
  routedGuestMission?: string | null;
  routedPerkLabel?: string | null;
  routedDeadWindowTime?: string | null;
  routedDeadWindowCheckInTarget?: string | null;
  routedDeadWindowPerk?: string | null;
  routedDeadWindowBaseline?: string | null;
  routedBuyerWallet?: string | null;
};

export default function ActivationIntakeForm({
  routedCreator,
  routedVenue,
  routedVenueId,
  routedVenueSlug,
  routedCity,
  routedSource,
  routedBudgetRange,
  routedPackageId,
  routedGoal,
  routedBuyerType,
  routedOfferId,
  routedAuditBrief,
  routedMissionType,
  routedMissionTitle,
  routedCreatorSlots,
  routedPayout,
  routedTimeWindow,
  routedProofRequired,
  routedContentRequired,
  routedGuestMission,
  routedPerkLabel,
  routedDeadWindowTime,
  routedDeadWindowCheckInTarget,
  routedDeadWindowPerk,
  routedDeadWindowBaseline,
  routedBuyerWallet,
}: ActivationIntakeFormProps) {
  const initialNormalizedCreator = routedCreator
    ? routedCreator.startsWith('@')
      ? routedCreator
      : `@${routedCreator}`
    : null;
  const initialNormalizedVenue = routedVenue?.trim() || null;
  const initialNormalizedVenueId = routedVenueId?.trim() || null;
  const initialNormalizedVenueSlug = routedVenueSlug?.trim() || null;
  const initialNormalizedCity = routedCity?.trim() || null;
  const initialNormalizedSource = routedSource?.trim() || null;
  const initialBudgetRange = isBudgetRange(routedBudgetRange) ? routedBudgetRange : null;
  const initialPackageId = isPackageId(routedPackageId) ? routedPackageId : null;
  const initialGoal = isGoal(routedGoal) ? routedGoal : null;
  const initialBuyerType = isBuyerType(routedBuyerType) ? routedBuyerType : null;
  const initialOfferId = routedOfferId === 'first-spark' ? 'first-spark' : null;
  const initialNormalizedAuditBrief = routedAuditBrief?.trim() || null;
  const initialNormalizedMissionType = routedMissionType?.trim() || null;
  const initialNormalizedMissionTitle = routedMissionTitle?.trim() || null;
  const initialNormalizedCreatorSlots = routedCreatorSlots?.trim() || null;
  const initialNormalizedPayout = routedPayout?.trim() || null;
  const initialNormalizedTimeWindow = routedTimeWindow?.trim() || null;
  const initialNormalizedProofRequired = routedProofRequired?.trim() || null;
  const initialNormalizedContentRequired = routedContentRequired?.trim() || null;
  const initialNormalizedGuestMission = routedGuestMission?.trim() || null;
  const initialNormalizedPerkLabel = routedPerkLabel?.trim() || null;
  const initialNormalizedDeadWindowTime = routedDeadWindowTime?.trim() || null;
  const initialNormalizedDeadWindowCheckInTarget = routedDeadWindowCheckInTarget?.trim() || null;
  const initialNormalizedDeadWindowPerk = routedDeadWindowPerk?.trim() || null;
  const initialNormalizedDeadWindowBaseline = routedDeadWindowBaseline?.trim() || null;
  const initialIsDeadWindowMission = Boolean(
    initialNormalizedMissionType === 'dead-window' ||
    initialNormalizedDeadWindowTime ||
    initialNormalizedDeadWindowCheckInTarget ||
    initialNormalizedDeadWindowPerk ||
    initialNormalizedDeadWindowBaseline
  );
  const initialDeadWindowTime =
    initialNormalizedDeadWindowTime || (initialIsDeadWindowMission ? initialNormalizedTimeWindow || '' : '');
  const initialDeadWindowCheckInTarget =
    initialNormalizedDeadWindowCheckInTarget || '';
  const initialDeadWindowPerk =
    initialNormalizedDeadWindowPerk || (initialIsDeadWindowMission ? initialNormalizedPerkLabel || '' : '');
  const initialDeadWindowBaseline = initialNormalizedDeadWindowBaseline || '';
  const initialContextKey = [
    initialNormalizedCreator,
    initialNormalizedVenue,
    initialNormalizedVenueId,
    initialNormalizedVenueSlug,
    initialNormalizedCity,
    initialNormalizedSource,
    initialBudgetRange,
    initialPackageId,
    initialGoal,
    initialBuyerType,
    initialOfferId,
    initialNormalizedAuditBrief,
    initialNormalizedMissionType,
    initialNormalizedMissionTitle,
    initialNormalizedCreatorSlots,
    initialNormalizedPayout,
    initialNormalizedTimeWindow,
    initialNormalizedProofRequired,
    initialNormalizedContentRequired,
    initialNormalizedGuestMission,
    initialNormalizedPerkLabel,
    initialNormalizedDeadWindowTime,
    initialNormalizedDeadWindowCheckInTarget,
    initialNormalizedDeadWindowPerk,
    initialNormalizedDeadWindowBaseline,
  ].filter(Boolean).join('|');
  const initialFormState: IntakeState = initialContextKey
    ? {
        ...INITIAL_STATE,
        company: initialNormalizedVenue || '',
        city: initialNormalizedCity || '',
        venue: initialNormalizedVenue || '',
        budgetRange: initialBudgetRange ?? ((businessRequestKind(initialNormalizedMissionType) || initialOfferId === 'first-spark' && initialNormalizedMissionType !== 'field-mission') ? 'discuss' : INITIAL_STATE.budgetRange),
        timeline: initialOfferId === 'first-spark' ? 'this_week' : INITIAL_STATE.timeline,
        packageId: initialPackageId ?? (businessRequestKind(initialNormalizedMissionType) ? 'pilot-drop' : INITIAL_STATE.packageId),
        goal: initialGoal ?? (businessRequestKind(initialNormalizedMissionType) === 'content-brief' ? 'ugc' : businessRequestKind(initialNormalizedMissionType) ? 'other' : INITIAL_STATE.goal),
        buyerType: initialBuyerType ?? (businessRequestKind(initialNormalizedMissionType) ? 'other' : INITIAL_STATE.buyerType),
        routedCreator: initialNormalizedCreator || '',
        routedVenueId: initialNormalizedVenueId || '',
        routedVenueSlug: initialNormalizedVenueSlug || '',
        routedSource: initialNormalizedSource || '',
        routedMissionType: initialNormalizedMissionType || '',
        routedMissionTitle: initialNormalizedMissionTitle || '',
        routedCreatorSlots: initialNormalizedCreatorSlots || '',
        routedPayout: initialNormalizedPayout || '',
        routedTimeWindow: initialNormalizedTimeWindow || '',
        routedProofRequired: initialNormalizedProofRequired || '',
        routedContentRequired: initialNormalizedContentRequired || '',
        routedGuestMission: initialNormalizedGuestMission || '',
        routedPerkLabel: initialNormalizedPerkLabel || '',
        deadWindowTime: initialDeadWindowTime,
        deadWindowCheckInTarget: initialDeadWindowCheckInTarget,
        deadWindowPerk: initialDeadWindowPerk,
        deadWindowBaseline: initialDeadWindowBaseline,
        offerId: initialOfferId || '',
        notes: initialNormalizedAuditBrief || initialNormalizedGuestMission || (initialNormalizedMissionTitle && initialNormalizedMissionTitle !== 'Venue activity' ? initialNormalizedMissionTitle : ''),
      }
    : INITIAL_STATE;
  const [form, setForm] = useState<IntakeState>(() => initialFormState);
  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [submittedCloseRoomHref, setSubmittedCloseRoomHref] = useState<string | null>(null);
  const [submittedFieldSprint, setSubmittedFieldSprint] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const routedContextRef = useRef<string | null>(initialContextKey || null);
  const formStartTrackedRef = useRef(false);
  const submissionHeadingRef = useRef<HTMLHeadingElement>(null);
  const promotionNotesRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (submittedId) submissionHeadingRef.current?.focus();
  }, [submittedId]);
  const hasRoutedContext = Boolean(
    form.routedCreator ||
    form.routedVenueId ||
    form.routedVenueSlug ||
    form.routedMissionTitle ||
    form.routedGuestMission ||
    form.offerId ||
    routedVenue ||
    routedCity ||
    routedBudgetRange ||
    routedPackageId ||
    routedGoal ||
    routedBuyerType ||
    routedOfferId ||
    routedAuditBrief ||
    routedMissionType ||
    routedMissionTitle ||
    routedCreatorSlots ||
    routedPayout ||
    routedTimeWindow ||
    routedProofRequired ||
    routedContentRequired ||
    routedGuestMission ||
    routedPerkLabel ||
    routedDeadWindowTime ||
    routedDeadWindowCheckInTarget ||
    routedDeadWindowPerk ||
    routedDeadWindowBaseline
  );

  useEffect(() => {
    if (
      !routedCreator &&
      !routedVenue &&
      !routedVenueId &&
      !routedVenueSlug &&
      !routedCity &&
      !routedSource &&
      !routedBudgetRange &&
      !routedPackageId &&
      !routedGoal &&
      !routedBuyerType &&
      !routedOfferId &&
      !routedAuditBrief &&
      !routedMissionType &&
      !routedMissionTitle &&
      !routedCreatorSlots &&
      !routedPayout &&
      !routedTimeWindow &&
      !routedProofRequired &&
      !routedContentRequired &&
      !routedGuestMission &&
      !routedPerkLabel &&
      !routedDeadWindowTime &&
      !routedDeadWindowCheckInTarget &&
      !routedDeadWindowPerk &&
      !routedDeadWindowBaseline
    ) return;

    const normalizedCreator = routedCreator
      ? routedCreator.startsWith('@')
        ? routedCreator
        : `@${routedCreator}`
      : null;
    const normalizedVenue = routedVenue?.trim() || null;
    const normalizedVenueId = routedVenueId?.trim() || null;
    const normalizedVenueSlug = routedVenueSlug?.trim() || null;
    const normalizedCity = routedCity?.trim() || null;
    const normalizedSource = routedSource?.trim() || null;
    const budgetRange = isBudgetRange(routedBudgetRange) ? routedBudgetRange : null;
    const packageId = isPackageId(routedPackageId) ? routedPackageId : null;
    const goal = isGoal(routedGoal) ? routedGoal : null;
    const buyerType = isBuyerType(routedBuyerType) ? routedBuyerType : null;
    const offerId = routedOfferId === 'first-spark' ? 'first-spark' : null;
    const normalizedAuditBrief = routedAuditBrief?.trim() || null;
    const normalizedMissionType = routedMissionType?.trim() || null;
    const normalizedMissionTitle = routedMissionTitle?.trim() || null;
    const normalizedCreatorSlots = routedCreatorSlots?.trim() || null;
    const normalizedPayout = routedPayout?.trim() || null;
    const normalizedTimeWindow = routedTimeWindow?.trim() || null;
    const normalizedProofRequired = routedProofRequired?.trim() || null;
    const normalizedContentRequired = routedContentRequired?.trim() || null;
    const normalizedGuestMission = routedGuestMission?.trim() || null;
    const normalizedPerkLabel = routedPerkLabel?.trim() || null;
    const normalizedDeadWindowTime = routedDeadWindowTime?.trim() || null;
    const normalizedDeadWindowCheckInTarget = routedDeadWindowCheckInTarget?.trim() || null;
    const normalizedDeadWindowPerk = routedDeadWindowPerk?.trim() || null;
    const normalizedDeadWindowBaseline = routedDeadWindowBaseline?.trim() || null;
    const isDeadWindowMission = Boolean(
      normalizedMissionType === 'dead-window' ||
      normalizedDeadWindowTime ||
      normalizedDeadWindowCheckInTarget ||
      normalizedDeadWindowPerk ||
      normalizedDeadWindowBaseline
    );
    const deadWindowTime =
      normalizedDeadWindowTime || (isDeadWindowMission ? normalizedTimeWindow || null : null);
    const deadWindowCheckInTarget =
      normalizedDeadWindowCheckInTarget || null;
    const deadWindowPerk =
      normalizedDeadWindowPerk || (isDeadWindowMission ? normalizedPerkLabel || null : null);
    const contextKey = [
      normalizedCreator,
      normalizedVenue,
      normalizedVenueId,
      normalizedVenueSlug,
      normalizedCity,
      normalizedSource,
      budgetRange,
      packageId,
      goal,
      buyerType,
      offerId,
      normalizedAuditBrief,
      normalizedMissionType,
      normalizedMissionTitle,
      normalizedCreatorSlots,
      normalizedPayout,
      normalizedTimeWindow,
      normalizedProofRequired,
      normalizedContentRequired,
      normalizedGuestMission,
      normalizedPerkLabel,
      normalizedDeadWindowTime,
      normalizedDeadWindowCheckInTarget,
      normalizedDeadWindowPerk,
      normalizedDeadWindowBaseline,
    ].filter(Boolean).join('|');
    if (routedContextRef.current === contextKey) return;

    routedContextRef.current = contextKey;
    setForm((current) => {
      return {
        ...current,
        company: current.company || normalizedVenue || '',
        city: current.city || normalizedCity || '',
        venue: current.venue || normalizedVenue || '',
        budgetRange: budgetRange ?? current.budgetRange,
        timeline: offerId === 'first-spark' ? 'this_week' : current.timeline,
        packageId: packageId ?? current.packageId,
        goal: goal ?? (offerId === 'first-spark' ? 'foot_traffic' : current.goal),
        buyerType: buyerType ?? (offerId === 'first-spark' ? 'venue' : current.buyerType),
        routedCreator: normalizedCreator ?? current.routedCreator,
        routedVenueId: normalizedVenueId ?? current.routedVenueId,
        routedVenueSlug: normalizedVenueSlug ?? current.routedVenueSlug,
        routedSource: normalizedSource ?? current.routedSource,
        routedMissionType: normalizedMissionType ?? current.routedMissionType,
        routedMissionTitle: normalizedMissionTitle ?? current.routedMissionTitle,
        routedCreatorSlots: normalizedCreatorSlots ?? current.routedCreatorSlots,
        routedPayout: normalizedPayout ?? current.routedPayout,
        routedTimeWindow: normalizedTimeWindow ?? current.routedTimeWindow,
        routedProofRequired: normalizedProofRequired ?? current.routedProofRequired,
        routedContentRequired: normalizedContentRequired ?? current.routedContentRequired,
        routedGuestMission: normalizedGuestMission ?? current.routedGuestMission,
        routedPerkLabel: normalizedPerkLabel ?? current.routedPerkLabel,
        deadWindowTime: deadWindowTime ?? current.deadWindowTime,
        deadWindowCheckInTarget: deadWindowCheckInTarget ?? current.deadWindowCheckInTarget,
        deadWindowPerk: deadWindowPerk ?? current.deadWindowPerk,
        deadWindowBaseline: normalizedDeadWindowBaseline ?? current.deadWindowBaseline,
        offerId: offerId ?? current.offerId,
        notes: [current.notes.trim(), normalizedAuditBrief].filter(Boolean).join('\n'),
      };
    });
  }, [
    routedBudgetRange,
    routedBuyerType,
    routedCity,
    routedCreator,
    routedGoal,
    routedPackageId,
    routedSource,
    routedVenue,
    routedVenueId,
    routedVenueSlug,
    routedOfferId,
    routedAuditBrief,
    routedMissionType,
    routedMissionTitle,
    routedCreatorSlots,
    routedPayout,
    routedTimeWindow,
    routedProofRequired,
    routedContentRequired,
    routedGuestMission,
    routedPerkLabel,
    routedDeadWindowTime,
    routedDeadWindowCheckInTarget,
    routedDeadWindowPerk,
    routedDeadWindowBaseline,
  ]);

  const trackFormStart = () => {
    if (formStartTrackedRef.current) return;
    formStartTrackedRef.current = true;
    void trackActivationFunnelEvent({
      eventType: 'ACTIVATION_FORM_START',
      target: 'activation-intake-form',
      channel: 'activation-intake',
      attribution: {
        source: form.routedSource || undefined,
        venueId: form.routedVenueId || undefined,
        venueSlug: form.routedVenueSlug || undefined,
        venueName: form.venue || undefined,
        creator: form.routedCreator || undefined,
        packageId: form.packageId,
        budgetRange: form.budgetRange,
        goal: form.goal,
        buyerType: form.buyerType,
        offerId: form.offerId || undefined,
      },
      metadata: {
        missionType: form.routedMissionType || undefined,
        missionTitle: form.routedMissionTitle || undefined,
        creatorSlots: form.routedCreatorSlots || undefined,
        guestMission: form.routedGuestMission || undefined,
        deadWindowTime: form.deadWindowTime || undefined,
        deadWindowCheckInTarget: form.deadWindowCheckInTarget || undefined,
        deadWindowPerk: form.deadWindowPerk || undefined,
        deadWindowBaseline: form.deadWindowBaseline || undefined,
      },
    });
  };

  const updateField = <Key extends keyof IntakeState>(key: Key, value: IntakeState[Key]) => {
    trackFormStart();
    setForm((current) => ({ ...current, [key]: value }));
  };

  const updateBrandMemory = <Key extends keyof IntakeState['brandMemory']>(
    key: Key,
    value: IntakeState['brandMemory'][Key]
  ) => {
    trackFormStart();
    setForm((current) => ({
      ...current,
      brandMemory: {
        ...current.brandMemory,
        [key]: value,
      },
    }));
  };

  const storyBrief = useMemo(() => buildActivationStoryBrief(form), [form]);
  const isPilotCloseLoop = Boolean(
    hasRoutedContext ||
    form.offerId === 'first-spark' ||
    form.routedMissionType === 'guest' ||
    form.routedGuestMission
  );
  const isFieldSprintRequest = form.routedMissionType === 'field-mission';
  const isDeadWindowRescue = Boolean(
    form.routedMissionType === 'dead-window' ||
    form.deadWindowTime ||
    form.deadWindowCheckInTarget ||
    form.deadWindowPerk ||
    form.deadWindowBaseline
  );
  const isPromotionRequest = form.routedMissionType === 'visibility-brief';
  const primaryActionLabel = isPromotionRequest
    ? 'Send promotion brief'
    : isFieldSprintRequest
    ? 'Request an invoice'
    : isPilotCloseLoop
      ? 'Send request'
      : 'Send your request';
  const routingActionLabel = businessRequestKind(form.routedMissionType) ? 'Sending your enquiry' : isFieldSprintRequest
    ? 'Sending invoice request'
    : isPilotCloseLoop
      ? 'Sending pilot request'
      : 'Routing request';
  const routeReceiptItems = useMemo(
    () =>
      [
        form.venue ? ['Target', form.venue] : null,
        form.city ? ['City', form.city] : null,
        form.routedCreator ? ['Creator route', form.routedCreator] : null,
        form.routedMissionTitle ? ['Mission', form.routedMissionTitle] : null,
        form.routedCreatorSlots ? ['Slots', form.routedCreatorSlots] : null,
        form.routedGuestMission ? ['Guest loop', form.routedGuestMission] : null,
        form.deadWindowTime ? ['Weak window', form.deadWindowTime] : null,
        form.deadWindowCheckInTarget ? ['Check-ins', form.deadWindowCheckInTarget] : null,
        form.routedSource ? ['Source', SOURCE_LABELS[form.routedSource] || form.routedSource] : null,
        ['Budget lane', BUDGET_RANGE_LABELS[form.budgetRange]],
        ['Package', PACKAGE_LABELS[form.packageId]],
        ['Goal', GOAL_LABELS[form.goal]],
        form.offerId === 'first-spark' ? ['Offer', 'Venue activity request'] : null,
      ].filter((item): item is [string, string] => Boolean(item)),
    [
      form.budgetRange,
      form.city,
      form.goal,
      form.offerId,
      form.packageId,
      form.routedCreator,
      form.routedCreatorSlots,
      form.routedGuestMission,
      form.deadWindowCheckInTarget,
      form.deadWindowTime,
      form.routedMissionTitle,
      form.routedSource,
      form.venue,
    ]
  );

  const missionBriefItems = useMemo(
    () =>
      [
        form.routedMissionType ? ['Type', form.routedMissionType] : null,
        form.routedCreatorSlots ? ['Creator slots', form.routedCreatorSlots] : null,
        form.routedPayout ? ['Payout', form.routedPayout] : null,
        form.routedTimeWindow ? ['Window', form.routedTimeWindow] : null,
        form.routedProofRequired ? ['Proof', form.routedProofRequired] : null,
        form.routedContentRequired ? ['Content', form.routedContentRequired] : null,
        form.routedGuestMission ? ['Guest mission', form.routedGuestMission] : null,
        form.routedPerkLabel ? ['Perk', form.routedPerkLabel] : null,
        form.deadWindowPerk ? ['Dead-window perk', form.deadWindowPerk] : null,
        form.deadWindowBaseline ? ['Baseline', form.deadWindowBaseline] : null,
      ].filter((item): item is [string, string] => Boolean(item)),
    [
      form.routedContentRequired,
      form.routedCreatorSlots,
      form.routedGuestMission,
      form.deadWindowBaseline,
      form.deadWindowPerk,
      form.routedMissionType,
      form.routedPayout,
      form.routedPerkLabel,
      form.routedProofRequired,
      form.routedTimeWindow,
    ]
  );
  const visibleRouteReceiptItems = isPilotCloseLoop
    ? routeReceiptItems
        .filter(([label]) =>
          label === 'Target' ||
          label === 'City' ||
          label === 'Weak window' ||
          label === 'Check-ins' ||
          label === 'Guest loop' ||
          label === 'Offer'
        )
        .slice(0, 4)
    : routeReceiptItems;
  const visibleMissionBriefItems = isPilotCloseLoop
    ? missionBriefItems
        .filter(([label]) => label === 'Guest mission' || label === 'Perk' || label === 'Window' || label === 'Proof')
        .slice(0, 4)
    : missionBriefItems;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      void trackActivationFunnelEvent({
        eventType: 'ACTIVATION_FORM_SUBMIT',
        target: 'activation-intake-form',
        channel: 'activation-intake',
        attribution: {
          source: form.routedSource || undefined,
          venueId: form.routedVenueId || undefined,
          venueSlug: form.routedVenueSlug || undefined,
          venueName: form.venue || undefined,
          creator: form.routedCreator || undefined,
          packageId: form.packageId,
          budgetRange: form.budgetRange,
          goal: form.goal,
          buyerType: form.buyerType,
          offerId: form.offerId || undefined,
        },
        metadata: {
          missionType: form.routedMissionType || undefined,
          missionTitle: form.routedMissionTitle || undefined,
          creatorSlots: form.routedCreatorSlots || undefined,
          payout: form.routedPayout || undefined,
          timeWindow: form.routedTimeWindow || undefined,
          guestMission: form.routedGuestMission || undefined,
          perkLabel: form.routedPerkLabel || undefined,
          deadWindowTime: form.deadWindowTime || undefined,
          deadWindowCheckInTarget: form.deadWindowCheckInTarget || undefined,
          deadWindowPerk: form.deadWindowPerk || undefined,
          deadWindowBaseline: form.deadWindowBaseline || undefined,
          hasBrandMemory: Boolean(
            form.brandMemory.originStory ||
            form.brandMemory.audience ||
            form.brandMemory.vibe ||
            form.brandMemory.rituals
          ),
        },
      });

      const response = await fetch('/api/activation-intake', {
        signal: AbortSignal.timeout(15000),
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...form,
          funnelSessionKey: getActivationFunnelSessionKey(),
          activationAttribution: getActivationFunnelAttribution({
            source: form.routedSource || undefined,
            venueId: form.routedVenueId || undefined,
            venueSlug: form.routedVenueSlug || undefined,
            venueName: form.venue || undefined,
            creator: form.routedCreator || undefined,
            packageId: form.packageId,
            budgetRange: form.budgetRange,
            goal: form.goal,
            buyerType: form.buyerType,
            offerId: form.offerId || undefined,
            deadWindowTime: form.deadWindowTime || undefined,
            deadWindowCheckInTarget: form.deadWindowCheckInTarget || undefined,
            deadWindowPerk: form.deadWindowPerk || undefined,
            deadWindowBaseline: form.deadWindowBaseline || undefined,
            buyerWalletAddress: routedBuyerWallet || undefined,
          }),
        }),
      });
      const payload = await response.json();

      if (!response.ok || !payload.success) {
        throw new Error(payload.error || 'Failed to route activation request');
      }

      const confirmed = confirmedBusinessEnquiry(payload);
      if (!confirmed) throw new Error('We couldn’t confirm that your request was saved. Please check the details and retry.');
      setSubmittedId(confirmed.id);
      setSubmittedCloseRoomHref(confirmed.closeRoomHref);
      setSubmittedFieldSprint(isFieldSprintRequest);
      setForm(initialFormState);
      formStartTrackedRef.current = false;
    } catch (submitError) {
      setError(submitError instanceof Error && (submitError.name === 'TimeoutError' || submitError.name === 'AbortError') ? 'The response timed out. Your details are still here. Check for a confirmation or retry before submitting another request.' : submitError instanceof Error ? submitError.message : 'Could not save your request. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedId) {
    return (
      <div className="rounded-[30px] border border-emerald-300/18 bg-emerald-400/[0.07] p-6 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-emerald-200/22 bg-emerald-300/[0.12] text-2xl font-black text-emerald-100">
          OK
        </div>
        <h3 ref={submissionHeadingRef} tabIndex={-1} className="mt-4 scroll-mt-28 text-2xl font-black tracking-[-0.04em] text-white outline-none">
          {businessRequestKind(form.routedMissionType) ? 'Your enquiry is saved.' : 'Request received.'}
        </h3>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-white/58">
          {businessRequestKind(form.routedMissionType) ? 'We’ll review your goal and reply using the details you provided. You can review the proposed plan before deciding what happens next.' : submittedFieldSprint
            ? 'BaseDare will review the attached question, coverage, evidence rules, and quote before sending the invoice route.'
            : submittedCloseRoomHref
              ? 'Open your request to review the venue, visitor offer, costs and launch requirements.'
              : 'BaseDare will review your request and contact you to agree on the activity, evidence and costs before work starts.'}
        </p>
        <p className="mx-auto mt-3 max-w-md rounded-2xl border border-white/10 bg-black/24 px-4 py-3 text-xs font-black uppercase tracking-[0.14em] text-yellow-100/75">
          {businessRequestKind(form.routedMissionType) ? 'Request for a proposal · Nothing is live or charged. Creators, rewards and content rights are not reserved or agreed.' : submittedFieldSprint
            ? 'No work starts and no payment is taken until you approve the details.'
            : submittedCloseRoomHref
              ? 'Your request keeps the approvals and payment details together.'
              : 'We will contact you using the reply details you provided.'}
        </p>
        <p className="mx-auto mt-3 max-w-md rounded-2xl border border-emerald-200/12 bg-emerald-300/[0.06] px-4 py-3 text-[10px] font-black uppercase tracking-[0.16em] text-emerald-100/70">
          Reference: {submittedId === 'received' ? 'received' : submittedId}
        </p>
        <div className="mt-5 flex flex-col justify-center gap-3 sm:flex-row">
          {submittedCloseRoomHref ? (
            <a
              href={submittedCloseRoomHref}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-yellow-300/25 bg-yellow-300 px-5 text-xs font-black uppercase tracking-[0.16em] text-black shadow-[0_7px_0_rgba(118,74,0,0.65)] transition hover:-translate-y-0.5"
            >
              Review your request
              <ArrowRight className="h-4 w-4" />
            </a>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setSubmittedId(null);
              setSubmittedCloseRoomHref(null);
              setSubmittedFieldSprint(false);
            }}
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] px-5 text-xs font-black uppercase tracking-[0.18em] text-white/68 transition hover:bg-white/[0.08]"
          >
            Submit another
          </button>
        </div>
      </div>
    );
  }

  const requestKind = businessRequestKind(form.routedMissionType);
  const businessRequest = requestKind ? BUSINESS_REQUESTS[requestKind] : null;
  const showEditablePromotionVenue = isPromotionRequest && Boolean(initialNormalizedVenue);
  const simpleVenueRequest = form.offerId === 'first-spark' && !isFieldSprintRequest;
  const knownVenue = Boolean(initialNormalizedVenue && initialNormalizedCity);
  const placeFields = (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelClass}>
        {businessRequest ? 'Business or organization' : 'Venue name'}
        <input
          required
          minLength={2}
          maxLength={140}
          value={form.company}
          onChange={(event) => {
            const company = event.target.value;
            setForm(current => ({ ...current, company, ...(businessRequest ? {} : { venue: company }) }));
          }}
          className={`${inputClass} mt-2`}
          placeholder={businessRequest ? 'Who is this brief for?' : 'Your venue'}
        />
      </label>
      <label className={labelClass}>
        City or area
        <input
          required
          minLength={2}
          maxLength={140}
          value={form.city}
          onChange={event => updateField('city', event.target.value)}
          className={`${inputClass} mt-2`}
          placeholder="e.g. General Luna, Siargao"
        />
      </label>
    </div>
  );
  const editableVenue = showEditablePromotionVenue ? (
    <label className={labelClass}>
      Venue for this promotion
      <input
        value={form.venue}
        maxLength={180}
        onChange={(event) => {
          trackFormStart();
          const venue = event.target.value;
          setForm((current) => ({ ...current, ...updatePromotionVenue(current, venue) }));
        }}
        className={`${inputClass} mt-2`}
      />
      <span className="mt-2 block text-xs font-normal normal-case tracking-normal text-white/70">
        Filled from your link. Edit it if the promotion is for another place.
      </span>
    </label>
  ) : null;
  const briefField = (
    <label className={labelClass}>
      {isPromotionRequest ? 'What are you promoting?' : businessRequest?.prompt ?? 'What would you like to do?'}
      <textarea
        ref={promotionNotesRef}
        required
        minLength={2}
        maxLength={1200}
        value={form.notes}
        onChange={event => updateField('notes', event.target.value)}
        className={`${inputClass} mt-2 min-h-28 normal-case tracking-normal`}
        placeholder={isPromotionRequest ? 'For example: a new lunch menu next month. We’d like people to discover our three signature dishes.' : businessRequest?.placeholder ?? 'e.g. Bring people in on Friday afternoon with a coffee meetup. We can offer a free upgrade.'}
      />
    </label>
  );
  return (
    <form
      onSubmit={submit}
      onInvalidCapture={isPromotionRequest ? event => {
        if (!(event.target instanceof HTMLElement)) return;
        const disclosure = event.target.closest('details');
        if (disclosure) disclosure.open = true;
      } : undefined}
      className="space-y-4"
    >
      {simpleVenueRequest || businessRequest ? (
        <>
          {isPromotionRequest ? (
            <>
              <div role="group" aria-label="Optional starting points">
                <p className="text-sm text-white/75">Start with an idea, or write your own.</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {PROMOTION_STARTERS.map((starter) => (
                    <button
                      key={starter.label}
                      type="button"
                      className="min-h-11 rounded-full border border-violet-200/25 bg-violet-400/10 px-3.5 text-sm font-semibold text-violet-50 hover:bg-violet-400/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200"
                      onClick={() => {
                        trackFormStart();
                        setForm((current) => ({ ...current, notes: promotionStarterNotes(current.notes, starter.text) }));
                        promotionNotesRef.current?.focus();
                      }}
                    >
                      {starter.label}
                    </button>
                  ))}
                </div>
              </div>
              {briefField}
              {knownVenue ? (
                <details className={detailsClass}>
                  <summary className={`${summaryClass} flex items-center justify-between gap-3`}>
                    <span className="min-w-0 break-words">
                      <span className="block text-xs text-cyan-100/85">Venue for your promotion</span>
                      {([form.venue, form.city].filter(Boolean).join(' · ') || 'Add venue details')}
                    </span>
                    <span className="shrink-0 text-cyan-100 underline">Edit</span>
                  </summary>
                  <div className="mt-3 space-y-3">
                    {placeFields}
                    {editableVenue}
                  </div>
                </details>
              ) : (
                <>{placeFields}{editableVenue}</>
              )}
            </>
          ) : (
            <>
              {!businessRequest && knownVenue ? (
                <div className="rounded-2xl border border-cyan-200/15 bg-cyan-200/5 p-4">
                  <p className="font-bold text-white">{form.company}</p>
                  <p className="mt-1 text-sm text-white/60">{form.city}</p>
                  <Link href="/map" className="mt-2 inline-flex min-h-11 items-center text-xs font-bold text-cyan-100 underline">Choose another place</Link>
                </div>
              ) : placeFields}
              {briefField}
            </>
          )}
          {(form.deadWindowTime || form.routedTimeWindow || form.deadWindowPerk || form.routedPerkLabel || form.routedProofRequired) ? <div className="rounded-2xl border border-white/10 p-4 text-sm leading-6 text-white/65"><p className="font-bold text-white/85">Details carried from your place</p>{(form.deadWindowTime || form.routedTimeWindow) ? <p>When: {form.deadWindowTime || form.routedTimeWindow}</p> : null}{(form.deadWindowPerk || form.routedPerkLabel) ? <p>Offer: {form.deadWindowPerk || form.routedPerkLabel}</p> : null}{form.routedProofRequired ? <p>Evidence: {form.routedProofRequired}</p> : null}<p>Add any changes in your request above.</p></div> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>Your name<input required minLength={2} maxLength={120} autoComplete="name" value={form.contactName} onChange={event => updateField('contactName', event.target.value)} className={`${inputClass} mt-2 normal-case tracking-normal`} /></label>
            <label className={labelClass}>Reply email<input required type="email" maxLength={180} autoComplete="email" value={form.email} onChange={event => updateField('email', event.target.value)} className={`${inputClass} mt-2 normal-case tracking-normal`} /></label>
          </div>
          <details className={detailsClass}><summary className={summaryClass}>Optional details: place, budget & timing</summary>{businessRequest && !showEditablePromotionVenue ? <label className={labelClass}>Place, if known (optional)<input maxLength={180} value={form.venue} onChange={event => {
              if (!isPromotionRequest) return updateField('venue', event.target.value);
              trackFormStart();
              const venue = event.target.value;
              setForm((current) => ({ ...current, ...updatePromotionVenue(current, venue) }));
            }} className={`${inputClass} mt-2`} placeholder="Venue name or public place" /></label> : null}<div className="mt-4 grid gap-4 sm:grid-cols-2"><label className={labelClass}>Planning budget<select value={form.budgetRange} onChange={event => updateField('budgetRange', event.target.value as IntakeState['budgetRange'])} className={`${inputClass} mt-2`}>{Object.entries(BUDGET_RANGE_LABELS).filter(([value]) => !businessRequest || value !== MANAGED_FIELD_SPRINT_BUDGET_RANGE).map(([value,label]) => <option key={value} value={value} className="bg-[#080814]">{label}</option>)}</select></label><label className={labelClass}>Preferred time<input maxLength={businessRequest ? 160 : 180} value={businessRequest ? form.routedTimeWindow : form.deadWindowTime} onChange={event => updateField(businessRequest ? 'routedTimeWindow' : 'deadWindowTime',event.target.value)} className={`${inputClass} mt-2`} placeholder="e.g. Friday afternoon" /></label></div><p className="mt-3 text-xs text-white/55">Planning information only. BaseDare confirms the appropriate service and price with you before any invoice.</p></details>
          <input tabIndex={-1} autoComplete="off" value={form.companyWebsite} onChange={event => updateField('companyWebsite',event.target.value)} className="hidden" aria-hidden="true" />
          <p className="text-xs leading-5 text-white/60">{businessRequest ? 'We’ll agree on the scope, permissions, availability, service costs and separate reward budget before work starts. Sending this brief does not publish, charge or reserve contributors.' : 'We’ll reply to agree on the activity, price and venue approval. Sending this request doesn’t publish an activity or take payment.'}</p>
        </>
      ) : <>

      {hasRoutedContext ? (
        <div className="rounded-[28px] border border-yellow-200/16 bg-[radial-gradient(circle_at_14%_0%,rgba(250,204,21,0.16),transparent_34%),linear-gradient(180deg,rgba(255,255,255,0.06),rgba(255,255,255,0.018)_18%,rgba(7,6,14,0.82))] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_18px_45px_rgba(0,0,0,0.24)] sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.24em] text-yellow-100/72">
                {isFieldSprintRequest ? 'Invoice request' : 'Venue activity request'}
              </p>
              <h3 className="mt-2 text-xl font-black tracking-[-0.04em] text-white">Review and send.</h3>
              <p className="mt-2 max-w-xl text-sm leading-6 text-white/58">
                Check the details below. Nothing is published or charged when you send this request.
              </p>
            </div>
            <div className="rounded-full border border-emerald-200/14 bg-emerald-300/[0.08] px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-emerald-100/76">
              Request details
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {visibleRouteReceiptItems.map(([label, value]) => (
              <span
                key={`${label}-${value}`}
                className="rounded-full border border-white/[0.09] bg-black/28 px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-white/58"
              >
                <span className="text-white/32">{label}:</span> {value}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {isPilotCloseLoop ? (
        <div className="grid grid-cols-3 gap-2 rounded-[22px] border border-cyan-200/12 bg-cyan-300/[0.045] p-2 sm:p-3">
          {(isFieldSprintRequest
            ? [
                ['1', 'Coverage', form.venue || form.city || 'Choose an area'],
                ['2', 'Evidence', form.routedProofRequired || 'Describe the evidence'],
                ['3', 'Contact', form.email || 'Invoice reply'],
              ]
            : [
                ['1', 'Place', form.venue || 'Choose a venue'],
                ['2', 'Goal', GOAL_LABELS[form.goal]],
                ['3', 'Contact', form.email || 'Your email'],
              ]).map(([step, title, detail]) => (
            <div key={title} className="min-w-0 rounded-[16px] border border-white/[0.08] bg-black/26 px-2.5 py-2.5 sm:px-3 sm:py-3">
              <p className="text-[8px] font-black uppercase tracking-[0.14em] text-cyan-100/56 sm:text-[9px] sm:tracking-[0.18em]">
                {step} / {title}
              </p>
              <p className="mt-1 truncate text-[11px] font-bold leading-4 text-white/66 sm:text-xs sm:leading-5">{detail}</p>
            </div>
          ))}
        </div>
      ) : null}

      {visibleMissionBriefItems.length > 0 ? (
        <div className="rounded-[26px] border border-cyan-200/16 bg-[radial-gradient(circle_at_12%_0%,rgba(34,211,238,0.14),transparent_34%),linear-gradient(180deg,rgba(255,255,255,0.055),rgba(255,255,255,0.018)_18%,rgba(7,6,14,0.82))] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
          <p className="text-[10px] font-black uppercase tracking-[0.24em] text-cyan-100/72">Mission invite</p>
          <h3 className="mt-2 text-lg font-black leading-6 text-white">
            {form.routedMissionTitle || 'Venue activity'}
          </h3>
          <div className={isPilotCloseLoop ? 'mt-3 flex flex-wrap gap-2' : 'mt-3 grid gap-2 sm:grid-cols-2'}>
            {visibleMissionBriefItems.map(([label, value]) => (
              <div
                key={`${label}-${value}`}
                className={
                  isPilotCloseLoop
                    ? 'rounded-full border border-white/[0.08] bg-black/26 px-3 py-1.5'
                    : 'rounded-[18px] border border-white/[0.08] bg-black/26 px-3 py-3'
                }
              >
                <p
                  className={
                    isPilotCloseLoop
                      ? 'text-[10px] font-black uppercase tracking-[0.14em] text-white/58'
                      : 'text-[9px] font-black uppercase tracking-[0.18em] text-white/34'
                  }
                >
                  {isPilotCloseLoop ? (
                    <>
                      <span className="text-white/32">{label}:</span> {value}
                    </>
                  ) : (
                    label
                  )}
                </p>
                {!isPilotCloseLoop ? <p className="mt-1.5 text-xs font-bold leading-5 text-white/66">{value}</p> : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {form.offerId === 'first-spark' ? (
        <div className="rounded-[22px] border border-emerald-200/14 bg-emerald-300/[0.055] px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
          <p className="text-[10px] font-black uppercase tracking-[0.24em] text-emerald-100/72">Before anything goes live</p>
          <p className="mt-1.5 text-sm font-bold leading-6 text-white/70">
            BaseDare reviews your request with you. The venue must approve the activity, time and any offer before publication.
          </p>
        </div>
      ) : null}

      {isFieldSprintRequest ? (
        <div className="grid gap-4 rounded-[28px] border border-yellow-200/14 bg-yellow-300/[0.045] p-4 sm:p-5">
          <div>
            <label className={labelClass}>What do you need to know?</label>
            <textarea
              required
              value={form.routedMissionTitle}
              onChange={(event) => updateField('routedMissionTitle', event.target.value)}
              className={`${inputClass} min-h-24 resize-none leading-6`}
              placeholder="Example: Is this beach access easy to find, open, and usable before sunrise?"
            />
          </div>
          <div>
            <label className={labelClass}>What evidence would answer it?</label>
            <textarea
              required
              value={form.routedProofRequired}
              onChange={(event) => updateField('routedProofRequired', event.target.value)}
              className={`${inputClass} min-h-24 resize-none leading-6`}
              placeholder="Example: Fresh entrance photo, short access clip, opening status, and one field note."
            />
          </div>
        </div>
      ) : null}

      {isDeadWindowRescue ? (
        <div className="rounded-[28px] border border-yellow-200/14 bg-[radial-gradient(circle_at_10%_0%,rgba(250,204,21,0.14),transparent_34%),radial-gradient(circle_at_92%_0%,rgba(34,211,238,0.1),transparent_32%),linear-gradient(180deg,rgba(255,255,255,0.058),rgba(255,255,255,0.018)_18%,rgba(7,6,14,0.88))] p-4 shadow-[0_18px_42px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.09)] sm:p-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.24em] text-yellow-100/72">Bring people to a quieter time</p>
              <h3 className="mt-2 text-xl font-black tracking-[-0.04em] text-white">Plan a venue activity.</h3>
              <p className="mt-2 max-w-xl text-sm font-bold leading-6 text-white/56">
                Choose a time, what visitors can do and an optional offer. Attendance is a target, not a guarantee.
              </p>
            </div>
            <div className="rounded-full border border-cyan-200/14 bg-cyan-300/[0.07] px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-cyan-100/72">
              Visits and submitted photos
            </div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <label className={labelClass}>Proposed date and time</label>
              <input
                value={form.deadWindowTime}
                onChange={(event) => updateField('deadWindowTime', event.target.value)}
                className={inputClass}
                placeholder="Tue 7-9pm, rainy lunch, post-surf lull"
              />
            </div>
            <div>
              <label className={labelClass}>Target</label>
              <input
                value={form.deadWindowCheckInTarget}
                onChange={(event) => updateField('deadWindowCheckInTarget', event.target.value)}
                className={inputClass}
                placeholder="e.g. 10 visitors — a target, not a guarantee"
              />
            </div>
            <div>
              <label className={labelClass}>Optional visitor offer</label>
              <input
                value={form.deadWindowPerk}
                onChange={(event) => updateField('deadWindowPerk', event.target.value)}
                className={inputClass}
                placeholder="e.g. a coffee upgrade or a discount"
              />
            </div>
            <div>
              <label className={labelClass}>Usual attendance</label>
              <input
                value={form.deadWindowBaseline}
                onChange={(event) => updateField('deadWindowBaseline', event.target.value)}
                className={inputClass}
                placeholder="Usually empty, 5 walk-ins, staff estimate"
              />
            </div>
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-4">
            {[
              ['1', 'Quiet slot'],
              ['2', 'Visible reward'],
              ['3', 'Check in'],
              ['4', 'Review results'],
            ].map(([step, label]) => (
              <div key={label} className="rounded-[18px] border border-white/[0.08] bg-black/24 px-3 py-3">
                <p className="text-[9px] font-black uppercase tracking-[0.18em] text-white/34">{step}</p>
                <p className="mt-1 text-xs font-black uppercase tracking-[0.12em] text-white/62">{label}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass}>{isFieldSprintRequest ? 'Buyer organization' : 'Company / venue'}</label>
          <input
            required
            value={form.company}
            onChange={(event) => updateField('company', event.target.value)}
            className={inputClass}
            placeholder="Hideaway, Red Bull, event name"
          />
        </div>
        <div>
          <label className={labelClass}>Contact name</label>
          <input
            required
            value={form.contactName}
            onChange={(event) => updateField('contactName', event.target.value)}
            className={inputClass}
            placeholder="Your name"
          />
        </div>
      </div>

      <div className={`grid gap-4 ${isPilotCloseLoop ? '' : 'sm:grid-cols-2'}`}>
        <div>
          <label className={labelClass}>Work email</label>
          <input
            required
            type="email"
            value={form.email}
            onChange={(event) => updateField('email', event.target.value)}
            className={inputClass}
            placeholder="you@company.com"
          />
        </div>
        {!isPilotCloseLoop ? (
        <div>
          <label className={labelClass}>Website / social</label>
          <input
            value={form.website}
            onChange={(event) => updateField('website', event.target.value)}
            className={inputClass}
            placeholder="https://..."
          />
        </div>
        ) : null}
      </div>

      <input
        tabIndex={-1}
        autoComplete="off"
        value={form.companyWebsite}
        onChange={(event) => updateField('companyWebsite', event.target.value)}
        className="hidden"
        aria-hidden="true"
      />

      {isPilotCloseLoop ? (
        <div>
          <label className={labelClass}>{isFieldSprintRequest ? 'Coverage area' : 'City'}</label>
          <input
            required
            value={form.city}
            onChange={(event) => updateField('city', event.target.value)}
            className={inputClass}
            placeholder={isFieldSprintRequest ? 'Siargao, General Luna, or one micro-area' : 'Siargao, London, NYC, Sydney'}
          />
        </div>
      ) : (
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Buyer type</label>
          <select
            value={form.buyerType}
            onChange={(event) => updateField('buyerType', event.target.value as IntakeState['buyerType'])}
            className={inputClass}
          >
            <option className="bg-[#080814]" value="venue">Venue / local business</option>
            <option className="bg-[#080814]" value="brand">Brand</option>
            <option className="bg-[#080814]" value="agency">Agency</option>
            <option className="bg-[#080814]" value="event">Event organizer</option>
            <option className="bg-[#080814]" value="other">Other</option>
          </select>
        </div>
        <div>
          <label className={labelClass}>City</label>
          <input
            required
            value={form.city}
            onChange={(event) => updateField('city', event.target.value)}
            className={inputClass}
            placeholder="Siargao, London, NYC, Sydney"
          />
        </div>
      </div>
      )}

      {!isPilotCloseLoop ? (
      <div>
        <label className={labelClass}>Target venue or event</label>
        <input
          value={form.venue}
          onChange={(event) => updateField('venue', event.target.value)}
          className={inputClass}
          placeholder="Specific venue, event, district, or leave open"
        />
      </div>
      ) : null}

      {isPilotCloseLoop ? (
        <details className={detailsClass}>
          <summary className={summaryClass}>Budget and package</summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div>
              <label className={labelClass}>Budget range</label>
              <select
                value={form.budgetRange}
                onChange={(event) => updateField('budgetRange', event.target.value as IntakeState['budgetRange'])}
                className={inputClass}
              >
                <option className="bg-[#080814]" value="discuss">Request a quote — scope to confirm</option>
                <option className="bg-[#080814]" value={MANAGED_FIELD_SPRINT_BUDGET_RANGE}>{MANAGED_FIELD_SPRINT_BUDGET_LABEL}</option>
                <option className="bg-[#080814]" value="1500_5000">$1.5k-$5k custom scope</option>
                <option className="bg-[#080814]" value="5000_15000">$5k-$15k</option>
                <option className="bg-[#080814]" value="15000_plus">$15k+</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Timeline</label>
              <select
                value={form.timeline}
                onChange={(event) => updateField('timeline', event.target.value as IntakeState['timeline'])}
                className={inputClass}
              >
                <option className="bg-[#080814]" value="this_week">This week</option>
                <option className="bg-[#080814]" value="this_month">This month</option>
                <option className="bg-[#080814]" value="next_90_days">Next 90 days</option>
                <option className="bg-[#080814]" value="exploring">Exploring</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Package</label>
              <select
                value={form.packageId}
                onChange={(event) => updateField('packageId', event.target.value as IntakeState['packageId'])}
                className={inputClass}
              >
                <option className="bg-[#080814]" value="pilot-drop">Custom activity (approval required)</option>
                <option className="bg-[#080814]" value="local-signal">On-site checks — $2,500</option>
                <option className="bg-[#080814]" value="city-takeover">Custom multi-area fieldwork</option>
              </select>
            </div>
          </div>
        </details>
      ) : (
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className={labelClass}>Budget range</label>
          <select
            value={form.budgetRange}
            onChange={(event) => updateField('budgetRange', event.target.value as IntakeState['budgetRange'])}
            className={inputClass}
          >
            <option className="bg-[#080814]" value="discuss">Request a quote — scope to confirm</option>
                <option className="bg-[#080814]" value={MANAGED_FIELD_SPRINT_BUDGET_RANGE}>{MANAGED_FIELD_SPRINT_BUDGET_LABEL}</option>
            <option className="bg-[#080814]" value="1500_5000">$1.5k-$5k custom scope</option>
            <option className="bg-[#080814]" value="5000_15000">$5k-$15k</option>
            <option className="bg-[#080814]" value="15000_plus">$15k+</option>
          </select>
        </div>
        <div>
          <label className={labelClass}>Timeline</label>
          <select
            value={form.timeline}
            onChange={(event) => updateField('timeline', event.target.value as IntakeState['timeline'])}
            className={inputClass}
          >
            <option className="bg-[#080814]" value="this_week">This week</option>
            <option className="bg-[#080814]" value="this_month">This month</option>
            <option className="bg-[#080814]" value="next_90_days">Next 90 days</option>
            <option className="bg-[#080814]" value="exploring">Exploring</option>
          </select>
        </div>
        <div>
          <label className={labelClass}>Package</label>
          <select
            value={form.packageId}
            onChange={(event) => updateField('packageId', event.target.value as IntakeState['packageId'])}
            className={inputClass}
          >
            <option className="bg-[#080814]" value="pilot-drop">Custom activity (approval required)</option>
            <option className="bg-[#080814]" value="local-signal">On-site checks — $2,500</option>
            <option className="bg-[#080814]" value="city-takeover">Custom multi-area fieldwork</option>
          </select>
        </div>
      </div>
      )}

      <div>
        <label className={labelClass}>Primary goal</label>
        <select
          value={form.goal}
          onChange={(event) => updateField('goal', event.target.value as IntakeState['goal'])}
          className={inputClass}
        >
          <option className="bg-[#080814]" value="foot_traffic">Bring visitors to a place</option>
          <option className="bg-[#080814]" value="ugc">Get verified creator content</option>
          <option className="bg-[#080814]" value="launch">Launch product / venue</option>
          <option className="bg-[#080814]" value="event">Drive event energy</option>
          <option className="bg-[#080814]" value="repeat_visits">Increase repeat visits</option>
          <option className="bg-[#080814]" value="other">Other</option>
        </select>
      </div>

      {!isPilotCloseLoop ? (
      <details className={detailsClass}>
        <summary className={summaryClass}>
          Optional story details
        </summary>
        <div className="mt-4 rounded-[28px] border border-purple-200/14 bg-[radial-gradient(circle_at_12%_0%,rgba(168,85,247,0.14),transparent_34%),linear-gradient(180deg,rgba(255,255,255,0.055),rgba(255,255,255,0.018)_16%,rgba(7,6,14,0.78))] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_18px_40px_rgba(0,0,0,0.22)] sm:p-5">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-purple-200/18 bg-purple-300/[0.1] text-purple-100">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.24em] text-purple-100/70">Brand Memory</p>
            <p className="mt-1 text-sm leading-6 text-white/58">
              Give the activation a human story. AI proposes the brief, humans approve it, creators perform it, and the Grid remembers.
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={labelClass}>Origin / positioning</label>
            <textarea
              value={form.brandMemory.originStory}
              onChange={(event) => updateBrandMemory('originStory', event.target.value)}
              className={`${inputClass} min-h-24 resize-none leading-6`}
              placeholder="What should people understand about this venue or brand that generic UGC would miss?"
            />
          </div>
          <div>
            <label className={labelClass}>Audience / tribe</label>
            <input
              value={form.brandMemory.audience}
              onChange={(event) => updateBrandMemory('audience', event.target.value)}
              className={inputClass}
              placeholder="surfers, founders, food obsessives, night crowd"
            />
          </div>
          <div>
            <label className={labelClass}>Vibe words</label>
            <input
              value={form.brandMemory.vibe}
              onChange={(event) => updateBrandMemory('vibe', event.target.value)}
              className={inputClass}
              placeholder="warm, rebellious, premium, island, chaotic"
            />
          </div>
          <div>
            <label className={labelClass}>Signature rituals / products</label>
            <input
              value={form.brandMemory.rituals}
              onChange={(event) => updateBrandMemory('rituals', event.target.value)}
              className={inputClass}
              placeholder="sunset shot, secret menu, surf check, first drink"
            />
          </div>
          <div>
            <label className={labelClass}>What to avoid</label>
            <input
              value={form.brandMemory.avoid}
              onChange={(event) => updateBrandMemory('avoid', event.target.value)}
              className={inputClass}
              placeholder="tourist cliches, cheap stunts, cold AI captions"
            />
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass}>Feeling to create</label>
            <input
              value={form.brandMemory.desiredFeeling}
              onChange={(event) => updateBrandMemory('desiredFeeling', event.target.value)}
              className={inputClass}
              placeholder="People should feel like they discovered a place worth returning to."
            />
          </div>
        </div>

        <div className="mt-4 rounded-[22px] border border-white/[0.08] bg-black/30 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
          <p className="text-[10px] font-black uppercase tracking-[0.22em] text-yellow-100/70">Activation brief preview</p>
          <p className="mt-2 text-sm font-black leading-6 text-white">{storyBrief.positioningLine}</p>
          <p className="mt-2 text-xs leading-5 text-white/52">{storyBrief.creatorBrief}</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <div className="rounded-[18px] border border-cyan-200/[0.1] bg-cyan-300/[0.045] p-3">
              <p className="text-[9px] font-black uppercase tracking-[0.2em] text-cyan-100/62">Proof logic</p>
              <p className="mt-2 text-xs leading-5 text-white/54">{storyBrief.proofLogic}</p>
            </div>
            <div className="rounded-[18px] border border-yellow-200/[0.1] bg-yellow-300/[0.045] p-3">
              <p className="text-[9px] font-black uppercase tracking-[0.2em] text-yellow-100/66">Repeat trigger</p>
              <p className="mt-2 text-xs leading-5 text-white/54">{storyBrief.repeatMetric}</p>
            </div>
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            {storyBrief.missionIdeas.map((mission) => (
              <div key={mission.title} className="rounded-[18px] border border-white/[0.07] bg-white/[0.035] p-3">
                <p className="text-xs font-black text-white">{mission.title}</p>
                <p className="mt-2 text-xs leading-5 text-white/50">{mission.detail}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {storyBrief.proofChecklist.slice(0, 4).map((item) => (
              <span
                key={item}
                className="rounded-full border border-white/[0.08] bg-white/[0.035] px-3 py-1.5 text-[9px] font-black uppercase tracking-[0.14em] text-white/42"
              >
                {item}
              </span>
            ))}
          </div>
        </div>
        </div>
      </details>
      ) : null}

      <div>
        <label className={labelClass}>
          {isFieldSprintRequest ? 'Anything else we should know?' : isPilotCloseLoop ? 'Anything else?' : 'What should the activation prove?'}
        </label>
        <textarea
          value={form.notes}
          onChange={(event) => updateField('notes', event.target.value)}
          className={`${inputClass} ${isPilotCloseLoop ? 'min-h-24' : 'min-h-32'} resize-none leading-6`}
          placeholder={
            isFieldSprintRequest
              ? 'Add any requirements not already covered in your request.'
              : isPilotCloseLoop
                ? 'Example: first 25 check-ins unlock a simple perk.'
                : 'Example: We want creators to visit this week, scan in, post proof, and show whether BaseDare can move real venue activity.'
          }
        />
      </div>

      </>}

      {error ? (
        <div className="rounded-2xl border border-red-300/18 bg-red-500/[0.08] px-4 py-3 text-sm font-bold text-red-100">
          {error}
        </div>
      ) : null}

      <SquircleButton
        type="submit"
        disabled={submitting}
        tone="yellow"
        label={submitting ? routingActionLabel : primaryActionLabel}
        fullWidth
        height={48}
        className="w-full"
      >
        <span className="flex items-center justify-center gap-2 text-[0.76rem] font-black uppercase tracking-[0.1em] text-[#15120c] sm:text-[0.82rem]">
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {submitting ? routingActionLabel : primaryActionLabel}
        </span>
      </SquircleButton>
    </form>
  );
}
