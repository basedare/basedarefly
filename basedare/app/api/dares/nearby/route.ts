import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import {
  encodeGeohash,
  calculateDistance,
  formatDistance,
  isValidCoordinates,
} from '@/lib/geo';
import {
  isCommunitySparkRecord,
  resolveCommunitySparkPlayAccess,
  shouldShowDareInMapViewport,
} from '@/lib/community-spark-map-policy';
import { getActionSportsCommunitySparkByStreamId } from '@/lib/action-sports-community-sparks';
import { projectCuratedChallengeDeadline, type ChallengeDeadline } from '@/lib/discovery-challenge-window';

// Query schema
const requiredLatitude = z.preprocess(
  (value) => value === null || value === '' ? undefined : value,
  z.coerce.number().min(-90).max(90),
);
const requiredLongitude = z.preprocess(
  (value) => value === null || value === '' ? undefined : value,
  z.coerce.number().min(-180).max(180),
);
const optionalLatitude = z.preprocess(
  (value) => value === null || value === '' ? undefined : value,
  z.coerce.number().min(-90).max(90).optional(),
);
const optionalLongitude = z.preprocess(
  (value) => value === null || value === '' ? undefined : value,
  z.coerce.number().min(-180).max(180).optional(),
);
const NearbyQuerySchema = z.object({
  lat: requiredLatitude,
  lng: requiredLongitude,
  radius: z.coerce.number().min(0.5).max(50).default(10),
  limit: z.coerce.number().min(1).max(50).default(20),
  viewerLat: optionalLatitude,
  viewerLng: optionalLongitude,
}).refine(
  ({ viewerLat, viewerLng }) =>
    (viewerLat === undefined && viewerLng === undefined) ||
    (viewerLat !== undefined && viewerLng !== undefined),
  { message: 'viewerLat and viewerLng must be supplied together' },
);
const NEARBY_DARES_TIMEOUT_MS = 1200;
const NEARBY_DARES_CACHE_HEADER = 'public, max-age=15, stale-while-revalidate=60';
const PERSONALIZED_NEARBY_DARES_CACHE_HEADER = 'private, no-store';

function setNearbyCacheHeaders(response: NextResponse, personalized = false) {
  response.headers.set(
    'Cache-Control',
    personalized ? PERSONALIZED_NEARBY_DARES_CACHE_HEADER : NEARBY_DARES_CACHE_HEADER,
  );
  return response;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<T>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(message)), timeoutMs);
  });

  return Promise.race([promise, timeout]).finally(() => {
    if (timeoutId) clearTimeout(timeoutId);
  });
}

function nearbyFallback(queryGeohash: string | null, message: string) {
  const response = setNearbyCacheHeaders(NextResponse.json({
    success: true,
    data: {
      dares: [],
      count: 0,
      queryLocation: {
        geohash: queryGeohash,
      },
    },
    source: 'fallback',
    warning: message,
  }));
  response.headers.set('X-BaseDare-Data-Source', 'fallback');
  return response;
}

function getBoundingBox(lat: number, lng: number, radiusKm: number) {
  const latDelta = radiusKm / 111;
  const lngDelta = radiusKm / Math.max(0.1, 111 * Math.cos((lat * Math.PI) / 180));

  return {
    minLat: lat - latDelta,
    maxLat: lat + latDelta,
    minLng: lng - lngDelta,
    maxLng: lng + lngDelta,
  };
}

/**
 * GET /api/dares/nearby?lat=14.5995&lng=120.9842&radius=10
 *
 * Returns nearby dares within the specified radius.
 * Privacy-first: Never returns raw lat/lng, only distance.
 */
