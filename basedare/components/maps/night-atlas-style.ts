import type { LayerSpecification, LineLayerSpecification, StyleSpecification } from 'maplibre-gl';

export const NIGHT_ATLAS_COAST_ID = 'basedare-night-atlas-coast';
export const NIGHT_ATLAS_COAST_HALO_ID = 'basedare-night-atlas-coast-halo';

type AtlasStyle = Pick<StyleSpecification, 'layers' | 'sources'>;

/** A hairline ink stroke and a separate feathered backlight at the original
 * Liberty shoreline. Both use the map's existing vector tiles and data. */
export function getNightAtlasCoast(style: AtlasStyle, preset: 'classic' | 'noir'): {
  layer: LineLayerSpecification;
  halo: LineLayerSpecification;
  beforeId?: string;
} | null {
  const waterIndex = style.layers.findIndex(
    (layer) =>
      layer.type === 'fill' &&
      layer['source-layer'] === 'water' &&
      style.sources[layer.source]?.type === 'vector',
  );
  if (waterIndex === -1) return null;
  const water = style.layers[waterIndex] as Extract<LayerSpecification, { type: 'fill' }>;
  const beforeId = style.layers
    .slice(waterIndex + 1)
    .find((layer) => layer.id !== NIGHT_ATLAS_COAST_ID && layer.id !== NIGHT_ATLAS_COAST_HALO_ID)?.id;
  const line: Omit<LineLayerSpecification, 'id' | 'paint'> = {
    type: 'line',
    source: water.source,
    'source-layer': 'water',
    minzoom: Math.max(11.8, water.minzoom ?? 0),
    ...(water.maxzoom === undefined ? {} : { maxzoom: water.maxzoom }),
    filter: ['all', ['==', ['get', 'class'], 'ocean'], ['!=', ['get', 'brunnel'], 'tunnel']],
    layout: { visibility: preset === 'noir' ? 'none' : 'visible', 'line-join': 'round' },
  };
  return {
    layer: {
      ...line,
      id: NIGHT_ATLAS_COAST_ID,
      paint: {
        'line-color': '#75f4f7',
        'line-width': ['interpolate', ['linear'], ['zoom'], 11.8, .67, 13, 1.08, 14.5, 1.21, 17, 1.6],
        'line-blur': .3,
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.8, .24, 12.7, .86, 14.5, .97],
      },
    },
    halo: {
      ...line,
      id: NIGHT_ATLAS_COAST_HALO_ID,
      paint: {
        'line-color': '#19cbdf',
        'line-width': ['interpolate', ['linear'], ['zoom'], 11.8, 1.5, 13.5, 3.5, 14.5, 5.4, 17, 6.2],
        'line-blur': 3,
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.8, .07, 12.7, .39, 14.5, .61],
      },
    },
    beforeId,
  };
}
