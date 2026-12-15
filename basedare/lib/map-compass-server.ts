import 'server-only';
import { prisma } from '@/lib/prisma';
import {
  chooseMapCompassEvent,
  mapCompassHorizon,
  MAP_COMPASS_SOURCE_MAX_AGE_MS,
  MAP_COMPASS_TIME_ZONE,
  MAP_COMPASS_VISIT_BUFFER_MS,
  type MapCompassArea,
  type MapCompassSnapshot,
} from '@/lib/map-compass';

export async function getMapCompassSnapshot(area: MapCompassArea, now: Date): Promise<MapCompassSnapshot> {
  const latPad = area.radiusKm / 110.574;
  const lngPad = area.radiusKm / (111.32 * Math.cos((area.latitude * Math.PI) / 180));
  const rows = await prisma.venueEvent.findMany({
    where: {
      status: 'PUBLISHED',
      timezone: MAP_COMPASS_TIME_ZONE,
      publishedAt: { lte: now },
      lastConfirmedAt: { gt: new Date(now.getTime() - MAP_COMPASS_SOURCE_MAX_AGE_MS), lte: now },
      expiresAt: { gt: now },
      startsAt: { lt: mapCompassHorizon(now) },
      endsAt: { gt: new Date(now.getTime() + MAP_COMPASS_VISIT_BUFFER_MS) },
      sourceUrl: { not: null },
      signal: { is: { status: 'PUBLISHED', reviewedAt: { lte: now } } },
      venue: {
        status: 'ACTIVE',
        latitude: { gte: area.latitude - latPad, lte: area.latitude + latPad },
        longitude: { gte: area.longitude - lngPad, lte: area.longitude + lngPad },
      },
    },
    select: {
      slug: true, title: true, summary: true, status: true, category: true, timezone: true,
      startsAt: true, endsAt: true, expiresAt: true, publishedAt: true, lastConfirmedAt: true,
      sourceUrl: true, trustLevel: true,
      signal: { select: { status: true, reviewedAt: true } },
      venue: { select: { id: true, slug: true, name: true, status: true, latitude: true, longitude: true } },
    },
    orderBy: [{ startsAt: 'asc' }, { slug: 'asc' }],
    take: 40,
  });
  const checkedAt = new Date();
  return { checkedAt: checkedAt.toISOString(), item: chooseMapCompassEvent(rows, area, checkedAt) };
}

/** The optional read should never hold a working Tonight response hostage. */
export async function boundedMapCompass(area: MapCompassArea, now: Date): Promise<MapCompassSnapshot | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      getMapCompassSnapshot(area, now).catch(() => null),
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 1_200); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