export async function GET(request: NextRequest) {
  let fallbackGeohash: string | null = null;

  try {
    const { searchParams } = new URL(request.url);
    const now = new Date();

    // Parse and validate query params
    const queryResult = NearbyQuerySchema.safeParse({
      lat: searchParams.get('lat'),
      lng: searchParams.get('lng'),
      radius: searchParams.get('radius') ?? undefined,
      limit: searchParams.get('limit') ?? undefined,
      viewerLat: searchParams.get('viewerLat'),
      viewerLng: searchParams.get('viewerLng'),
    });

    if (!queryResult.success) {
      return NextResponse.json(
        {
          success: false,
          error: 'Invalid query parameters',
          details: queryResult.error.issues.map((i) => ({
            field: i.path.join('.'),
            message: i.message,
          })),
        },
        { status: 400 }
      );
    }

    const { lat, lng, radius, limit, viewerLat, viewerLng } = queryResult.data;
    const viewerLocation = viewerLat !== undefined && viewerLng !== undefined
      ? { latitude: viewerLat, longitude: viewerLng }
      : null;

    // Validate coordinates
    if (!isValidCoordinates(lat, lng)) {
      return NextResponse.json(
        { success: false, error: 'Invalid coordinates' },
        { status: 400 }
      );
    }

    // Get geohash for the query location
    const queryGeohash = encodeGeohash(lat, lng, 6);
    fallbackGeohash = queryGeohash;
    const bounds = getBoundingBox(lat, lng, radius);

    console.log(
      `[NEARBY] Query radius=${radius}km`
    );

    // Query both explicit nearby dares and venue-anchored active dares so
    // the discovery layer doesn't miss missions that are attached to a place.
    const dares = await withTimeout(prisma.dare.findMany({
      where: {
        NOT: {
          OR: [
            { status: 'EXPIRED' },
            { expiresAt: { lt: now } },
          ],
        },
        OR: [
          {
            isNearbyDare: true,
            latitude: {
              not: null,
              gte: bounds.minLat,
              lte: bounds.maxLat,
            },
            longitude: {
              not: null,
              gte: bounds.minLng,
              lte: bounds.maxLng,
            },
          },
          {
            venueId: { not: null },
            venue: {
              status: 'ACTIVE',
              latitude: {
                gte: bounds.minLat,
                lte: bounds.maxLat,
              },
              longitude: {
                gte: bounds.minLng,
                lte: bounds.maxLng,
              },
            },
          },
        ],
      },
      select: {
        id: true,
        shortId: true,
        title: true,
        streamId: true,
        bounty: true,
        tag: true,
        status: true,
        locationLabel: true,
        latitude: true,
        longitude: true,
        discoveryRadiusKm: true,
        expiresAt: true,
        createdAt: true,
        streamerHandle: true,
        requireSentinel: true,
        sentinelVerified: true,
        venue: {
          select: {
            slug: true,
            name: true,
            latitude: true,
            longitude: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: limit * 4, // Fetch more to filter by actual distance
    }), NEARBY_DARES_TIMEOUT_MS, 'Nearby dare query timed out');

    // Filter by actual distance and calculate display values
    const nearbyDares = dares
      .map((dare) => {
        const sourceLatitude = dare.latitude ?? dare.venue?.latitude ?? null;
        const sourceLongitude = dare.longitude ?? dare.venue?.longitude ?? null;
        if (sourceLatitude === null || sourceLongitude === null) return null;

        const distanceKm = calculateDistance(lat, lng, sourceLatitude, sourceLongitude);
        const isCommunitySpark = isCommunitySparkRecord({
          bounty: dare.bounty,
          missionTag: dare.tag,
        });
        const communitySpark = isCommunitySpark
          ? getActionSportsCommunitySparkByStreamId(dare.streamId)
          : null;

        if (!shouldShowDareInMapViewport({
          isCommunitySpark,
          distanceFromViewportCenterKm: distanceKm,
          viewportRadiusKm: radius,
          discoveryRadiusKm: dare.discoveryRadiusKm,
        })) {
          return null;
        }

        const distanceFromPlayerKm = viewerLocation
          ? calculateDistance(
              viewerLocation.latitude,
              viewerLocation.longitude,
              sourceLatitude,
              sourceLongitude,
            )
          : null;
        const playAccess = isCommunitySpark
          ? resolveCommunitySparkPlayAccess({
              distanceFromPlayerKm,
              playRadiusKm: dare.discoveryRadiusKm,
            })
          : null;

        return {
          id: dare.id,
          shortId: dare.shortId,
          title: communitySpark?.title ?? dare.title,
          bounty: dare.bounty,
          missionTag: dare.tag,
          isCommunitySpark,
          status: dare.status,
          locationLabel: dare.locationLabel ?? dare.venue?.name ?? null,
          distanceKm: Math.round(distanceKm * 100) / 100,
          distanceDisplay: formatDistance(distanceKm),
          playRadiusKm: playAccess?.playRadiusKm ?? null,
          isPlayableHere: playAccess?.isPlayableHere ?? null,
          playAccessReason: playAccess?.reason ?? null,
          playerDistanceDisplay:
            distanceFromPlayerKm === null ? null : formatDistance(distanceFromPlayerKm),
          expiresAt: dare.expiresAt?.toISOString() || null,
          createdAt: dare.createdAt.toISOString(),
          streamerHandle: dare.streamerHandle,
          isOpenBounty: !dare.streamerHandle,
          requireSentinel: dare.requireSentinel,
          sentinelVerified: dare.sentinelVerified,
          venueSlug: dare.venue?.slug ?? null,
        };
      })
      .filter((d): d is NonNullable<typeof d> => d !== null)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, limit);

    // Deadline data are narrower than map inventory. Read a database-backed
    // current public/unoccupied challenge snapshot only for likely curated pins.
    // Filters do not select or expose the private invite or claim records.
    const timerCandidates = nearbyDares.filter((dare) => dare.isCommunitySpark &&
      dare.status === 'PENDING' && dare.expiresAt !== null && !dare.requireSentinel);
    const latestDeadlines = new Map<string, ChallengeDeadline>();
    if (timerCandidates.length) {
      const deadlineRows = await withTimeout(prisma.dare.findMany({
        where: {
          id: { in: timerCandidates.map(({ id }) => id) },
          status: 'PENDING',
          tag: 'community',
          bounty: 0,
          streamId: { startsWith: 'community-spark:' },
          expiresAt: { gt: new Date() },
          inviteToken: null,
          targetWalletAddress: null,
          claimedBy: null,
          videoUrl: null,
          requireSentinel: false,
          venue: { status: 'ACTIVE' },
          AND: [
            { OR: [{ moderatorDecision: null }, { moderatorDecision: 'APPROVED' }] },
            { OR: [{ claimRequestStatus: null }, { claimRequestStatus: 'REJECTED' }] },
            { OR: [
              { streamerHandle: null },
              { streamerHandle: { in: ['@open', '@everyone'], mode: 'insensitive' } },
            ] },
          ],
        },
        select: {
          id: true,
          title: true,
          streamId: true,
          bounty: true,
          tag: true,
          status: true,
          shortId: true,
          outcomeContractFamily: true,
          expiresAt: true,
          venue: { select: { slug: true, status: true } },
        },
      }), 400, 'Challenge deadline query timed out').catch(() => []);
      // Recheck the exact expiry after loading. Equality is already closed,
      // consistent with the claim route's strictly greater-than write condition.
      const checkedAt = new Date();
      for (const row of deadlineRows) {
        const deadline = projectCuratedChallengeDeadline(row, checkedAt);
        if (deadline) latestDeadlines.set(row.id, deadline);
      }
    }

    console.log(
      `[NEARBY] Found ${nearbyDares.length} dares within ${radius}km`
    );

    const response = setNearbyCacheHeaders(NextResponse.json({
      success: true,
      data: {
        dares: nearbyDares.map((dare) => ({
          ...dare,
          deadline: latestDeadlines.get(dare.id) ?? null,
        })),
        count: nearbyDares.length,
        queryLocation: {
          // Only return approximate location (geohash precision)
          geohash: queryGeohash,
        },
      },
    }), Boolean(viewerLocation) || latestDeadlines.size > 0);
    response.headers.set('X-BaseDare-Data-Source', 'database');
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[NEARBY] Query failed:', message);
    return nearbyFallback(fallbackGeohash, 'Nearby dares are temporarily warming up.');
  }
}
