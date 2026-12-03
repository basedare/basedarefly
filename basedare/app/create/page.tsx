'use client';
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm, type FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { Zap, Wallet, Clock, Users, Loader2, CheckCircle, Copy, AlertTriangle, MessageCircle, MapPin, Navigation, ImagePlus, X, Info, ShieldCheck, RotateCcw } from "lucide-react";
import { useAccount, useReadContract, useWriteContract, usePublicClient, useSignMessage } from 'wagmi';
import { parseUnits, formatUnits } from 'viem';
import { FundButton } from '@coinbase/onchainkit/fund';
import DareGenerator from "@/components/DareGenerator";
import GradualBlurOverlay from "@/components/GradualBlurOverlay";
import LiquidBackground from "@/components/LiquidBackground";
import ShareComposerButton from "@/components/ShareComposerButton";
import DareShareButton from '@/components/DareShareButton';
import InitProtocolButton from "@/components/InitProtocolButton";
import { useToast } from '@/components/ui/use-toast';
import { useFeedback } from '@/hooks/useFeedback';
import { USDC_ABI } from '@/abis/BaseDareBounty';
import { useGeolocation } from '@/hooks/useGeolocation';
import { useBountyMode } from '@/hooks/useBountyMode';
import { BOUNTY_CREATE_WINDOW_MS, buildBountyCreateMessage } from '@/lib/bounty-create-auth';
import { USDC_ADDRESS, CONTRACT_VALIDATION, NETWORK_CONFIG } from '@/lib/contracts';
import { submitBountyCreation } from '@/lib/bounty-flow';
import { trackClientEvent } from '@/lib/analytics';
import {
  formatSentinelPausedMessage,
  getSentinelRecommendation,
  getSentinelReasonForSelection,
  type SentinelRecommendationReason,
} from '@/lib/sentinel';
import ContentDeliveryFields from '@/components/ContentDeliveryFields';
import PaidAvailability from '@/components/PaidAvailability';
import { usePaymentReadiness } from '@/hooks/usePaymentReadiness';
import { readContentDelivery, type ContentDeliveryBrief } from '@/lib/content-delivery';
import { readMapDarePrefill, resolveDareCreateCoordinates } from '@/lib/map-entry';


const dentInputClass =
  "bd-dent-surface bd-dent-surface--soft border-white/[0.06] backdrop-blur-2xl bg-white/[0.03]";

const dentGroupClass =
  "bd-dent-surface bd-dent-surface--soft border-white/[0.06] backdrop-blur-2xl bg-white/[0.03]";

// Liquid Metal Contact Button Component
function ContactButton() {
  const { trigger } = useFeedback();

  return (
    <a
      href="https://x.com/basedare_xyz"
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => trigger('click')}
      className="relative group inline-flex min-h-10 rounded-xl p-[1px] overflow-hidden"
    >
      {/* Liquid metal border - spins on hover */}
      <div
        className="absolute inset-0 bg-[conic-gradient(from_0deg,#1a1a1a_0%,#525252_20%,#a1a1aa_25%,#525252_30%,#1a1a1a_50%,#525252_70%,#a1a1aa_75%,#525252_80%,#1a1a1a_100%)] opacity-60 group-hover:opacity-100 group-hover:animate-[spin_3s_linear_infinite] transition-opacity duration-500"
        aria-hidden="true"
      />

      {/* Button content */}
      <div className="relative flex items-center gap-2 bg-[#0a0a0a] backdrop-blur-xl px-4 py-2.5 rounded-[11px]">
        {/* Inner glass highlight */}
        <div className="absolute inset-0 bg-gradient-to-tr from-white/[0.08] via-transparent to-white/[0.03] pointer-events-none rounded-[11px]" />

        <MessageCircle className="w-4 h-4 text-zinc-400 group-hover:text-white transition-colors relative z-10" />
        <span className="text-xs font-bold uppercase tracking-wider text-zinc-400 group-hover:text-white transition-colors relative z-10">
          Contact
        </span>
      </div>
    </a>
  );
}

// Validation schema matching the API
const CreateBountySchema = z.object({
  sparkType: z.enum(['PAID', 'COMMUNITY']).default('PAID'),
  streamerTag: z
    .string()
    .max(20, 'Tag must be 20 characters or less')
    .regex(/^(@[a-zA-Z0-9_]+)?$/, 'Tag must start with @ (e.g., @peebear)')
    .optional()
    .or(z.literal('')), // Allow empty string for open bounties
  title: z
    .string()
    .min(3, 'Mission must be at least 3 characters')
    .max(100, 'Mission too long'),
  amount: z
    .number({ message: 'Amount must be a number' })
    .min(0, 'Amount cannot be negative')
    .max(10000, 'Maximum bounty is $10,000 USDC'),
  timeValue: z.number().min(1, 'Time value required'),
  timeUnit: z.enum(['Hours', 'Days', 'Weeks']),
  streamId: z.string().default('dev-stream-001'),
  missionMode: z.enum(['IRL', 'STREAM']).default('IRL'),
  missionTag: z.string().max(40).default(''),
  venueId: z.string().optional().or(z.literal('')),
  // Nearby dare fields
  isNearbyDare: z.boolean().default(true),
  locationLabel: z.string().max(100).optional(),
  discoveryRadiusKm: z.number().min(0.5).max(50).default(5),
  requireSentinel: z.boolean().default(false),
}).superRefine((data, ctx) => {
  if (data.sparkType !== 'COMMUNITY' && data.amount < 5) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['amount'],
      message: 'Minimum bounty is $5 USDC',
    });
  }
});

type FormData = z.input<typeof CreateBountySchema>;

interface SuccessData {
  dareId: string;
  simulated?: boolean;
  txHash?: string;
  syncPending?: boolean;
  awaitingClaim?: boolean;
  inviteLink?: string | null;
  claimDeadline?: string | null;
  streamerTag?: string | null;
  shortId?: string;
  isOpenBounty?: boolean;
  isNearbyDare?: boolean;
  isCommunitySpark?: boolean;
  amount?: number;
  locationLabel?: string | null;
}

type DareImageUploadState = {
  previewUrl: string;
  file: File | null;
  uploadedUrl?: string;
  uploadedCid?: string;
};

type PublicAppSettings = {
  sentinelEnabled: boolean;
  sentinelPausedReason: string | null;
};

type StoredBountyCreateAuth = {
  walletAddress: string;
  issuedAt: string;
  signature: string;
};

const BOUNTY_CREATE_AUTH_STORAGE_KEY = 'basedare:bounty-create-auth';

