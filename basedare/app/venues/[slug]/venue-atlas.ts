import { getAdventurePlaceSprite } from '../../../lib/map-adventure-policy';
import { buildGoogleMapsDirectionsUrl } from '../../../lib/place-directions';
import type { VenueDetail } from '../../../lib/venue-types';

type AtlasIdentity = Pick<VenueDetail, 'categories' | 'name' | 'slug'> & {
  profile: Pick<VenueDetail['profile'], 'profileImageUrl' | 'coverImageUrl'>;
  commandCenter: Pick<VenueDetail['commandCenter'], 'claimState'>;
};

function publicPhoto(input: string | null, cover: boolean) {
  if (!input || (!input.startsWith('/assets/') && !/^https:\/\//i.test(input)) || /[\\\s]/.test(input)) return null;
  try {
    const url = new URL(input, 'https://www.basedare.xyz');
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    // A cover is a new placement. Only serve static, first-party artwork there,
    // never a third-party banner, a directions link, or a contributor's proof.
    if (cover && (
      !['https://basedare.xyz', 'https://www.basedare.xyz'].includes(url.origin) ||
      !/^\/assets\/[a-z0-9_./-]+\.(?:webp|avif|png|jpe?g)$/i.test(url.pathname) ||
      url.search || url.hash
    )) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function getVenueArtwork(venue: AtlasIdentity) {
  const sprite = getAdventurePlaceSprite({
    categories: venue.categories,
    venueName: venue.name,
    venueSlug: venue.slug,
    challengeLiveCount: 0, // Marker identity never depends on rewards or live counts.
  });
  return {
    pin: `/assets/map/graffiti-v1/${sprite}.webp`,
    profile: publicPhoto(venue.profile.profileImageUrl, false),
    cover: venue.commandCenter.claimState === 'claimed'
      ? publicPhoto(venue.profile.coverImageUrl, true)
      : null,
  };
}

export function venueMapHref(slug: string, fromCreator: boolean, dare?: string) {
  return `/map?place=${encodeURIComponent(slug)}${
    fromCreator ? `&source=creator&matches=1${dare ? `&dare=${encodeURIComponent(dare)}` : ''}` : ''
  }`;
}

export function venueDirectionsHref(venue: Pick<VenueDetail, 'navigation' | 'latitude' | 'longitude'>) {
  if (venue.navigation?.eligible !== true) return null;
  return buildGoogleMapsDirectionsUrl({ latitude: venue.latitude, longitude: venue.longitude });
}
