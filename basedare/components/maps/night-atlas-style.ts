import type { LayerSpecification, LineLayerSpecification, StyleSpecification } from 'maplibre-gl';

export const NIGHT_ATLAS_COAST_ID = 'basedare-night-atlas-coast';

type AtlasStyle = Pick<StyleSpecification, 'layers' | 'sources'>;

/** Add one low-opacity shoreline layer to Liberty's existing vector source.
 * Retain the original water fills, label order, tile source and all geometry. */
export function getNightAtlasCoast(style: AtlasStyle, preset: 'classic' | 'noir'): {
  layer: LineLayerSpecification;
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
    .find((layer) => layer.id !== NIGHT_ATLAS_COAST_ID)?.id;

  return {
    layer: {
      id: NIGHT_ATLAS_COAST_ID,
      type: 'line',
      source: water.source,
      'source-layer': 'water',
      minzoom: Math.max(12, water.minzoom ?? 0),
      ...(water.maxzoom === undefined ? {} : { maxzoom: water.maxzoom }),
      filter: ['all', ['==', ['get', 'class'], 'ocean'], ['!=', ['get', 'brunnel'], 'tunnel']],
      layout: { visibility: preset === 'noir' ? 'none' : 'visible', 'line-join': 'round' },
      paint: {
        'line-color': '#28d4e3',
        // A narrow blur avoids illuminating the buffered ends of the tile polygons.
        'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1, 14, 3.5, 17, 6],
        'line-blur': 2.6,
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 12, 0, 13.4, 0.38, 15, 0.64],
      },
    },
    beforeId,
  };
}