function CreateDareContent() {
  const searchParams = useSearchParams();
  const mapDarePrefill = useMemo(() => readMapDarePrefill(searchParams), [searchParams]);
  const hasMapDareIntent = mapDarePrefill.state !== 'none';
  const selectedMapPin = mapDarePrefill.state === 'selected' ? mapDarePrefill : null;
  const choosePinHref = selectedMapPin
    ? `/map?${new URLSearchParams({ lat: String(selectedMapPin.lat), lng: String(selectedMapPin.lng), zoom: '16' })}`
    : '/map';
  const sprintId = searchParams.get('sprintId');
  const sprintOrdinal = Number(searchParams.get('sprintOrdinal'));
  const sprintBuyerQuestion = searchParams.get('buyerQuestion')?.trim() || '';
  const sprintFreshnessHours = Number(searchParams.get('maximumObservationAgeHours'));
  const isSprintMission = Boolean(
    searchParams.get('mode') === 'sprint-field-truth' &&
    sprintId &&
    Number.isInteger(sprintOrdinal) &&
    sprintOrdinal >= 1 &&
    sprintOrdinal <= 4 &&
    sprintBuyerQuestion
  );
  const [contentRightsReleased, setContentRightsReleased] = useState(false);
  const [contentDelivery, setContentDelivery] = useState<ContentDeliveryBrief | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successData, setSuccessData] = useState<SuccessData | null>(null);
  const [approvalStatus, setApprovalStatus] = useState<'idle' | 'approving' | 'funding' | 'verifying'>('idle');
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();
  const { trigger, haptic } = useFeedback();
  const { data: session } = useSession();
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const sessionToken = (session as { token?: string } | null)?.token;
  const sessionWalletRaw = (session as { walletAddress?: string | null } | null)?.walletAddress;
  const sessionWallet = sessionWalletRaw?.toLowerCase() ?? null;
  const { simulated: isSimulationMode } = useBountyMode();
  const isOnchainContractsReady = CONTRACT_VALIDATION.coreValid;
  const onchainContractError = CONTRACT_VALIDATION.errors.join(' ');

  const { writeContractAsync } = useWriteContract();
  const publicClient = usePublicClient();
  const { signMessageAsync } = useSignMessage();
  const [dareImage, setDareImage] = useState<DareImageUploadState | null>(null);
  const [, setIsUploadingImage] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [sprintLinkState, setSprintLinkState] = useState<'idle' | 'linked' | 'repair-needed'>('idle');
  const [appSettings, setAppSettings] = useState<PublicAppSettings>({
    sentinelEnabled: true,
    sentinelPausedReason: null,
  });
  const [venuePrefill, setVenuePrefill] = useState<{
    id: string;
    name: string;
    mode: string | null;
    source: string | null;
  } | null>(null);
  const previousMapDareIntent = useRef(false);
  const recommendationTrackedRef = useRef<SentinelRecommendationReason | null>(null);

  const readStoredBountyCreateAuth = useCallback((walletAddress: string): StoredBountyCreateAuth | null => {
    if (typeof window === 'undefined') return null;

    try {
      const raw = window.sessionStorage.getItem(BOUNTY_CREATE_AUTH_STORAGE_KEY);
      if (!raw) return null;

      const parsed = JSON.parse(raw) as StoredBountyCreateAuth;
      if (
        !parsed?.walletAddress ||
        !parsed?.issuedAt ||
        !parsed?.signature ||
        parsed.walletAddress !== walletAddress
      ) {
        return null;
      }

      const issuedAtMs = Date.parse(parsed.issuedAt);
      if (!Number.isFinite(issuedAtMs) || Date.now() - issuedAtMs > BOUNTY_CREATE_WINDOW_MS) {
        return null;
      }

      return parsed;
    } catch {
      return null;
    }
  }, []);

  const persistBountyCreateAuth = useCallback((payload: StoredBountyCreateAuth) => {
    if (typeof window === 'undefined') return;

    window.sessionStorage.setItem(BOUNTY_CREATE_AUTH_STORAGE_KEY, JSON.stringify(payload));
  }, []);

  // Wallet & Balance Check
  const { address, isConnected } = useAccount();
  const { data: usdcBalance } = useReadContract({
    address: USDC_ADDRESS,
    abi: USDC_ABI,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    query: { enabled: !isSimulationMode && !!address && isOnchainContractsReady },
  });

  // Geolocation for nearby dares
  const {
    coordinates,
    loading: geoLoading,
    error: geoError,
    requestLocation,
    clearLocation,
    isSupported: geoSupported,
  } = useGeolocation();
  const dareCoordinates = resolveDareCreateCoordinates(mapDarePrefill, coordinates);

  const {
    register,
    handleSubmit,
    getValues,
    setValue,
    watch,
    reset,
    formState: { errors, dirtyFields },
  } = useForm<FormData>({
    resolver: zodResolver(CreateBountySchema),
    defaultValues: {
      sparkType: 'PAID',
      streamerTag: '',
      title: '',
      amount: 100,
      timeValue: 24,
      timeUnit: 'Hours',
      streamId: 'dev-stream-001',
      missionMode: 'IRL',
      missionTag: '',
      venueId: '',
      isNearbyDare: true,
      locationLabel: '',
      discoveryRadiusKm: 5,
      requireSentinel: false,
    },
  });

  // Watch nearby dare toggle to auto-request location
  const watchIsNearbyDare = watch('isNearbyDare');
  const watchTitle = watch('title');
  const watchMissionTag = watch('missionTag');
  const watchRequireSentinel = watch('requireSentinel');
  const watchAmount = watch('amount');
  const watchTimeValue = watch('timeValue');
  const watchTimeUnit = watch('timeUnit');
  const watchVenueId = watch('venueId');
  const watchSparkType = watch('sparkType');
  const watchStreamerTag = watch('streamerTag');
  const isCommunitySpark = watchSparkType === 'COMMUNITY';
  const paymentReadiness = usePaymentReadiness(!isCommunitySpark && !isSimulationMode);
  const isVenueSignalCheckout = Boolean(
    venuePrefill &&
      (venuePrefill.source === 'map' ||
        venuePrefill.source === 'venue' ||
        venuePrefill.mode === 'venue-challenge' ||
        venuePrefill.mode === 'venue-activation')
  );
  const normalizedWatchAmount = Math.max(0, Number.isFinite(Number(watchAmount)) ? Number(watchAmount) : 0);
  const checkoutRewardLabel = isCommunitySpark
    ? 'Free challenge'
    : `${normalizedWatchAmount.toLocaleString()} USDC`;
  const activeContentDelivery = !isCommunitySpark && !isSprintMission ? contentDelivery : null;
  const checkoutWindowLabel = activeContentDelivery ? `${activeContentDelivery.deadline.replace('T', ' ').slice(0, 16)} UTC` : `${watchTimeValue || 24} ${watchTimeUnit || 'Hours'}`;
  const checkoutProofLabel = isCommunitySpark
    ? 'Public proof'
    : watchRequireSentinel
      ? 'Sentinel proof'
      : 'Venue proof';
  const invoiceParams = new URLSearchParams({ source: 'fund-without-crypto', missionType: activeContentDelivery ? 'content-commission' : 'paid-dare', budgetRange: 'discuss', packageId: 'pilot-drop', goal: activeContentDelivery ? 'ugc' : 'other', missionTitle: String(watchTitle || '').slice(0, 160), payout: checkoutRewardLabel, timeWindow: checkoutWindowLabel, proofRequired: checkoutProofLabel });
  if (watchVenueId) invoiceParams.set('venueId', watchVenueId);
  if (selectedMapPin?.venueId) invoiceParams.set('venueName', selectedMapPin.label);
  else if (venuePrefill?.name) invoiceParams.set('venueName', venuePrefill.name);
  const invoiceRequestHref = '/activations?' + invoiceParams.toString() + '#activation-intake';
  const fundingPreview = isCommunitySpark
    ? {
        eyebrow: 'Free proof rail',
        title: 'No money leaves your wallet.',
        body: 'Free challenges create local proof and reputation, without payout or refund handling.',
        toneClass: 'border-emerald-300/18 bg-emerald-500/[0.08] text-emerald-100',
        cards: [
          { label: 'Spend', value: '0 USDC', icon: Wallet },
          { label: 'Proof', value: 'Public', icon: CheckCircle },
          { label: 'Close', value: 'Review', icon: ShieldCheck },
        ],
      }
    : isSimulationMode
      ? {
          eyebrow: 'Simulation rail',
          title: 'Database-only test launch.',
          body: 'Use this to test the workflow. No USDC escrow, payout, or refund transaction runs.',
          toneClass: 'border-yellow-300/18 bg-yellow-500/[0.08] text-yellow-100',
          cards: [
            { label: 'Spend', value: '0 USDC', icon: Wallet },
            { label: 'Mode', value: 'Test', icon: ShieldCheck },
            { label: 'Proof', value: checkoutProofLabel, icon: CheckCircle },
          ],
        }
      : {
          eyebrow: 'Escrow Summary',
          title: `${checkoutRewardLabel} on ${NETWORK_CONFIG.chainName}.`,
          body: 'USDC is approved and funded first. Payout waits for approved proof; unclaimed or expired dares stay refund-trackable.',
          toneClass: 'border-[#f5c518]/20 bg-[#f5c518]/[0.075] text-[#f8dd72]',
          cards: [
            { label: 'Fund', value: checkoutRewardLabel, icon: Wallet },
            { label: 'Proof', value: checkoutProofLabel, icon: ShieldCheck },
            { label: 'Fallback', value: 'Refund', icon: RotateCcw },
          ],
        };
  const syncCommunitySparkPreset = useCallback(
    (markUserIntent = false) => {
      const options = {
        shouldDirty: markUserIntent,
        shouldTouch: markUserIntent,
        shouldValidate: false,
      };

      if (getValues('amount') !== 0) {
        setValue('amount', 0, options);
      }
      if (getValues('streamerTag') !== '@everyone') {
        setValue('streamerTag', '@everyone', options);
      }
      if (getValues('missionMode') !== 'IRL') {
        setValue('missionMode', 'IRL', options);
      }
      if (getValues('missionTag') !== 'community') {
        setValue('missionTag', 'community', options);
      }
      if (!getValues('isNearbyDare')) {
        setValue('isNearbyDare', true, options);
      }
      if (getValues('requireSentinel')) {
        setValue('requireSentinel', false, options);
      }
    },
    [getValues, setValue]
  );
  const handleSparkTypeChange = useCallback(
    (nextSparkType: 'PAID' | 'COMMUNITY') => {
      const currentSparkType = getValues('sparkType');

      if (currentSparkType !== nextSparkType) {
        setValue('sparkType', nextSparkType, {
          shouldDirty: true,
          shouldTouch: true,
          shouldValidate: false,
        });
      }

      if (nextSparkType === 'COMMUNITY') {
        syncCommunitySparkPreset(currentSparkType !== nextSparkType);
      } else {
        const amount = Number(getValues('amount'));
        if (!Number.isFinite(amount) || amount < 5) {
          setValue('amount', 100, {
            shouldDirty: false,
            shouldTouch: false,
            shouldValidate: false,
          });
        }
      }

      haptic(nextSparkType === 'COMMUNITY' ? 'spark' : 'tap');
      trigger('click');
    },
    [getValues, haptic, setValue, syncCommunitySparkPreset, trigger]
  );
  const handleGeneratorContextChange = useCallback(
    ({ mode, tag }: { mode: 'IRL' | 'STREAM'; tag: string }) => {
      if (getValues('sparkType') === 'COMMUNITY') {
        if (getValues('missionMode') !== 'IRL') {
          setValue('missionMode', 'IRL', { shouldDirty: false, shouldTouch: false, shouldValidate: false });
        }
        if (getValues('missionTag') !== 'community') {
          setValue('missionTag', 'community', { shouldDirty: false, shouldTouch: false, shouldValidate: false });
        }
        return;
      }

      const dareMode = hasMapDareIntent ? 'IRL' : mode;
      if (getValues('missionMode') !== dareMode) {
        setValue('missionMode', dareMode, { shouldDirty: false, shouldTouch: false, shouldValidate: false });
      }

      if (getValues('missionTag') !== tag) {
        setValue('missionTag', tag, { shouldDirty: false, shouldTouch: false, shouldValidate: false });
      }
    },
    [getValues, hasMapDareIntent, setValue]
  );
  const handleGeneratorSelect = useCallback(
    (text: string) => {
      setValue('title', text, { shouldDirty: true, shouldTouch: true });
    },
    [setValue]
  );
  const sentinelRecommendation = useMemo(
    () =>
      getSentinelRecommendation({
        amount: isCommunitySpark ? 0 : watchAmount,
        missionTag: isCommunitySpark ? 'community' : watchMissionTag,
      }),
    [isCommunitySpark, watchAmount, watchMissionTag]
  );
  const isSentinelRecommended = appSettings.sentinelEnabled && sentinelRecommendation.recommended;
  const sentinelRecommendationReason = appSettings.sentinelEnabled
    ? sentinelRecommendation.reason
    : 'none';

  // Pre-fill form from URL params (coming from home, map, or venue pages)
  useEffect(() => {
    const streamer = searchParams.get('streamer');
    const copiedBrief = searchParams.get('contentBrief');
    if (copiedBrief && copiedBrief.length <= 5000) {
      try {
        const brief = readContentDelivery({ contentDelivery: JSON.parse(copiedBrief) });
        if (brief) setContentDelivery(brief);
      } catch { /* A malformed draft never changes the funded contract. */ }
    }
    const title = searchParams.get('title');
    const amount = searchParams.get('amount');
    const venueId = searchParams.get('venueId');
    const venueName = searchParams.get('venueName');
    const venueLabel = venueName || searchParams.get('venue') || '';
    const mode = searchParams.get('mode');
    const source = searchParams.get('source');
    const sparkType = searchParams.get('sparkType');
    if (sparkType === 'community') {
      setValue('sparkType', 'COMMUNITY');
      syncCommunitySparkPreset(false);
    } else if (sparkType === 'paid') {
      setValue('sparkType', 'PAID');
    }
    if (streamer) setValue('streamerTag', streamer);
    if (title) setValue('title', title);
    if (amount) {
      const parsedAmount = Number.parseInt(amount, 10);
      if (Number.isFinite(parsedAmount)) {
        setValue('amount', Math.max(5, parsedAmount));
      }
    }
    if (hasMapDareIntent) {
      // Explicit handoffs are pinned, even if the poster has cached GPS in another city.
      setValue('venueId', selectedMapPin?.venueId ?? '');
      setValue('isNearbyDare', true);
      setValue('missionMode', 'IRL');
      setValue('locationLabel', selectedMapPin?.label ?? '');
      setValue('discoveryRadiusKm', 0.5);
      setVenuePrefill(null);
    } else if (venueId || venueLabel) {
      setValue('venueId', venueId || '');
      setValue('isNearbyDare', true);
      setValue('locationLabel', venueLabel || 'Selected venue');
      setValue('discoveryRadiusKm', venueId ? 0.5 : 1);
      setVenuePrefill({
        id: venueId || 'venue-name-prefill',
        name: venueLabel || 'Selected venue',
        mode,
        source,
      });
    } else {
      setVenuePrefill(null);
      if (previousMapDareIntent.current) {
        setValue('venueId', '');
        setValue('locationLabel', '');
        setValue('discoveryRadiusKm', 5);
      }
    }
    previousMapDareIntent.current = hasMapDareIntent;
    if (isSprintMission) {
      setValue('sparkType', 'PAID');
      setValue('streamerTag', '');
      setValue('amount', 125);
      setValue('missionMode', 'IRL');
      setValue('missionTag', 'field-truth');
      setValue('isNearbyDare', true);
      setValue('discoveryRadiusKm', 0.5);
    }
  }, [hasMapDareIntent, isSprintMission, searchParams, selectedMapPin, setValue, syncCommunitySparkPreset]);



  useEffect(() => {
    if (hasMapDareIntent || watchVenueId) return;
    if (!watchIsNearbyDare) return;
    if (!geoSupported || geoLoading || coordinates || geoError) return;
    requestLocation();
  }, [hasMapDareIntent, watchVenueId, watchIsNearbyDare, geoSupported, geoLoading, coordinates, geoError, requestLocation]);

  useEffect(() => {
    if (!isCommunitySpark) {
      return;
    }

    syncCommunitySparkPreset(false);
  }, [isCommunitySpark, syncCommunitySparkPreset]);

  useEffect(() => {
    let cancelled = false;

    async function loadSettings() {
      try {
        const response = await fetch('/api/settings');
        const payload = await response.json();

        if (!response.ok || !payload?.success || cancelled) {
          return;
        }

        setContentRightsReleased(payload.data?.contentRightsReleased === true);
        setAppSettings({
          sentinelEnabled: payload.data?.sentinelEnabled !== false,
          sentinelPausedReason: payload.data?.sentinelPausedReason ?? null,
        });
      } catch (error) {
        console.error('[CREATE] Failed to load public settings:', error);
      }
    }

    void loadSettings();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (isCommunitySpark) {
      if (watchRequireSentinel) {
        setValue('requireSentinel', false, { shouldDirty: false, shouldTouch: false });
      }
      return;
    }

    if (!appSettings.sentinelEnabled && watchRequireSentinel) {
      setValue('requireSentinel', false, { shouldDirty: false, shouldTouch: false });
      return;
    }

    if (dirtyFields.requireSentinel) {
      return;
    }

    if (watchRequireSentinel !== isSentinelRecommended) {
      setValue('requireSentinel', isSentinelRecommended, { shouldDirty: false, shouldTouch: false });
    }
  }, [
    appSettings.sentinelEnabled,
    dirtyFields.requireSentinel,
    isCommunitySpark,
    isSentinelRecommended,
    setValue,
    watchRequireSentinel,
  ]);

  useEffect(() => {
    if (!isSentinelRecommended) {
      return;
    }

    if (recommendationTrackedRef.current === sentinelRecommendationReason) {
      return;
    }

    recommendationTrackedRef.current = sentinelRecommendationReason;
    trackClientEvent('sentinel_recommended_shown', {
      recommended: true,
      selected: watchRequireSentinel,
      reason: sentinelRecommendationReason,
      source: 'create_form',
    });
  }, [isSentinelRecommended, sentinelRecommendationReason, watchRequireSentinel]);

  // Balance check for FundButton (skip in simulation mode)
  const requiredAmount = !isCommunitySpark && watchAmount ? parseUnits(String(watchAmount), 6) : BigInt(0);
  const hasInsufficientBalance = !isCommunitySpark && !isSimulationMode && isConnected && usdcBalance !== undefined && usdcBalance < requiredAmount;
  const formattedBalance = usdcBalance ? formatUnits(usdcBalance, 6) : '0';
  const missionObjective = String(watchTitle ?? '').trim();
  const hasMissionObjective = missionObjective.length >= 3;
  const targetTag = String(watchStreamerTag ?? '').trim().toLowerCase();
  const needsFixedTarget = !isCommunitySpark && !isSimulationMode && !isSprintMission;
  const hasFixedTarget = /^@[a-z0-9_]+$/.test(targetTag) && !['@open', '@everyone', '@anyone', '@all'].includes(targetTag);
  const hasRewardReady = isCommunitySpark || normalizedWatchAmount >= 5;
  const hasDeadlineReady = activeContentDelivery ? Boolean(readContentDelivery({ contentDelivery: activeContentDelivery })) : Number.isFinite(Number(watchTimeValue)) && Number(watchTimeValue) >= 1;
  const hasLocationReady = hasMapDareIntent
    ? Boolean(selectedMapPin)
    : !watchIsNearbyDare || Boolean(watchVenueId) || Boolean(dareCoordinates);
  const hasWalletReady = isConnected && Boolean(address);
  const settlementReady =
    isCommunitySpark ||
    isSimulationMode ||
    (paymentReadiness.state === 'ready' && isOnchainContractsReady && hasRewardReady && !hasInsufficientBalance);
  const launchBlocker = !isCommunitySpark && !isSimulationMode && paymentReadiness.state !== 'ready'
    ? paymentReadiness.state === 'checking' ? 'Checking payment setup before funding.' : 'Paid dares are temporarily unavailable. You can keep editing this draft.'
    : needsFixedTarget && !hasFixedTarget
    ? 'Choose the verified recipient before funding. Open-to-anyone cash rewards are paused.'
    : activeContentDelivery && !contentRightsReleased
    ? 'Content commissions are not open yet. You can prepare a draft; funding opens after usage terms are reviewed.'
    : !hasMissionObjective
    ? 'Add a mission objective before launch.'
    : !hasWalletReady
      ? 'Connect wallet from the top bar to launch.'
      : !hasLocationReady
        ? hasMapDareIntent
          ? 'Choose a valid dare pin on the map before posting.'
          : geoLoading
          ? 'Waiting for location capture.'
          : 'Enable location, pick a venue, or turn off nearby discovery.'
        : !hasRewardReady
          ? 'Set a reward of at least 5 USDC.'
          : !hasDeadlineReady
            ? (activeContentDelivery ? 'Complete the content brief and deadline.' : 'Set a valid time limit.')
            : !isCommunitySpark && !isSimulationMode && !isOnchainContractsReady
              ? 'Contract configuration is missing in this environment.'
              : hasInsufficientBalance
                ? `Add ${watchAmount || 0} USDC or lower the bounty.`
                : null;
  const launchGateLabel = !isCommunitySpark && !isSimulationMode && paymentReadiness.state !== 'ready'
    ? 'Funding unavailable'
    : needsFixedTarget && !hasFixedTarget
    ? 'Choose recipient'
    : activeContentDelivery && !contentRightsReleased
    ? 'Content Launch Pending'
    : !hasMissionObjective
    ? 'Add Mission'
    : !hasWalletReady
      ? 'Connect Wallet'
      : !hasLocationReady
        ? hasMapDareIntent
          ? 'Choose Pin'
          : geoLoading
          ? 'Capturing Location'
          : 'Location Needed'
        : !hasRewardReady
          ? 'Set Reward'
          : !hasDeadlineReady
            ? 'Set Deadline'
            : !settlementReady
              ? hasInsufficientBalance
                ? 'Insufficient Balance'
                : 'Launch Locked'
              : 'Ready';
  const canLaunchDare = !launchBlocker;
  const launchReadinessItems = [
    {
      label: 'Mission',
      value: hasMissionObjective ? 'Ready' : 'Needed',
      icon: Zap,
      ready: hasMissionObjective,
    },
    {
      label: 'Wallet',
      value: hasWalletReady ? 'Connected' : 'Connect',
      icon: Wallet,
      ready: hasWalletReady,
    },
    {
      label: 'Location',
      value: hasMapDareIntent
        ? selectedMapPin ? 'Map pin' : 'Choose pin'
        : watchVenueId
        ? 'Venue pin'
        : !watchIsNearbyDare
          ? 'Off'
          : coordinates
            ? 'Captured'
            : geoLoading
              ? 'Capturing'
              : 'Needed',
      icon: MapPin,
      ready: hasLocationReady,
    },
    {
      label: 'Launch',
      value: canLaunchDare ? 'Ready' : launchGateLabel,
      icon: ShieldCheck,
      ready: canLaunchDare,
    },
  ];

  // Debug: log validation errors
  const onError = (errors: FieldErrors<FormData>) => {
    console.log('[CREATE] Validation errors:', errors);
  };

  const requireSentinelField = register('requireSentinel', {
    onChange: (event) => {
      const selected = Boolean((event.target as HTMLInputElement).checked);
      trackClientEvent('sentinel_opt_in_toggled', {
        recommended: sentinelRecommendationReason !== 'none',
        selected,
        reason: getSentinelReasonForSelection({
          recommendedReason: sentinelRecommendationReason,
          selected,
        }),
        source: 'create_form',
      });
    },
  });

  const handleNearbyToggle = useCallback(() => {
    if (hasMapDareIntent) return;
    const nextValue = !watchIsNearbyDare;
    setValue('isNearbyDare', nextValue, { shouldDirty: true, shouldTouch: true });

    if (nextValue && !coordinates && !watchVenueId) {
      requestLocation();
    }

    haptic(nextValue ? 'success' : 'tap');
    trigger('click');
  }, [coordinates, hasMapDareIntent, haptic, requestLocation, setValue, trigger, watchIsNearbyDare, watchVenueId]);

  const onSubmit = async (data: FormData) => {
    trigger('fund');
    console.log('[CREATE] Form submitted with data:', data);

    if (launchBlocker) {
      trigger('error');
      toast({
        variant: 'destructive',
        title: 'Launch Not Ready',
        description: launchBlocker,
      });
      return;
    }

    setIsSubmitting(true);
    setSuccessData(null);
    setApprovalStatus('idle');

    try {
      const connectedWallet = address?.toLowerCase();
      const submitAsCommunitySpark = data.sparkType === 'COMMUNITY';
      const selectedSentinel = submitAsCommunitySpark ? false : Boolean(data.requireSentinel);
      if (!connectedWallet) {
        throw new Error('Connect your wallet before deploying a dare');
      }
      if (hasMapDareIntent && !selectedMapPin) {
        throw new Error('Choose a valid dare pin on the map before posting.');
      }
      if (isSprintMission && isSimulationMode) {
        throw new Error('Verified Field Sprint missions require real Base escrow. Switch simulation mode off before funding.');
      }
      if (isSprintMission && !data.venueId) {
        throw new Error('Choose an exact BaseDare place in the Sprint Runner before funding this mission.');
      }

      if (contentDelivery && !submitAsCommunitySpark && !isSprintMission && !readContentDelivery({ contentDelivery })) {
        throw new Error('Complete the content format, acceptance criteria and deadline before funding.');
      }
      let walletAuthHeaders: Record<string, string> | undefined;
      if (!sessionToken || !sessionWallet || sessionWallet !== connectedWallet) {
        const cachedAuth = readStoredBountyCreateAuth(connectedWallet);
        const issuedAt = cachedAuth?.issuedAt ?? new Date().toISOString();
        const signature =
          cachedAuth?.signature ??
          (await signMessageAsync({
            message: buildBountyCreateMessage({
              walletAddress: connectedWallet,
              issuedAt,
            }),
          }));

        if (!cachedAuth) {
          persistBountyCreateAuth({
            walletAddress: connectedWallet,
            issuedAt,
            signature: String(signature),
          });
        }

        walletAuthHeaders = {
          'x-basedare-bounty-wallet': connectedWallet,
          'x-basedare-bounty-signature': String(signature),
          'x-basedare-bounty-issued-at': issuedAt,
        };
      }

      let uploadedDareImage = dareImage;
      if (dareImage?.file && (!dareImage.uploadedUrl || !dareImage.uploadedCid)) {
        setIsUploadingImage(true);
        setImageError(null);

        const uploadFormData = new FormData();
        uploadFormData.append('file', dareImage.file);
        uploadFormData.append('walletAddress', connectedWallet);

        const uploadHeaders: Record<string, string> = {
          ...(walletAuthHeaders ?? {}),
        };

        if (sessionToken) {
          uploadHeaders.Authorization = `Bearer ${sessionToken}`;
        }

        const uploadResponse = await fetch('/api/upload/dare-image', {
          method: 'POST',
          headers: uploadHeaders,
          body: uploadFormData,
        });

        const uploadPayload = await uploadResponse.json().catch(() => null) as {
          success?: boolean;
          error?: string;
          data?: { url: string; cid: string };
        } | null;

        if (!uploadResponse.ok || !uploadPayload?.success || !uploadPayload.data) {
          throw new Error(uploadPayload?.error || 'Failed to upload dare image');
        }

        uploadedDareImage = {
          ...dareImage,
          uploadedUrl: uploadPayload.data.url,
          uploadedCid: uploadPayload.data.cid,
        };
        setDareImage(uploadedDareImage);
      }

      const isNearbyDareEnabled = hasMapDareIntent || submitAsCommunitySpark || isSprintMission || Boolean(data.isNearbyDare);
      const targetVenueId = selectedMapPin ? selectedMapPin.venueId ?? undefined : data.venueId || undefined;
      const result = await submitBountyCreation(
        {
          title: data.title,
          amount: submitAsCommunitySpark ? 0 : isSprintMission ? 125 : data.amount,
          sparkType: isSprintMission ? 'PAID' : data.sparkType,
          streamerTag: submitAsCommunitySpark ? '@everyone' : isSprintMission ? '' : data.streamerTag,
          streamId: data.streamId ?? 'dev-stream-001',
          missionMode: hasMapDareIntent || submitAsCommunitySpark || isSprintMission ? 'IRL' : data.missionMode ?? 'IRL',
          missionTag: submitAsCommunitySpark ? 'community' : isSprintMission ? 'field-truth' : (data.missionTag || 'other'),
          isNearbyDare: isNearbyDareEnabled,
          latitude: isNearbyDareEnabled ? dareCoordinates?.lat : undefined,
          longitude: isNearbyDareEnabled ? dareCoordinates?.lng : undefined,
          locationLabel: data.locationLabel || selectedMapPin?.label || undefined,
          discoveryRadiusKm: selectedMapPin ? 0.5 : data.discoveryRadiusKm ?? 5,
          venueId: targetVenueId,
          // A raw pin uses the existing coordinate-only Create flow. MAP remains
          // reserved for a canonical venue, validated server-side as before.
          creationContext: targetVenueId ? 'MAP' : 'CREATE',
          imageUrl: uploadedDareImage?.uploadedUrl,
          imageCid: uploadedDareImage?.uploadedCid,
          requireSentinel: selectedSentinel,
          stakerAddress: connectedWallet,
          outcomeContract: {
            ...(!submitAsCommunitySpark && !isSprintMission && contentDelivery ? { contentDelivery } : {}),
            family: isSprintMission ? 'FIELD_TRUTH' : undefined,
            buyerQuestion: isSprintMission ? sprintBuyerQuestion : data.title,
            maximumObservationAgeHours: isSprintMission && Number.isFinite(sprintFreshnessHours)
              ? sprintFreshnessHours
              : undefined,
          },
        },
        {
          sessionToken,
          authHeaders: walletAuthHeaders,
          isSimulationMode,
          publicClient,
          writeContractAsync,
          onApprovalStatusChange: setApprovalStatus,
        }
      );

      if (isSprintMission && sprintId && !result.simulated && !result.syncPending) {
        const linkResponse = await fetch('/api/admin/field-sprints', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-moderator-wallet': connectedWallet,
          },
          body: JSON.stringify({
            action: 'LINK_MISSION',
            sprintId,
            ordinal: sprintOrdinal,
            dareId: result.dareId,
          }),
        });
        const linkPayload = await linkResponse.json().catch(() => null) as { success?: boolean; error?: string } | null;
        if (!linkResponse.ok || !linkPayload?.success) {
          setSprintLinkState('repair-needed');
          toast({
            variant: 'destructive',
            title: 'ESCROW FUNDED — LINK NEEDS REPAIR',
            description: linkPayload?.error || 'Return to the Sprint Runner and link this Dare ID manually.',
            duration: 9000,
          });
        } else {
          setSprintLinkState('linked');
        }
      } else if (isSprintMission && result.syncPending) {
        setSprintLinkState('repair-needed');
      }

      trigger('success');
      setSuccessData(result);

      trackClientEvent('sentinel_dare_created', {
        recommended: sentinelRecommendationReason !== 'none',
        selected: selectedSentinel,
        reason: getSentinelReasonForSelection({
          recommendedReason: sentinelRecommendationReason,
          selected: selectedSentinel,
        }),
        source: 'create_form',
      });

      if (result.isNearbyDare && !hasMapDareIntent) clearLocation();

      toast({
        title: result.isCommunitySpark
          ? 'Free challenge live'
          : result.syncPending
          ? '⏳ ONCHAIN DEPLOYED'
          : result.simulated
            ? '🧪 SIMULATION SUCCESS'
            : '✅ CONTRACT DEPLOYED',
        description: result.isCommunitySpark
          ? 'Free proof mission is live for people nearby.'
          : result.syncPending
          ? `Tx ${result.txHash?.slice(0, 10)}... landed. Syncing dare record now.`
          : `Dare ID: ${result.dareId}`,
        duration: 6000,
      });
      reset();
      if (selectedMapPin) {
        setValue('venueId', selectedMapPin.venueId ?? '');
        setValue('locationLabel', selectedMapPin.label);
        setValue('discoveryRadiusKm', 0.5);
      }
      setDareImage(null);
      setImageError(null);

    } catch (error: unknown) {
      trigger('error');
      const message = error instanceof Error ? error.message : 'Network error';
      toast({
        variant: 'destructive',
        title: 'Deploy Failed',
        description: message,
      });
    } finally {
      setIsUploadingImage(false);
      setIsSubmitting(false);
      setApprovalStatus('idle');
    }
  };

  const handleDareImageSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    const connectedWallet = address?.toLowerCase();
    if (!connectedWallet) {
      setImageError('Connect your wallet before uploading a cover image.');
      event.target.value = '';
      return;
    }

    if (!file.type.startsWith('image/')) {
      setImageError('Please choose a JPG, PNG, or GIF image.');
      event.target.value = '';
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setImageError('Image file is too large. Max size is 5MB.');
      event.target.value = '';
      return;
    }
    setImageError(null);

    setDareImage((current) => {
      if (current?.previewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(current.previewUrl);
      }

      return {
        previewUrl: URL.createObjectURL(file),
        file,
      };
    });

    event.target.value = '';
  };

  const clearDareImage = () => {
    if (dareImage?.previewUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(dareImage.previewUrl);
    }
    setDareImage(null);
    setImageError(null);
    if (imageInputRef.current) {
      imageInputRef.current.value = '';
    }
  };

  useEffect(() => {
    return () => {
      if (dareImage?.previewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(dareImage.previewUrl);
      }
    };
  }, [dareImage]);

  return (
    <div className="relative flex min-h-screen flex-col px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] bd-page-top md:px-8">
      <LiquidBackground performanceMode="quiet" veilOpacity={0.72} />
      <div className="fixed inset-0 z-10 pointer-events-none hidden md:block"><GradualBlurOverlay /></div>
      <div className="pointer-events-none fixed inset-0 z-10 bg-[radial-gradient(circle_at_50%_0%,rgba(168,85,247,0.08),transparent_36%),linear-gradient(180deg,rgba(0,0,0,0.12),rgba(0,0,0,0.34))] md:hidden" />

      <div className="container mx-auto px-2 md:px-6 relative z-10 max-w-4xl flex-grow">

        {/* HEADER */}
        <div className="mb-6 text-center md:mb-12">
          {/* Contact button - top right on mobile, integrated on desktop */}
          <div className="flex justify-end mb-4 md:absolute md:right-6 md:top-0">
            <ContactButton />
          </div>

          <h1 className="mb-3 text-4xl font-display font-black uppercase italic tracking-tighter md:mb-4 md:text-7xl">
            {isVenueSignalCheckout ? 'FUND' : 'CREATE'}{' '}
            <span className="text-[#f5c518] drop-shadow-[0_0_18px_rgba(245,197,24,0.22)]">
              {isVenueSignalCheckout ? 'SIGNAL' : isCommunitySpark ? 'CHALLENGE' : 'DARE'}
            </span>
          </h1>
          <p className="text-gray-400 font-mono tracking-widest uppercase text-[10px] md:text-sm px-4">
            {isVenueSignalCheckout
              ? 'Turn this venue into a funded proof dare'
              : isCommunitySpark
              ? 'Create a free challenge at a real place'
              : 'Set the dare, reward, proof, and deadline'}
          </p>

          <div className="mx-auto mt-5 max-w-2xl rounded-[22px] border border-white/[0.08] bg-white/[0.03] px-4 py-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_14px_28px_rgba(0,0,0,0.18)] md:mt-6">
            <p className="text-center text-[9px] font-black uppercase tracking-[0.26em] text-white/38 md:text-[10px]">
              {isCommunitySpark ? 'How your challenge works' : 'What you’re funding'}
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[10px] font-black uppercase tracking-[0.14em] text-white/55">
              {(isCommunitySpark
                ? ['Share a challenge', 'People take part', 'Evidence is checked', 'Activity is recorded']
                : ['Fund a dare', 'Someone shows up', 'Evidence is checked', 'They get paid', 'You get the receipt']).map((beat, index) => (
                <span key={beat} className="inline-flex items-center gap-2">
                  {index > 0 ? <span className="text-[#f5c518]/55">→</span> : null}
                  {beat}
                </span>
              ))}
            </div>
            {!isCommunitySpark && !isSimulationMode ? <PaidAvailability /> : null}
            {!isCommunitySpark && <div className="mt-3 border-t border-white/[0.06] pt-3 text-center">
              <Link
                href={invoiceRequestHref}
                className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-[#f5c518]/75 transition hover:text-[#ffe785]"
              >
                Business without crypto? Request an invoice
                <span aria-hidden="true">→</span>
              </Link>
            </div>}
          </div>
        </div>

        {hasMapDareIntent && (
          <div className={`mb-5 flex flex-wrap items-center gap-3 rounded-[22px] border px-4 py-3 md:mb-7 md:px-5 ${selectedMapPin ? 'border-cyan-300/20 bg-cyan-400/[0.08]' : 'border-amber-300/25 bg-amber-300/[0.08]'}`} aria-label="Selected dare location">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-cyan-300/20 bg-black/20 text-cyan-100"><MapPin className="h-5 w-5" aria-hidden="true" /></span>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-black uppercase tracking-widest text-cyan-100/75">{selectedMapPin ? 'Map pin selected' : 'Map pin unavailable'}</p>
              {selectedMapPin ? <>
                <p className="mt-1 break-words text-base font-black text-white">{selectedMapPin.label}</p>
                <p className="mt-1 text-xs leading-5 text-white/65">{selectedMapPin.lat.toFixed(5)}, {selectedMapPin.lng.toFixed(5)} · Your device location is not needed.</p>
              </> : <p role="status" className="mt-1 text-sm text-amber-100">Choose a valid pin again before posting this dare.</p>}
            </div>
            <Link href={choosePinHref} className="inline-flex min-h-11 items-center text-xs font-bold text-cyan-100 underline underline-offset-4">Choose another pin →</Link>
          </div>
        )}

        {!hasMapDareIntent && venuePrefill && (
          <div className="mb-5 rounded-[22px] border border-cyan-400/18 bg-[linear-gradient(180deg,rgba(34,211,238,0.12)_0%,rgba(10,12,22,0.74)_100%)] px-4 py-4 shadow-[0_18px_40px_rgba(0,0,0,0.24),inset_0_1px_0_rgba(255,255,255,0.08)] md:mb-7 md:px-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-cyan-300/20 bg-cyan-400/10 text-cyan-100">
                  <MapPin className="h-5 w-5" />
                </span>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-[0.24em] text-cyan-100/70">
                    Venue locked
                  </div>
                  <div className="mt-1 text-base font-black text-white">
                    {venuePrefill.name}
                  </div>
                  <p className="mt-1 text-xs leading-5 text-white/54">
                    {isVenueSignalCheckout
                      ? 'This drop will attach to the venue memory layer and route proof back to the map.'
                      : 'This mission attaches to the venue record directly, so the funder does not need to share their own location.'}
                  </p>
                </div>
              </div>
              <span className="inline-flex w-fit rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-white/60">
                {venuePrefill.mode === 'venue-activation' ? 'activation' : isVenueSignalCheckout ? 'funded drop' : 'challenge'}
              </span>
            </div>
            {isVenueSignalCheckout ? (
              <div className="mt-4 grid gap-2 sm:grid-cols-3">
                {[
                  {
                    label: 'Reward',
                    value: checkoutRewardLabel,
                    icon: Wallet,
                    className: 'border-[#f5c518]/18 bg-[#f5c518]/[0.075] text-[#f8dd72]',
                  },
                  {
                    label: 'Window',
                    value: checkoutWindowLabel,
                    icon: Clock,
                    className: 'border-purple-300/18 bg-purple-500/[0.075] text-purple-100',
                  },
                  {
                    label: 'Proof',
                    value: checkoutProofLabel,
                    icon: CheckCircle,
                    className: 'border-cyan-300/18 bg-cyan-500/[0.075] text-cyan-100',
                  },
                ].map((item) => {
                  const Icon = item.icon;

                  return (
                    <div
                      key={item.label}
                      className={`rounded-[18px] border px-3 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),inset_0_-10px_14px_rgba(0,0,0,0.18)] ${item.className}`}
                    >
                      <div className="flex items-center gap-2 text-[9px] font-black uppercase tracking-[0.2em] opacity-70">
                        <Icon className="h-3.5 w-3.5" />
                        {item.label}
                      </div>
                      <p className="mt-2 truncate text-sm font-black uppercase tracking-[0.08em] text-white">
                        {item.value}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        )}

        {/* SUCCESS STATE - Liquid Glass */}
        {successData && (
          <div className={`mb-6 md:mb-8 p-4 md:p-6 rounded-xl md:rounded-2xl backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] ${successData.awaitingClaim
            ? 'bg-yellow-500/10 border border-yellow-500/20'
            : 'bg-green-500/10 border border-green-500/20'
            }`}>
            <div className="flex items-start md:items-center gap-3 md:gap-4">
              <div className={`w-10 h-10 md:w-12 md:h-12 rounded-full flex items-center justify-center flex-shrink-0 ${successData.awaitingClaim ? 'bg-yellow-500/20' : 'bg-green-500/20'
                }`}>
                {successData.awaitingClaim ? (
                  <AlertTriangle className="w-5 h-5 md:w-6 md:h-6 text-yellow-400" />
                ) : (
                  <CheckCircle className="w-5 h-5 md:w-6 md:h-6 text-green-400" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <h3 className={`text-base md:text-xl font-black uppercase tracking-wider ${successData.awaitingClaim ? 'text-yellow-400' : 'text-green-400'
                  }`}>
                  {successData.awaitingClaim
                    ? 'Awaiting Claim'
                    : successData.isCommunitySpark
                      ? 'Free challenge live'
                    : successData.syncPending
                      ? 'Payment confirmation pending'
                    : successData.simulated
                      ? 'Simulation Success'
                      : 'Dare funded'}
                </h3>
                <p className={`text-xs md:text-sm font-mono mt-1 truncate ${successData.awaitingClaim ? 'text-yellow-400/80' : 'text-green-400/80'
                  }`}>
                  {successData.awaitingClaim
                    ? `Escrowed for ${successData.streamerTag}`
                    : successData.isCommunitySpark
                      ? 'Open community mission - proof builds the local grid.'
                    : successData.syncPending
                      ? `Payment sent · do not pay again: ${successData.txHash?.slice(0, 12)}...`
                    : successData.streamerTag
                      ? `Dare ID: ${successData.dareId}`
                      : 'Open dare - anyone can complete!'}
                </p>
              </div>
              {successData.simulated && !successData.awaitingClaim && !successData.isCommunitySpark && (
                <span className="hidden md:inline-flex ml-auto px-3 py-1 text-xs font-mono uppercase bg-yellow-500/20 text-yellow-400 rounded-full border border-yellow-500/30">
                  Testnet
                </span>
              )}
              {successData.isCommunitySpark && (
                <span className="hidden md:inline-flex ml-auto px-3 py-1 text-xs font-mono uppercase bg-emerald-500/20 text-emerald-300 rounded-full border border-emerald-500/30">
                  Free challenge
                </span>
              )}
            </div>

            {/* Awaiting Claim - Show Invite Link */}
            {successData.awaitingClaim && successData.inviteLink && (
              <div className="mt-4 md:mt-6 space-y-3 md:space-y-4">
                <div className="p-3 md:p-4 bg-black/30 rounded-xl border border-white/10">
                  <p className="text-[10px] md:text-xs text-gray-400 uppercase tracking-wider mb-2">
                    Share with {successData.streamerTag}
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-2 md:px-3 py-2 bg-black/40 rounded-lg text-xs md:text-sm text-yellow-400 font-mono truncate">
                      {typeof window !== 'undefined' ? `${window.location.origin}${successData.inviteLink}` : successData.inviteLink}
                    </code>
                    <button
                      onClick={() => {
                        trigger('click');
                        const fullUrl = `${window.location.origin}${successData.inviteLink}`;
                        navigator.clipboard.writeText(fullUrl);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 2000);
                      }}
                      className="p-2 bg-yellow-500/20 hover:bg-yellow-500/30 rounded-lg transition-colors flex-shrink-0"
                    >
                      {copied ? (
                        <CheckCircle className="w-4 h-4 md:w-5 md:h-5 text-green-400" />
                      ) : (
                        <Copy className="w-4 h-4 md:w-5 md:h-5 text-yellow-400" />
                      )}
                    </button>
                  </div>
                </div>

                <ShareComposerButton
                  title="Live BaseDare invite"
                  streamerTag={successData.streamerTag}
                  inviteUrl={typeof window !== 'undefined' ? `${window.location.origin}${successData.inviteLink}` : successData.inviteLink}
                  placeName={successData.locationLabel}
                  status="invite"
                  buttonLabel="Share Invite"
                />

                {/* Refund Deadline */}
                {successData.claimDeadline && (
                  <p className="text-[10px] md:text-xs text-gray-500 text-center font-mono">
                    Auto-refund if unclaimed by{' '}
                    {new Date(successData.claimDeadline).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </p>
                )}
              </div>
            )}

            {/* Normal Success - Show Share Link */}
            {!successData.awaitingClaim && successData.shortId && !successData.syncPending && (!successData.simulated || successData.isCommunitySpark) && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <DareShareButton shortId={successData.shortId} title={watchTitle || 'BaseDare challenge'} />
                <a
                  href={`/dare/${successData.shortId}`}
                  className="text-sm text-purple-400 hover:text-purple-300 font-mono transition-colors"
                >
                  View dare →
                </a>
              </div>
            )}
          </div>
        )}

        {isSprintMission ? (
          <div className="mb-6 rounded-2xl border border-[#f5c518]/25 bg-[#f5c518]/8 p-4 text-sm text-white/70">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#ffe36a]">Verified Field Sprint · Mission {sprintOrdinal}</p>
            <p className="mt-2 font-bold">This creates one real, location-bound $125 Field Truth escrow. Select the exact place before funding.</p>
            <p className="mt-1 text-xs text-white/45">$120 goes to the independent contributor after accepted proof; $5 is the settlement fee. The buyer question and freshness window are locked.</p>
            {sprintLinkState === 'linked' ? <p className="mt-2 text-xs font-black text-emerald-300">Escrow linked to the Sprint Runner.</p> : null}
            {sprintLinkState === 'repair-needed' && successData ? <p className="mt-2 text-xs font-black text-orange-200">The on-chain action landed, but the Runner link needs repair with Dare ID {successData.dareId}.</p> : null}
            {successData ? <Link href="/admin/field-sprints" className="mt-3 inline-flex text-xs font-black text-cyan-200 underline decoration-cyan-300/40 underline-offset-4">Return to Sprint Runner →</Link> : null}
          </div>
        ) : null}

        {/* FORM */}
        <form onSubmit={handleSubmit(onSubmit, onError)}>
          <input type="hidden" {...register('sparkType')} />
          <input type="hidden" {...register('venueId')} />
          <input type="hidden" {...register('discoveryRadiusKm', { valueAsNumber: true })} />
          {/* Error Summary - Liquid Glass Style */}
          {Object.keys(errors).length > 0 && (
            <div className="mb-4 md:mb-6 p-3 md:p-4 rounded-xl backdrop-blur-xl bg-red-500/10 border border-red-500/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <p className="text-red-400 font-bold text-xs md:text-sm mb-2">Please fix the following:</p>
              <ul className="list-disc list-inside text-red-400/80 text-xs md:text-sm space-y-1">
                {errors.streamerTag && <li>{errors.streamerTag.message}</li>}
                {errors.title && <li>{errors.title.message}</li>}
                {errors.amount && <li>{errors.amount.message}</li>}
                {errors.timeValue && <li>{errors.timeValue.message}</li>}
              </ul>
            </div>
          )}

          {/* Apple Liquid Glass Card */}
          <div className="relative">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-2 rounded-[1.75rem] bg-[radial-gradient(circle_at_top,rgba(250,204,21,0.12),transparent_34%),radial-gradient(circle_at_18%_20%,rgba(168,85,247,0.14),transparent_32%),radial-gradient(circle_at_82%_78%,rgba(56,189,248,0.08),transparent_28%)] blur-2xl md:-inset-3 md:rounded-[2rem]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-2xl border border-white/[0.08] shadow-[0_0_0_1px_rgba(255,255,255,0.03),0_0_45px_rgba(168,85,247,0.08),0_0_70px_rgba(250,204,21,0.05)] md:rounded-3xl"
            />
            <div className="relative overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4 shadow-[0_8px_32px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-xl md:rounded-3xl md:p-9 md:backdrop-blur-2xl">
              {/* Liquid glass gradient overlay */}
              <div className="absolute inset-0 bg-gradient-to-b from-white/[0.04] via-transparent to-black/30 pointer-events-none rounded-2xl md:rounded-3xl" />
              {/* Top highlight line */}
              <div className="absolute top-0 left-4 right-4 md:left-0 md:right-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent" />
              {/* Golden accent line */}
              <div className="absolute top-[1px] left-1/4 right-1/4 h-px bg-gradient-to-r from-transparent via-[#FACC15]/40 to-transparent" />
              <div className="space-y-5 md:space-y-9">

              {/* 0. RAIL TYPE */}
              <div className="space-y-3">
                <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
                  <label className="flex items-center gap-2 text-xs md:text-sm font-bold text-[#FACC15] uppercase tracking-widest">
                    <Zap className="w-3.5 h-3.5 md:w-4 md:h-4" /> Reward Type
                  </label>
                  <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-white/35">
                    Paid or free
                  </p>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {[
                    {
                      key: 'PAID' as const,
                      eyebrow: 'USDC escrow',
                      title: isVenueSignalCheckout ? 'Funded Drop' : 'Paid Dare',
                      body: isVenueSignalCheckout
                        ? 'Put USDC behind this venue so someone shows up and submits checked evidence.'
                        : 'Fund a dare with a real payout.',
                    },
                    {
                      key: 'COMMUNITY' as const,
                      eyebrow: 'Free / pro bono',
                      title: 'Free challenge',
                      body: 'Local help, meetups, cleanups, or crowd energy. No USDC.',
                    },
                  ].map((option) => {
                    const active = watchSparkType === option.key;
                    return (
                      <button
                        key={option.key}
                        type="button"
                        onClick={() => handleSparkTypeChange(option.key)}
                        className={`group relative overflow-hidden rounded-[22px] border p-4 text-left transition-all md:p-5 ${
                          active
                            ? option.key === 'COMMUNITY'
                              ? 'border-emerald-300/28 bg-emerald-500/[0.09] shadow-[0_0_26px_rgba(16,185,129,0.1),inset_0_1px_0_rgba(255,255,255,0.1)]'
                              : 'border-[#f5c518]/32 bg-[#f5c518]/[0.08] shadow-[0_0_26px_rgba(245,197,24,0.1),inset_0_1px_0_rgba(255,255,255,0.1)]'
                            : 'border-white/[0.08] bg-white/[0.025] hover:border-white/[0.16] hover:bg-white/[0.04]'
                        }`}
                      >
                        <span className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-white/22 to-transparent" />
                        <span className={`text-[10px] font-black uppercase tracking-[0.24em] ${
                          active
                            ? option.key === 'COMMUNITY'
                              ? 'text-emerald-200'
                              : 'text-[#f8dd72]'
                            : 'text-white/38'
                        }`}>
                          {option.eyebrow}
                        </span>
                        <span className="mt-2 block text-lg font-black text-white md:text-xl">
                          {option.title}
                        </span>
                        <span className="mt-2 block text-xs leading-5 text-white/52 md:text-sm">
                          {option.body}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 1. TARGET (Optional) */}
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-xs md:text-sm font-bold text-purple-400 uppercase tracking-widest">
                  <Users className="w-3.5 h-3.5 md:w-4 md:h-4" /> Target <span className="text-gray-500 text-[9px] md:text-[10px] font-normal lowercase">{needsFixedTarget ? '(required for cash)' : '(optional)'}</span>
                </label>
                <input
                  {...register('streamerTag')}
                  placeholder={isCommunitySpark ? '@everyone locked for public community proof' : '@verified_username'}
                  disabled={isCommunitySpark}
                  className={`${dentInputClass} h-12 w-full rounded-xl pl-4 text-base font-bold text-white placeholder:text-white/20 transition-all focus:border-purple-500/50 focus:bg-white/[0.05] focus:outline-none md:h-16 md:pl-6 md:text-xl`}
                />
                <p className="text-[10px] md:text-xs text-gray-500 font-mono">
                  {isCommunitySpark
                    ? 'Open by default so anyone nearby can join.'
                    : needsFixedTarget ? 'The verified recipient is bound when funds enter escrow. Open paid claims are paused.' : 'Simulation or a managed draft does not promise a live payout.'}
                </p>
                {errors.streamerTag && (
                  <p className="text-red-400 text-xs md:text-sm">{errors.streamerTag.message}</p>
                )}
              </div>

              {/* 2. MISSION */}
              <div className="space-y-3">
                <div className="flex justify-between items-end gap-2">
                  <label className="flex items-center gap-2 text-xs md:text-sm font-bold text-purple-400 uppercase tracking-widest">
                    <Zap className="w-3.5 h-3.5 md:w-4 md:h-4" /> Dare Objective
                  </label>
                  <span className="text-[9px] md:text-[10px] text-gray-500 font-mono whitespace-nowrap">IDEAS ↓</span>
                </div>
                <DareGenerator
                  onSelect={handleGeneratorSelect}
                  shouldAutoFillTitle={!watchTitle || watchTitle.trim() === ''}
                  onContextChange={handleGeneratorContextChange}
                  venueName={selectedMapPin?.venueId ? selectedMapPin.label : venuePrefill?.name ?? null}
                  isCommunitySpark={isCommunitySpark}
                />
                <textarea
                  {...register('title')}
                  placeholder="Describe the dare in detail..."
                  style={{ minHeight: 128 }}
                  className="bd-dent-surface min-h-[112px] w-full resize-none rounded-xl border-white/[0.09] bg-[linear-gradient(145deg,rgba(12,10,18,0.98)_0%,rgba(16,14,24,0.95)_18%,rgba(32,24,44,0.88)_100%)] p-4 font-mono text-base text-white placeholder:text-white/20 backdrop-blur-xl transition-all focus:border-purple-400/45 focus:bg-[linear-gradient(145deg,rgba(14,12,22,0.99)_0%,rgba(18,16,28,0.96)_18%,rgba(36,27,50,0.9)_100%)] focus:outline-none md:min-h-[150px] md:p-6 md:text-lg md:backdrop-blur-2xl"
                />
                {errors.title && (
                  <p className="text-red-400 text-xs md:text-sm">{errors.title.message}</p>
                )}
              </div>

              {/* 2.25. COVER IMAGE */}
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-xs md:text-sm font-bold text-purple-400 uppercase tracking-widest">
                  <ImagePlus className="w-3.5 h-3.5 md:w-4 md:h-4" /> Cover Image <span className="text-gray-500 text-[9px] md:text-[10px] font-normal lowercase">(optional)</span>
                </label>
                <div className={`${dentGroupClass} rounded-xl p-4 md:p-5`}>
                  <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white">
                        {dareImage ? 'Custom cover uploaded' : 'Use your own image for this dare'}
                      </p>
                      <p className="text-[10px] font-mono text-gray-500 md:text-xs">
                        {dareImage
                          ? 'If you remove it, the dare will fall back to your profile image when available.'
                          : 'JPG, PNG, or GIF up to 5MB. If left empty, we fall back to your profile image.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={imageInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/jpg,image/gif"
                        className="hidden"
                        onChange={handleDareImageSelected}
                      />
                      <button
                        type="button"
                        onClick={() => imageInputRef.current?.click()}
                        disabled={isSubmitting}
                        className="inline-flex min-h-10 items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-4 py-2 text-xs font-black uppercase tracking-[0.28em] text-cyan-200 transition hover:bg-cyan-500/18 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        {dareImage ? 'Replace' : 'Upload'}
                      </button>
                      {dareImage && (
                        <button
                          type="button"
                          onClick={clearDareImage}
                          className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.03] px-4 py-2 text-xs font-black uppercase tracking-[0.22em] text-white/70 transition hover:bg-white/[0.06]"
                        >
                          <X className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                  {dareImage && (
                    <div className="mt-4 overflow-hidden rounded-xl border border-white/10 bg-black/30">
                      <img
                        src={dareImage.previewUrl}
                        alt="Dare cover preview"
                        className="h-40 w-full object-cover"
                      />
                    </div>
                  )}
                </div>
                {imageError && (
                  <p className="text-red-400 text-xs md:text-sm">{imageError}</p>
                )}
              </div>

              {!isCommunitySpark && !isSprintMission ? <ContentDeliveryFields released={contentRightsReleased} value={contentDelivery} onChange={setContentDelivery} /> : null}

              {/* 2.5. NEARBY DARE - Location-based discovery */}
              <div className="space-y-4">
                {/* Toggle */}
                <div className={`${dentGroupClass} flex items-center justify-between rounded-xl p-4`}>
                  <div className="flex items-center gap-3">
                    <MapPin className={`w-5 h-5 ${watchIsNearbyDare ? 'text-[#FACC15]' : 'text-gray-500'} transition-colors`} />
                    <div>
                      <p className={`text-sm font-bold ${watchIsNearbyDare ? 'text-[#FACC15]' : 'text-white'} transition-colors`}>
                        {hasMapDareIntent ? 'Dare location' : 'Show Nearby'}
                      </p>
                      <p className="text-[10px] font-mono text-gray-500 md:text-xs">
                        {hasMapDareIntent ? 'This dare uses the selected map pin.' : 'Let nearby people find it.'}
                      </p>
                    </div>
                  </div>
                  {hasMapDareIntent ? <span className="shrink-0 rounded-full border border-cyan-200/20 px-3 py-1.5 text-xs font-bold text-cyan-100">{selectedMapPin ? 'Pin locked' : 'Pin needed'}</span> : <button
                    type="button"
                    onClick={handleNearbyToggle}
                    className={`relative h-10 w-16 rounded-full border-2 transition-all ${
                      watchIsNearbyDare
                        ? 'border-[#FACC15] bg-[#FACC15]/20'
                        : 'border-white/10 bg-white/[0.05]'
                    }`}
                  >
                    <span
                      className={`absolute top-1.5 h-7 w-7 rounded-full transition-all ${
                        watchIsNearbyDare
                          ? 'left-8 bg-[#FACC15]'
                          : 'left-1 bg-gray-500'
                      }`}
                    />
                  </button>}
                </div>

                {/* Location capture and options - shown when toggle is on */}
                {(watchIsNearbyDare || hasMapDareIntent) && (
                  <div className="space-y-4">
                    {/* Location Status */}
                    <div className={`bd-dent-surface bd-dent-surface--soft rounded-xl p-4 border ${dareCoordinates
                      ? 'bg-green-500/10 border-green-500/20'
                      : !hasMapDareIntent && geoError
                        ? 'bg-red-500/10 border-red-500/20'
                        : 'bg-white/[0.03] border-white/[0.06]'
                      }`}>
                      <div className="flex items-center gap-3">
                        {hasMapDareIntent ? selectedMapPin ? (
                          <>
                            <CheckCircle className="w-5 h-5 shrink-0 text-cyan-300" />
                            <span className="text-sm text-cyan-200 font-mono">Map pin captured · no GPS required</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-300" />
                            <Link href={choosePinHref} className="inline-flex min-h-11 items-center text-sm font-bold text-amber-100 underline">Choose a valid map pin</Link>
                          </>
                        ) : watchVenueId ? (
                          <>
                            <CheckCircle className="w-5 h-5 text-cyan-300" />
                            <span className="text-sm text-cyan-200 font-mono">Venue locked · funder GPS not needed</span>
                          </>
                        ) : geoLoading ? (
                          <>
                            <Loader2 className="w-5 h-5 text-[#FACC15] animate-spin" />
                            <span className="text-sm text-gray-400">Getting your location...</span>
                          </>
                        ) : coordinates ? (
                          <>
                            <CheckCircle className="w-5 h-5 text-green-400" />
                            <span className="text-sm text-green-400 font-mono">Location captured</span>
                          </>
                        ) : geoError ? (
                          <>
                            <AlertTriangle className="w-5 h-5 text-red-400" />
                            <div className="flex-1">
                              <span className="text-sm text-red-400">{geoError}</span>
                              <button
                                type="button"
                                onClick={requestLocation}
                                className="ml-2 inline-flex min-h-10 items-center rounded-full px-2 text-xs text-[#FACC15] hover:underline"
                              >
                                Try again
                              </button>
                            </div>
                          </>
                        ) : (
                          <>
                            <Navigation className="w-5 h-5 text-gray-500" />
                            <button
                              type="button"
                              onClick={requestLocation}
                              className="inline-flex min-h-10 items-center rounded-full px-2 text-sm font-medium text-[#FACC15] hover:underline"
                            >
                              Enable location access
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Location Label */}
                    <div className="space-y-2">
                      <label htmlFor="dare-location-label" className="text-xs font-bold text-[#FACC15] uppercase tracking-widest">
                        Spot Label <span className="text-gray-500 text-[9px] font-normal lowercase">(optional)</span>
                      </label>
                      <input
                        id="dare-location-label"
                        {...register('locationLabel')}
                        readOnly={Boolean(selectedMapPin?.venueId)}
                        placeholder="Cafe, beach, venue, landmark..."
                        className={`${dentInputClass} w-full h-12 text-base text-white placeholder:text-white/20 rounded-xl pl-4 focus:border-[#FACC15]/50 focus:bg-white/[0.05] focus:outline-none transition-all`}
                      />
                    </div>

                    <div className={`${dentGroupClass} flex items-center justify-between rounded-xl px-4 py-3`}>
                      <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/42">
                        Range
                      </span>
                      <span className="text-xs font-black uppercase tracking-[0.16em] text-[#f8dd72]">
                        {hasMapDareIntent ? '500 m · map pin' : watchVenueId ? 'Venue pin' : 'Auto nearby'}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <div className={`${dentGroupClass} rounded-xl p-4`}>
                  <label className="flex cursor-pointer items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-bold text-white">Extra Review</p>
                        <span
                          title="Sentinel adds an extra trust layer before payout. Great for brand, venue, and higher-stakes dares."
                          className="inline-flex items-center justify-center rounded-full border border-white/12 bg-white/[0.04] p-1 text-white/55"
                        >
                          <Info className="h-3.5 w-3.5" />
                        </span>
                        {isSentinelRecommended ? (
                          <span className="rounded-full border border-emerald-400/25 bg-emerald-500/12 px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-emerald-200">
                            Recommended
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-[10px] md:text-xs text-gray-500 font-mono">
                        {isCommunitySpark
                          ? 'Free challenges use public proof, not paid payout review.'
                          : appSettings.sentinelEnabled
                          ? 'Manual referee check before payout. Best for venues, brands, or higher stakes.'
                          : formatSentinelPausedMessage(appSettings.sentinelPausedReason)}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      {...requireSentinelField}
                      disabled={isCommunitySpark || !appSettings.sentinelEnabled}
                      className="mt-1 h-9 w-9 shrink-0 accent-emerald-500"
                    />
                  </label>
                </div>
              </div>

              {/* 3. BOUNTY & TIME */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8">
                <div className="space-y-3">
                  <label className="flex items-center gap-2 text-xs md:text-sm font-bold text-[#FACC15] uppercase tracking-widest">
                    <Wallet className="w-3.5 h-3.5 md:w-4 md:h-4" /> {isCommunitySpark ? 'Community Reward' : 'Total Bounty'}
                  </label>
                  {isCommunitySpark ? (
                    <div className={`${dentGroupClass} flex h-12 items-center justify-between rounded-xl px-4 md:h-16 md:px-6`}>
                      <div>
                        <p className="text-lg font-black text-emerald-200 md:text-2xl">Free challenge</p>
                        <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-white/35">
                          reputation + community proof
                        </p>
                      </div>
                      <span className="rounded-full border border-emerald-300/20 bg-emerald-500/[0.08] px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-emerald-100">
                        0 USDC
                      </span>
                    </div>
                  ) : (
                    <div className="relative">
                      <input
                        type="number"
                        {...register('amount', { valueAsNumber: true })}
                        placeholder="100"
                        className={`${dentInputClass} h-12 w-full rounded-xl pl-4 pr-16 text-lg font-black text-[#FACC15] placeholder:text-white/20 transition-all focus:border-[#FACC15]/50 focus:bg-white/[0.05] focus:outline-none md:h-16 md:pl-6 md:pr-24 md:text-2xl`}
                      />
                      <span className="absolute right-4 md:right-6 top-1/2 -translate-y-1/2 text-xs md:text-sm font-bold text-gray-400">
                        USDC
                      </span>
                    </div>
                  )}
                  {errors.amount && (
                    <p className="text-red-400 text-xs md:text-sm">{errors.amount.message}</p>
                  )}
                  <p className="text-[10px] md:text-xs text-gray-500 font-mono">
                    {isCommunitySpark ? 'Best for beach cleanups, local help, meetups, and good-cause missions.' : 'Min: $5 • Max: $10,000'}
                  </p>
                </div>
                <div className="space-y-3">
                  <label className="flex items-center gap-2 text-xs md:text-sm font-bold text-purple-400 uppercase tracking-widest">
                    <Clock className="w-3.5 h-3.5 md:w-4 md:h-4" /> Time Limit
                  </label>
                  {activeContentDelivery ? <div className="rounded-xl border border-white/10 bg-black/20 p-3 text-sm text-white/70">{checkoutWindowLabel}<span className="mt-1 block text-xs text-white/40">Uses the agreed content delivery deadline above.</span></div> : <div className="grid grid-cols-2 gap-3 md:gap-4">
                    <input
                      type="number"
                      {...register('timeValue', { valueAsNumber: true })}
                      placeholder="24"
                      className={`${dentInputClass} h-12 w-full rounded-xl text-center text-base font-bold text-white transition-all focus:border-purple-500/50 focus:bg-white/[0.05] focus:outline-none md:h-16 md:text-xl`}
                    />
                    <select
                      {...register('timeUnit')}
                      className={`${dentInputClass} h-12 cursor-pointer rounded-xl px-3 text-sm font-bold uppercase text-white transition-all focus:border-purple-500/50 focus:bg-white/[0.05] focus:outline-none md:h-16 md:px-4 md:text-base`}
                    >
                      <option value="Hours">Hours</option>
                      <option value="Days">Days</option>
                      <option value="Weeks">Weeks</option>
                    </select>
                  </div>}
                  {errors.timeValue && (
                    <p className="text-red-400 text-xs md:text-sm">{errors.timeValue.message}</p>
                  )}
                </div>
              </div>

              <div className={`rounded-[22px] border px-4 py-4 shadow-[0_16px_34px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.08),inset_0_-12px_18px_rgba(0,0,0,0.2)] ${fundingPreview.toneClass}`}>
                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] opacity-75">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {fundingPreview.eyebrow}
                    </div>
                    <p className="mt-2 text-base font-black text-white md:text-lg">
                      {fundingPreview.title}
                    </p>
                    <p className="mt-1 max-w-2xl text-xs leading-5 text-white/58 md:text-sm">
                      {fundingPreview.body}
                    </p>
                  </div>
                  <span className="w-fit shrink-0 rounded-full border border-white/10 bg-black/20 px-3 py-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-white/52">
                    {isConnected ? 'Wallet connected' : isCommunitySpark ? 'Sign in to create' : 'Connect to fund'}
                  </span>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2">
                  {fundingPreview.cards.map((item) => {
                    const Icon = item.icon;

                    return (
                      <div
                        key={item.label}
                        className="min-w-0 rounded-[17px] border border-white/10 bg-black/20 px-2.5 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),inset_0_-10px_14px_rgba(0,0,0,0.18)] md:px-3"
                      >
                        <div className="flex items-center gap-1.5 text-[8px] font-black uppercase tracking-[0.16em] text-white/38 md:text-[9px]">
                          <Icon className="h-3 w-3 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </div>
                        <p className="mt-2 truncate text-[11px] font-black uppercase tracking-[0.08em] text-white md:text-sm">
                          {item.value}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-[22px] border border-white/[0.08] bg-black/20 px-4 py-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),inset_0_-12px_18px_rgba(0,0,0,0.2)]">
                <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-[0.22em] text-white/38">
                      Launch status
                    </p>
                    <p className={`mt-1 text-sm font-bold ${launchBlocker ? 'text-yellow-100' : 'text-emerald-200'}`}>
                      {launchBlocker ?? 'Everything needed for launch is lined up.'}
                    </p>
                  </div>
                  <span className={`w-fit rounded-full border px-3 py-1.5 text-[9px] font-black uppercase tracking-[0.18em] ${
                    launchBlocker
                      ? 'border-yellow-300/18 bg-yellow-500/[0.08] text-yellow-100'
                      : 'border-emerald-300/20 bg-emerald-500/[0.1] text-emerald-200'
                  }`}>
                    {launchGateLabel}
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
                  {launchReadinessItems.map((item) => {
                    const Icon = item.icon;

                    return (
                      <div
                        key={item.label}
                        className={`min-w-0 rounded-full border px-3 py-2 ${
                          item.ready
                            ? 'border-emerald-300/18 bg-emerald-500/[0.08] text-emerald-100'
                            : 'border-white/10 bg-white/[0.035] text-white/48'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate text-[9px] font-black uppercase tracking-[0.16em]">
                            {item.label}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs font-bold text-white">
                          {item.value}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* BALANCE & FUND BUTTON */}
              {isConnected && !isSimulationMode && !isCommunitySpark && (
                <div className="pt-4 md:pt-6 space-y-3">
                  {!isOnchainContractsReady && (
                    <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-xs text-red-300">
                      Contract config error: {onchainContractError || 'NEXT_PUBLIC_USDC_ADDRESS / NEXT_PUBLIC_BOUNTY_CONTRACT_ADDRESS not set in deployed environment.'}
                    </div>
                  )}

                  {/* Balance Display */}
                  <div className="flex items-center justify-between px-1">
                    <span className="text-xs text-gray-400 font-mono">Your Balance:</span>
                    <span className={`text-sm font-bold font-mono ${hasInsufficientBalance ? 'text-red-400' : 'text-green-400'}`}>
                      {parseFloat(formattedBalance).toFixed(2)} USDC
                    </span>
                  </div>

                  {/* FundButton when insufficient balance */}
                  {hasInsufficientBalance && (
                    <div className="relative group p-[1px] rounded-xl overflow-hidden">
                      <div
                        className="absolute inset-[-100%] bg-[conic-gradient(from_0deg,#1a1a1a_0%,#525252_20%,#a1a1aa_25%,#525252_30%,#1a1a1a_50%,#525252_70%,#a1a1aa_75%,#525252_80%,#1a1a1a_100%)] opacity-60 group-hover:opacity-100 group-hover:animate-[spin_3s_linear_infinite] transition-opacity duration-500"
                        aria-hidden="true"
                      />
                      <div className="relative bg-[#0a0a0a] rounded-[11px] p-4 flex flex-col items-center gap-3">
                        <div className="absolute inset-0 bg-gradient-to-tr from-white/[0.05] via-transparent to-white/[0.02] pointer-events-none rounded-[11px]" />
                        <p className="text-xs text-gray-400 font-mono text-center relative z-10">
                          You need {watchAmount} USDC to {isVenueSignalCheckout ? 'fund this drop' : 'deploy this bounty'}
                        </p>
                        <FundButton className="w-full py-3 bg-white/10 hover:bg-white/20 text-white font-bold text-sm uppercase tracking-wider rounded-lg transition-all relative z-10">
                          Get USDC
                        </FundButton>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* SIMULATION MODE INDICATOR */}
              {(isSimulationMode || isCommunitySpark) && (
                <div className="pt-4 md:pt-6 px-4 py-3 rounded-xl bg-yellow-500/10 border border-yellow-500/20">
                  <p className="text-yellow-400 text-xs md:text-sm font-bold text-center">
                    {isCommunitySpark
                      ? 'Free challenge · no USDC payment required'
                      : '🧪 SIMULATION MODE - No USDC required, database-only testing'}
                  </p>
                </div>
              )}

              {/* DEPLOY BUTTON */}
              <div className={`${isConnected && !isSimulationMode ? "pt-2" : "pt-3 md:pt-6"} sticky bottom-[calc(0.85rem+env(safe-area-inset-bottom))] z-30 -mx-2 rounded-[24px] border border-white/10 bg-[rgba(4,5,12,0.88)] p-2 shadow-[0_18px_42px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:p-0 md:shadow-none md:backdrop-blur-none`}>
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-1.5 text-center text-[8px] font-black uppercase tracking-[0.12em] md:hidden">
                    <span className={`rounded-full border px-2 py-1.5 ${isConnected ? 'border-emerald-300/25 bg-emerald-500/[0.1] text-emerald-200' : 'border-white/10 bg-white/[0.04] text-white/38'}`}>
                      Wallet
                    </span>
                    <span className={`rounded-full border px-2 py-1.5 ${isCommunitySpark ? 'border-emerald-300/25 bg-emerald-500/[0.1] text-emerald-100' : isSimulationMode || !hasInsufficientBalance ? 'border-[#FACC15]/25 bg-[#FACC15]/[0.1] text-[#f8dd72]' : 'border-red-300/25 bg-red-500/[0.1] text-red-200'}`}>
                      {isCommunitySpark ? 'Free' : 'USDC'}
                    </span>
                    <span className={`rounded-full border px-2 py-1.5 ${isSubmitting ? 'border-cyan-300/25 bg-cyan-500/[0.1] text-cyan-100' : 'border-white/10 bg-white/[0.04] text-white/45'}`}>
                      {isSubmitting ? approvalStatus || 'Live' : 'Launch'}
                    </span>
                  </div>
                  {launchBlocker ? (
                    <InitProtocolButton
                      variant="liquid"
                      disabled
                      height={48}
                      className="w-full"
                      buttonClassName="h-12"
                    >
                      <div className="relative flex items-center justify-center gap-3">
                        <span className="font-black uppercase tracking-[0.12em] text-[0.95rem] text-white/45">
                          {launchGateLabel}
                        </span>
                      </div>
                    </InitProtocolButton>
                  ) : (
                    <InitProtocolButton
                      variant="liquid"
                      active={isSubmitting}
                      type="submit"
                      disabled={isSubmitting}
                      idleLabel={isCommunitySpark ? 'Launch free challenge' : isVenueSignalCheckout ? 'Fund Drop' : 'Initiate'}
                      className="w-full"
                      height={48}
                      buttonClassName="h-12"
                      activeContent={
                        <div className="relative flex items-center justify-center gap-3">
                          <Loader2 className="h-5 w-5 animate-spin text-yellow-400 md:h-6 md:w-6" />
                          <span className="relative text-sm font-black uppercase tracking-[0.12em] text-yellow-400">
                            {isCommunitySpark
                              ? 'Launching challenge…'
                              : isVenueSignalCheckout
                              ? approvalStatus === 'approving'
                                ? 'Approving USDC...'
                                : approvalStatus === 'funding'
                                  ? 'Funding Drop...'
                                  : approvalStatus === 'verifying'
                                    ? 'Verifying...'
                                    : 'Funding Signal...'
                              : approvalStatus === 'approving'
                              ? 'Approving USDC...'
                              : approvalStatus === 'funding'
                                ? 'Deploying Dare...'
                                : approvalStatus === 'verifying'
                                  ? 'Verifying...'
                                  : 'Processing...'}
                          </span>
                        </div>
                      }
                    />
                  )}

                  {launchBlocker && (
                    <p className="px-2 text-center font-mono text-[9px] uppercase text-gray-500 md:text-[10px]">
                      * {launchBlocker}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function CreateDarePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-black" />}>
      <CreateDareContent />
    </Suspense>
  );
}
