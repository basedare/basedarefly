import { hasRecordedRewardFunding, OPEN_PAID_ESCROW_SUPPORTED } from '@/lib/reward-funding';
import { contentRightsFingerprint, contentRightsReleaseEnabled } from '@/lib/content-rights-server';
import { readContentDelivery } from '@/lib/content-delivery';
import 'server-only';

import { cache } from 'react';

import { prisma } from '@/lib/prisma';
import {
  buildCreatorMissionCopy,
  calculateCreatorPayout,
  isCreatorMissionAvailable,
  isCreatorMissionFunnelCandidate,
  isPublicFacingDareTitle,
} from '@/lib/creator-mission-policy';

export type CreatorMission = {
  id: string;
  shortId: string;
  title: string;
  typeLabel: string;
  family: 'FIELD_TRUTH' | 'EXPERIENCE_EXECUTION' | 'PUBLICATION';
  locationLabel: string;
  venueName: string | null;
  venueSlug: string | null;
  latitude: number | null;
  longitude: number | null;
  expiresAt: Date | null;
  grossReward: number;
  creatorPayout: number;
  whatToMake: string;
  submitLabel: string;
  proofDetail: string;
  safety: string[];
  prohibited: string[];
  baseDareCanDisplay: boolean;
  sponsorReuseNeedsOptIn: boolean;
  contentRightsFingerprint: string | null;
  isAvailable: boolean;
  isFunnelCandidate: boolean;
  status: string;
  appealStatus: string | null;
  assignedWallet: string | null;
  existingProofUrl: string | null;
  isNearbyDare: boolean;
  missionMode: string | null;
  outcomeContractSnapshot: unknown;
  reportedOutcome: unknown;
  claimRequestWallet: string | null;
  claimRequestStatus: string | null;
};

const creatorMissionSelect = {
  id: true,
  shortId: true,
  title: true,
  bounty: true,
  isSimulated: true,
  txHash: true,
  onChainDareId: true,
  missionMode: true,
  tag: true,
  streamerHandle: true,
  status: true,
  appealStatus: true,
  videoUrl: true,
  isNearbyDare: true,
  latitude: true,
  longitude: true,
  reportedOutcome: true,
  expiresAt: true,
  claimedBy: true,
  targetWalletAddress: true,
  claimRequestWallet: true,
  claimRequestStatus: true,
  locationLabel: true,
  outcomeContractSnapshot: true,
  venue: {
    select: {
      name: true,
      slug: true,
      city: true,
      latitude: true,
      longitude: true,
    },
  },
} as const;

type CreatorMissionRow = Awaited<ReturnType<typeof fetchMissionRows>>[number];

async function fetchMissionRows() {
  const now = new Date();
  return prisma.dare.findMany({
    where: {
      status: 'PENDING',
      bounty: { gt: 0 },
      isSimulated: false,
      txHash: { not: null },
      onChainDareId: { not: null },
      claimedBy: null,
      targetWalletAddress: null,
      AND: [
        { OR: [{ expiresAt: null }, { expiresAt: { gte: now } }] },
        { OR: [{ claimRequestStatus: null }, { claimRequestStatus: 'REJECTED' }] },
        {
          OR: [
            { streamerHandle: null },
            { streamerHandle: { equals: '@open', mode: 'insensitive' } },
            { streamerHandle: { equals: '@everyone', mode: 'insensitive' } },
          ],
        },
      ],
    },
    select: creatorMissionSelect,
    orderBy: [{ bounty: 'desc' }, { createdAt: 'desc' }],
    take: 24,
  });
}

function shapeCreatorMission(row: CreatorMissionRow, now = new Date()): CreatorMission {
  const copy = buildCreatorMissionCopy({
    title: row.title,
    missionMode: row.missionMode,
    tag: row.tag,
    outcomeContractSnapshot: row.outcomeContractSnapshot,
  });

  return {
    id: row.id,
    shortId: row.shortId ?? row.id,
    title: row.title,
    typeLabel: copy.typeLabel,
    family: copy.family,
    locationLabel:
      row.locationLabel?.trim() ||
      row.venue?.name ||
      row.venue?.city ||
      (row.missionMode === 'STREAM' ? 'Online' : 'Mission location'),
    venueName: row.venue?.name ?? null,
    venueSlug: row.venue?.slug ?? null,
    latitude: row.latitude !== null && row.longitude !== null ? row.latitude : row.venue?.latitude ?? null,
    longitude: row.latitude !== null && row.longitude !== null ? row.longitude : row.venue?.longitude ?? null,
    expiresAt: row.expiresAt,
    grossReward: row.bounty,
    creatorPayout: calculateCreatorPayout(row.bounty),
    whatToMake: copy.whatToMake,
    submitLabel: copy.submitLabel,
    proofDetail: copy.proofDetail,
    safety: copy.safety,
    prohibited: copy.prohibited,
    baseDareCanDisplay: copy.baseDareCanDisplay,
    sponsorReuseNeedsOptIn: copy.sponsorReuseNeedsOptIn,
    contentRightsFingerprint: readContentDelivery(row.outcomeContractSnapshot) ? contentRightsFingerprint(row.outcomeContractSnapshot) : null,
    isAvailable: OPEN_PAID_ESCROW_SUPPORTED && hasRecordedRewardFunding(row) && isCreatorMissionAvailable(row, now) && (!copy.sponsorReuseNeedsOptIn || contentRightsReleaseEnabled()),
    isFunnelCandidate: OPEN_PAID_ESCROW_SUPPORTED && hasRecordedRewardFunding(row) && isCreatorMissionFunnelCandidate(row, now),
    status: row.status,
    appealStatus: row.appealStatus,
    assignedWallet: row.targetWalletAddress ?? row.claimedBy,
    existingProofUrl: row.videoUrl,
    isNearbyDare: row.isNearbyDare,
    missionMode: row.missionMode,
    outcomeContractSnapshot: row.outcomeContractSnapshot,
    reportedOutcome: row.reportedOutcome,
    claimRequestWallet: row.claimRequestWallet,
    claimRequestStatus: row.claimRequestStatus,
  };
}

export async function getCreatorMissions(): Promise<CreatorMission[] | null> {
  if (!OPEN_PAID_ESCROW_SUPPORTED) return null;
  try {
    const now = new Date();
    const rows = await fetchMissionRows();
    return rows
      .filter((row) => hasRecordedRewardFunding(row) && isCreatorMissionAvailable(row, now) && (!readContentDelivery(row.outcomeContractSnapshot) || contentRightsReleaseEnabled()))
      .map((row) => shapeCreatorMission(row, now));
  } catch (error) {
    console.error('[CREATOR MISSIONS] Unable to load open missions:', error);
    return null;
  }
}

export const getCreatorMissionByShortId = cache(async (shortId: string): Promise<CreatorMission | null> => {
  try {
    const row = await prisma.dare.findFirst({
      where: {
        OR: [{ shortId }, { id: shortId }],
        bounty: { gt: 0 },
        isSimulated: false,
        txHash: { not: null },
        onChainDareId: { not: null },
      },
      select: creatorMissionSelect,
    });
    if (!row || !hasRecordedRewardFunding(row) || !isPublicFacingDareTitle(row.title)) return null;
    return shapeCreatorMission(row);
  } catch (error) {
    console.error('[CREATOR MISSIONS] Unable to load mission:', error);
    throw error;
  }
});
