import { SURF_SPOT_PATHS } from '../../lib/map-surf-art';
import { SIARGAO_SURF_BREAK_POINTS } from '../../lib/siargao-surf-breaks';

/** Fixed art in screen-space. No dynamic string or user data enters this markup. */
export const NIGHT_ATLAS_RETICLE = `<span class="atlas-select-anchor" aria-hidden="true"><svg viewBox="0 0 126 126" focusable="false"><circle class="atlas-reticle-ticks" cx="63" cy="63" r="59" pathLength="360"/><g class="atlas-reticle-segments"><circle cx="63" cy="63" r="48" pathLength="360"/></g><circle class="atlas-reticle-track" cx="63" cy="63" r="37"/><circle class="atlas-reticle-inner" cx="63" cy="63" r="32"/><circle class="atlas-reticle-core" cx="63" cy="63" r="25"/></svg></span>`;
/** Canonical water venues replace their land pins; Cloud 9 has distinct water
 * and boardwalk presentations. An explicit water selection lifts its own marker. */
export function selectedAtlasSurfBreak(selected: { slug?: string | null; surfBreakPresentationId?: string } | null | undefined) {
  if (!selected?.slug) return undefined;
  return SIARGAO_SURF_BREAK_POINTS.find(point => point.venueSlug === selected.slug &&
    (point.replacesVenueMarker || point.id === selected.surfBreakPresentationId));
}

export function createAtlasSurfBreakMarkerHtml(label: string, active: boolean) {
  const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const safe = label.replace(/[&<>"']/g, symbol => escapes[symbol]);
  return '<div class="surf-break-map-marker' + (active ? ' is-atlas-selected' : '') + '" title="' + safe + ' surf break">' +
    (active ? NIGHT_ATLAS_RETICLE : '') +
    '<span class="surf-break-map-label">' + safe + '</span>' +
    '<span class="surf-swell-flow" aria-hidden="true"><svg class="surf-spot-glyph" viewBox="0 0 48 44" focusable="false">' +
    SURF_SPOT_PATHS.map(({ className, d }) => '<path class="' + className + '" d="' + d + '" />').join('') +
    '</svg></span><span class="surf-break-relic-plinth" aria-hidden="true"></span></div>';
}
