import { calculateDistance } from '../../lib/geo';

type AtlasLocation = { latitude: number; longitude: number };
type AtlasListArea = { lat: number; lng: number };

/** A failed renderer has no trustworthy viewport. Use the chosen list area
 * and only existing public place/reef records whose coordinates are in range. */
export function scopeAtlasFallbackRows<T extends AtlasLocation>(rows: readonly T[], area: AtlasListArea, radiusKm: number): T[] {
  if (!Number.isFinite(area.lat) || !Number.isFinite(area.lng) ||
      !Number.isFinite(radiusKm) || radiusKm <= 0) return [];
  return rows.filter(row => Number.isFinite(row.latitude) && Number.isFinite(row.longitude) &&
    calculateDistance(area.lat, area.lng, row.latitude, row.longitude) <= radiusKm);
}
