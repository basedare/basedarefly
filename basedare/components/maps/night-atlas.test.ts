import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import type { StyleSpecification } from 'maplibre-gl';
import { getAdventurePlaceSprite } from '../../lib/map-adventure-policy';
import { MEETUP_TYPES, MEETUP_TYPE_GLYPH, createMeetupMarkerHtml } from '../../lib/meetups';
import { getNightAtlasCoast, NIGHT_ATLAS_COAST_HALO_ID, NIGHT_ATLAS_COAST_ID } from './night-atlas-style';
import { createAtlasSurfBreakMarkerHtml, NIGHT_ATLAS_RETICLE, selectedAtlasSurfBreak } from './atlas-selection';
import { scopeAtlasFallbackRows } from './atlas-fallback';
import { SIARGAO_SURF_BREAK_POINTS } from '../../lib/siargao-surf-breaks';
import { buildMapPeeBearRequest, coarsePeeBearRequestArea, readMapPeeBearPick } from './map-peebear-pick';
import { buildPeeBearBriefing } from './map-peebear-tonight';
import { buildSiargaoSurfSignal } from '../../lib/siargao-surf-signal';
import { CLOUD_9_TIDE_SOURCE } from '../../lib/siargao-tide-signal';
import { shapeMeetup } from '../../lib/tonight';
import { BOAT_CREW_SPRITE, MAP_BADGE_EXAMPLES, MAP_PLACE_LABELS, MAP_RELIC_GLYPH } from './map-symbols';

const style: StyleSpecification = {
  version: 8,
  sources: {
    openmaptiles: { type: 'vector', tiles: ['https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf'] },
  },
  layers: [
    { type: 'background', id: 'background' },
    { type: 'fill', id: 'ponds', source: 'openmaptiles', 'source-layer': 'water', maxzoom: 17 },
    { type: 'line', id: 'waterways', source: 'openmaptiles', 'source-layer': 'waterway' },
  ],
};

test('two quiet coast accents reuse native ocean geometry without changing the input', () => {
  const before = JSON.stringify(style);
  const coast = getNightAtlasCoast(style, 'classic');
  assert.ok(coast);
  assert.equal(coast.layer.id, NIGHT_ATLAS_COAST_ID);
  assert.equal(coast.halo.id, NIGHT_ATLAS_COAST_HALO_ID);
  assert.equal(coast.halo.source, coast.layer.source);
  assert.deepEqual(coast.halo.filter, coast.layer.filter);
  assert.equal(coast.beforeId, 'waterways');
  assert.equal(coast.layer.source, 'openmaptiles');
  assert.equal(coast.layer['source-layer'], 'water');
  assert.equal(coast.layer.maxzoom, 17);
  assert.equal(coast.layer.layout?.visibility, 'visible');
  assert.deepEqual(coast.layer.filter, ['all', ['==', ['get', 'class'], 'ocean'], ['!=', ['get', 'brunnel'], 'tunnel']]);
  assert.deepEqual(validateStyleMin({ ...style, layers: [...style.layers.slice(0, 2), coast.halo, coast.layer, style.layers[2]] }), []);
  assert.equal(JSON.stringify(style), before);
});

test('Noir stays quiet and a fallback style with no vector water gets no accent', () => {
  const coast = getNightAtlasCoast(style, 'noir');
  assert.ok(coast);
  assert.equal(coast.layer.layout?.visibility, 'none');
  assert.equal(coast.halo.layout?.visibility, 'none');
  assert.equal(getNightAtlasCoast({ ...style, layers: style.layers.slice(0, 1) }, 'classic'), null);
  assert.equal(getNightAtlasCoast({ ...style, sources: {} }, 'classic'), null);
});

test('the key uses the same complete artwork registry as the real map pins', () => {
  const project = process.cwd();
  const css = fs.readFileSync(path.join(project, 'components/maps/night-atlas.css'), 'utf8');
  const kinds = Object.keys(MAP_PLACE_LABELS);
  for (const kind of kinds) {
    const asset = '/assets/map/graffiti-v1/' + kind + '.webp';
    assert.ok(css.includes('.adventure-sprite--' + kind + " { background-image: url('" + asset + "')"));
    assert.ok(fs.statSync(path.join(project, 'public', asset.slice(1))).size > 0);
  }
  assert.ok(fs.statSync(path.join(project, 'public', BOAT_CREW_SPRITE.slice(1))).size > 0);
  for (const categories of [[], ['surf'], ['cafe'], ['wellness', 'pilates'], ['bar']]) {
    assert.ok(kinds.includes(getAdventurePlaceSprite({ categories, challengeLiveCount: 0 })));
  }
  assert.notEqual(MAP_PLACE_LABELS.surf, MAP_PLACE_LABELS.rumor);
});

test('key signal examples use actual map labels and never present an active payout or reward for selection', () => {
  assert.deepEqual(MAP_BADGE_EXAMPLES.map(b => [b.kind, b.label, MAP_RELIC_GLYPH[b.kind]]), [
    ['spark', 'FREE', '✦'], ['crew', 'MEET', '••'], ['event', 'TONIGHT', '▦'],
    ['update', null, ''], ['dare', 'PAID', 'ϟ'],
  ]);
  assert.match(MAP_BADGE_EXAMPLES.find(b => b.kind === 'dare')?.detail ?? '', /only when the dare is funded and open/);
  const legend = fs.readFileSync('components/maps/MapLegend.tsx', 'utf8');
  assert.match(legend, /Selected place, not a reward\./);
  for (const type of MEETUP_TYPES) {
    assert.ok(createMeetupMarkerHtml({ type, happeningNow: true }).includes('data-now="true"'));
    assert.ok(createMeetupMarkerHtml({ type, happeningNow: false }).includes(MEETUP_TYPE_GLYPH[type]));
  }
});

test('search and filters has an intrinsic header, one body scroller and keyboard return', () => {
  const map = fs.readFileSync('components/maps/RealWorldMap.tsx', 'utf8');
  const css = fs.readFileSync('app/map/map-horizon.css', 'utf8');
  assert.match(map, /aria-labelledby="map-search-tools-title"/);
  assert.match(map, /id="map-search-tools-title"[\s\S]*?className="map-tools-body"[\s\S]*?aria-label="Search places"/);
  assert.match(map, /event\.key === 'Escape'[^\n]*mapToolsToggleRef\.current\?\.focus/);
  assert.match(css, /map-command-header\[data-tools-open="true"\]\{\s*display:grid;grid-template: auto minmax\(0,1fr\)/);
  assert.match(map, /if \(atlasToolsPanelRef\.current\?\.contains\(target\) \|\| searchShellRef\.current\?\.contains\(target\)\) return;/);
  assert.match(css, /map-tools-body\{[\s\S]*?overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain/);
  assert.match(css, /map-area-picker-panel\{position:static;width:auto;max-height:none;overflow:visible\}/);
});

test('the expanded mobile place owns the modal layer while the compact and save views stay unchanged', () => {
  const map = fs.readFileSync('components/maps/RealWorldMap.tsx', 'utf8');
  const wrapper = fs.readFileSync('components/maps/AtlasPlacePanelFrame.tsx', 'utf8');
  const css = fs.readFileSync('app/map/map-horizon.css', 'utf8');
  assert.match(map, /isMobileViewport && selectedPlace && !atlasListOpen && !showCompactSelectedPlacePanel && !hasSaveSpotPanel/);
  assert.match(map, /placeOverlayVisible = placeProofComposerOpen \|\| Boolean\(proofMoment\) \|\| proofReelOpen \|\| meetupComposerOpen/);
  assert.match(wrapper, /if \(!modal \|\| suspended \|\| !dialog\) return;\s*(?:\/\/[^\n]*\n\s*)*dialog\.showModal\(\)/);
  assert.match(map, /suspended=\{placeOverlayVisible\}/);
  assert.match(map, /event\.key === 'Escape' && !event\.defaultPrevented && !placeOverlayVisible/);
  assert.match(wrapper, /aria-labelledby=\{titleId\}/);
  assert.match(wrapper, /onCancel=\{\(event\) => \{ event\.preventDefault\(\); onCollapse\(\);/);
  assert.match(map, /className="atlas-place-sheet-primary">\s*\{selectedPlaceStateCard\}\s*\{selectedPlaceLeadActionRail\}/);
  assert.match(map, /\[compactPlaceHandleRef\.current, mapToolsToggleRef\.current, atlasMapButtonRef\.current\][\s\S]*?getClientRects\(\)/);
  assert.match(css, /atlas-mobile-place-dialog \.atlas-room-messages\{max-height:none;overflow:visible\}/);
});

test('the existing proof composer yields and returns the native map modal without changing non-map callers', () => {
  const map = fs.readFileSync('components/maps/RealWorldMap.tsx', 'utf8');
  const composer = fs.readFileSync('components/place-tags/TagPlaceButton.tsx', 'utf8');
  assert.match(map, /<TagPlaceButton[\s\S]*?onComposerOpenChange=\{setPlaceProofComposerOpen\}/);
  assert.match(map, /const placeOverlayVisible = placeProofComposerOpen/);
  assert.match(composer, /onComposerOpenChange\?: \(open: boolean\) => void/);
  assert.match(composer, /if \(!open \|\| !mounted \|\| !onComposerOpenChange\) return;\s*onComposerOpenChange\(true\);\s*return \(\) => onComposerOpenChange\(false\);/);
});

test('renderer fallback has area-local rows and does not block meaningful controls', () => {
  const fallback = { lat: -33.86, lng: 151.21 };
  const candidate = { id: 'known-sydney-place', latitude: -33.87, longitude: 151.22 };
  assert.deepEqual(scopeAtlasFallbackRows([...SIARGAO_SURF_BREAK_POINTS, candidate], fallback, 25), [candidate]);
  assert.deepEqual(scopeAtlasFallbackRows(SIARGAO_SURF_BREAK_POINTS, fallback, 25), []);
  assert.ok(scopeAtlasFallbackRows(SIARGAO_SURF_BREAK_POINTS, { lat: 9.7905, lng: 126.158 }, 25).some(p => p.id === 'tuason'));
  const source = fs.readFileSync('components/maps/RealWorldMap.tsx', 'utf8');
  const ui = fs.readFileSync('components/maps/AtlasDiscoveryUI.tsx', 'utf8');
  const css = fs.readFileSync('app/map/map-horizon.css', 'utf8');
  assert.ok(source.includes('!mapReady && !atlasBrowserFallback'));
  assert.ok(source.includes('standalone={isImmersiveMobile}'));
  assert.ok(source.includes('scopeAtlasFallbackRows(SIARGAO_SURF_BREAK_POINTS, atlasBrowseArea, discoveryArea.radiusKm)'));
  assert.match(ui, /standalone \? <Link className="atlas-wordmark"/);
  assert.match(css, /\.atlas-map-unavailable\s*\{[^}]*pointer-events:none/);
  assert.match(css, /\.atlas-map-unavailable button\s*\{[^}]*pointer-events:auto/);
  assert.match(css, /\.atlas-adventure-controls\s*\{[^}]*box-shadow:none/);
});

test('a selected canonical reef gets one lifted marker with the shared reticle; Cloud 9 land stays distinct', () => {
  assert.equal(selectedAtlasSurfBreak({ slug: 'tuason-point' })?.id, 'tuason');
  assert.equal(selectedAtlasSurfBreak({ slug: 'cloud-9-boardwalk' }), undefined);
  assert.equal(selectedAtlasSurfBreak({ slug: 'cloud-9-boardwalk', surfBreakPresentationId: 'cloud-9' })?.id, 'cloud-9');
  assert.equal(selectedAtlasSurfBreak(null), undefined);
  assert.ok(createAtlasSurfBreakMarkerHtml('Tuason', true).includes(NIGHT_ATLAS_RETICLE));
  assert.ok(createAtlasSurfBreakMarkerHtml('Tuason', true).includes('surf-break-map-label">Tuason'));
  assert.doesNotMatch(createAtlasSurfBreakMarkerHtml('Tuason', false), /atlas-select-anchor|is-atlas-selected/);
  const source = fs.readFileSync('components/maps/RealWorldMap.tsx', 'utf8');
  assert.ok(source.includes('!selectedPlace || activeAtlasSurfBreak ||'));
  assert.ok(source.includes('selected: activeAtlasSurfBreak?.id === point.id'));
});

test('the selected marker uses a decorative thin ring, quiet under map motion and reduced motion', () => {
  const css = fs.readFileSync('components/maps/night-atlas.css', 'utf8');
  assert.match(NIGHT_ATLAS_RETICLE, /aria-hidden="true"/);
  assert.equal((NIGHT_ATLAS_RETICLE.match(/<circle /g) ?? []).length, 5);
  assert.match(css, /\.atlas-reticle-segments circle\s*\{[^}]*stroke-dasharray:\s*47 73/);
  assert.match(css, /prefers-reduced-motion:\s*no-preference[^]*animation:\s*atlas-reticle-rotation 16s/);
  assert.match(css, /data-map-moving="true"[^]*\.atlas-reticle-segments\s*\{\s*animation-play-state:\s*paused/);
  const code = fs.readFileSync('components/maps/RealWorldMap.tsx', 'utf8');
  assert.match(code, /active \? NIGHT_ATLAS_RETICLE : ''/);
  assert.match(code, /MapLibreMap|maplibregl\.Map/);
  assert.match(code, /touchZoomRotate:\s*true/);
});

test('map/list and compact discovery controls share the live selection and canonical venue actions', () => {
  const code = fs.readFileSync('components/maps/RealWorldMap.tsx', 'utf8');
  const discovery = fs.readFileSync('components/maps/AtlasDiscoveryUI.tsx', 'utf8');
  const scope = fs.readFileSync('app/map/map-horizon.css', 'utf8');
  assert.match(code, /const handleAtlasList = \(open: boolean\)[^]*?setAtlasListOpen\(open\);[^]*?closeSearchPopover\(\);/);
  assert.doesNotMatch(code.split('const handleAtlasList = ')[1]?.split('const atlasRows:')[0] ?? '', /setSelectedPlace/);
  assert.match(code, /detailsHref=\{selectedVenueHref\}/);
  assert.match(code, /<MapListEntry[^]*?queryString=\{boardQueryString \?\? 'source=map'\}/);
  assert.match(code, /setMapToolsOpen\(false\);\s*mapToolsToggleRef.current\?\.focus/);
  assert.match(code, /atlasSearchInputRef.current\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(discovery, /href=\{detailsHref\} prefetch=\{false\}>Details/);
  assert.match(discovery, /basedare-wordmark-liquid-v2\.webp/);
  assert.match(scope, /map-command-header\{[^]*?display:none;position:absolute/);
  assert.match(scope, /data-zoom-band="far"[^]*?scale:1\.48/);
});
test('Free Ideas is a single user-opened sheet, with no talking dock or navigation takeover', () => {
  const code = fs.readFileSync('components/maps/RealWorldMap.tsx', 'utf8');
  const guide = fs.readFileSync('components/maps/AdventureMapOverlay.tsx', 'utf8');
  const ideas = fs.readFileSync('components/maps/MapFreeAdventures.tsx', 'utf8');
  const css = fs.readFileSync('app/map/map-horizon.css', 'utf8');
  assert.equal((code.match(/<MapFreeAdventures\b/g) ?? []).length, 1);
  assert.doesNotMatch(guide, /adventure-guide-dock|usePeeBearDialogue|<MapFreeAdventures/);
  for (const label of ['Surf', 'Tonight', 'Ask PeeBear']) assert.ok(guide.includes('>' + label));
  assert.match(ideas, /<DialogTrigger asChild>[^]*?className="atlas-idea-button"[^]*?peebear-head\.webp[^]*?Free Ideas/);
  assert.match(ideas, /<DialogPortal>[^]*?atlas-free-ideas-backdrop[^]*?atlas-free-ideas-sheet/);
  assert.match(ideas, /CHAOS_QUESTS\.filter[^]*?All free adventures[^]*?Adjust time & mood/);
  assert.match(ideas, /No account, upload or public post needed/);
  assert.match(css, /prefers-reduced-motion:no-preference[^]*?\.atlas-idea-button:active \.atlas-idea-bear/);
});
test('opt-in map picks use only coarse browsing area and explicit validated choices', () => {
  const source = { lat: 37.771234, lng: -122.434567, label: 'A user-entered street address', timeZone: 'America/Los_Angeles' };
  const area = coarsePeeBearRequestArea(source);
  assert.deepEqual(area, { lat: 37.75, lng: -122.45, radiusKm: 25, areaLabel: 'Selected map area', timeZone: 'America/Los_Angeles' });
  assert.equal(coarsePeeBearRequestArea({ ...source, lat: Infinity }), null);
  assert.ok(area);
  const choices = { mood: 'create', maxMinutes: 15, company: 'solo' } as const;
  assert.deepEqual(buildMapPeeBearRequest(area, choices), { ...area, pick: { ...choices, budget: 'free' } });
  assert.deepEqual(buildMapPeeBearRequest(area, choices, 'coconut-ceo').pick, { ...choices, budget: 'free', after: 'coconut-ceo' });
});

test('map pick cards accept only canonical free ideas that fit the volunteered constraints', () => {
  const area = coarsePeeBearRequestArea({ lat: 9.795317, lng: 126.158583, label: 'Unnecessary precise context' });
  assert.ok(area);
  const choices = { mood: 'create', maxMinutes: 15, company: 'solo' } as const;
  const pick = { id: 'coconut-ceo', title: 'Coconut CEO', summary: 'Invent a luxury product.', minutes: 10, pricePhp: 0, requiresCompanion: false, href: '/adventures/coconut-ceo?from=editorial', reason: 'Make something · 10 min · Free' };
  const response = (card: unknown) => ({ success: true, data: { contract: 'basedare.peebear-pick-v1', kind: 'SELF_GUIDED_FREE', pick: card, hasAnother: true } });
  const valid = readMapPeeBearPick(response(pick), area, choices);
  assert.match(valid?.pick?.href ?? '', /^\/adventures\/coconut-ceo\?/);
  assert.ok(valid?.pick?.href.includes('from=map'));
  assert.doesNotMatch(valid?.pick?.href ?? '', /editorial|Unnecessary/);
  assert.deepEqual(readMapPeeBearPick(response(null), area, choices), { pick: null, hasAnother: false });
  for (const invalid of [
    { ...pick, href: 'https://example.invalid/adventures/coconut-ceo' },
    { ...pick, href: '/venues/shop' },
    { ...pick, minutes: 30 },
    { ...pick, requiresCompanion: true },
    { ...pick, pricePhp: 100 },
  ]) assert.equal(readMapPeeBearPick(response(invalid), area, choices), null);
});

test('map companion ships one compact self-contained rig with five motions and an offline poster', () => {
  const dir = path.join('public', 'assets', 'map');
  const glb = fs.readFileSync(path.join(dir, 'peebear-corner.glb'));
  assert.equal(glb.toString('ascii', 0, 4), 'glTF');
  assert.equal(glb.readUInt32LE(4), 2);
  assert.equal(glb.readUInt32LE(8), glb.length);
  assert.ok(glb.length < 1024 * 1024);
  const rig = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12))) as {
    skins: { joints: number[] }[];
    animations: { name: string; channels: unknown[] }[];
    buffers: { uri?: string }[];
    images?: { uri?: string }[];
  };
  assert.equal(rig.skins.length, 1);
  assert.ok(rig.skins[0].joints.length > 1);
  assert.ok([...rig.buffers, ...(rig.images ?? [])].every(item => !item.uri));
  assert.ok(rig.animations.every(clip => clip.channels.length > 0));
  assert.deepEqual(rig.animations.map(clip => clip.name).sort(), ['Hop', 'Idle', 'Shadowbox', 'WalkAway', 'WaveRight']);
  const poster = fs.readFileSync(path.join(dir, 'peebear-corner.webp'));
  assert.equal(poster.toString('ascii', 8, 12), 'WEBP');
});

const briefingNow = new Date('2026-12-17T10:00:00Z');
const briefingContext = { snapshot: null, now: briefingNow, compass: null, siargao: true, areaLabel: 'Siargao', surfSignal: null, loading: false };
const sourceTide = {
  date: '2026-12-17', lowTime: '2026-12-17T04:30:00Z', highTime: '2026-12-17T11:00:00Z',
  lowHeightM: 0.4, highHeightM: 1.6, station: CLOUD_9_TIDE_SOURCE.station,
  distanceKm: CLOUD_9_TIDE_SOURCE.distanceKm, source: CLOUD_9_TIDE_SOURCE,
};
const sourceModel = buildSiargaoSurfSignal({
  current: { time: '2026-12-17T09:45:00Z', swell_wave_height: 0.8, swell_wave_period: 10, swell_wave_direction: 35 },
}, briefingNow, sourceTide)!;

test('PeeBear keeps surf and same-day predicted tide first, without claiming observed surf or the next tide', () => {
  const [headline] = buildPeeBearBriefing({ ...briefingContext, surfSignal: sourceModel });
  assert.equal(headline, 'Offshore model 5:45 PM: 0.8 m at 10s. Barrio predicted low 12:30 PM, high 7 PM.');
  assert.doesNotMatch(headline, /rising|falling|safe|go surf|next tide/i);
  const afterLowStillForecast = buildPeeBearBriefing({ ...briefingContext, now: new Date('2026-12-17T10:10:00Z'), surfSignal: sourceModel })[0];
  assert.match(afterLowStillForecast, /predicted low 12:30 PM/);
  const differentDay = { ...sourceModel, tide: { ...sourceTide, date: '2026-12-16' } };
  assert.match(buildPeeBearBriefing({ ...briefingContext, surfSignal: differentDay })[0], /Tide unavailable/);
});

test('PeeBear will not report stale or inaccessible surf, or apply Siargao conditions in another area', () => {
  const stale = { ...sourceModel, modelTime: '2026-12-17T06:00:00Z' };
  const tooFarAhead = { ...sourceModel, modelTime: '2026-12-17T11:01:00Z' };
  for (const surfSignal of [null, stale, tooFarAhead]) {
    assert.match(buildPeeBearBriefing({ ...briefingContext, surfSignal })[0], /No current Siargao surf or tide/);
  }
  const facts = buildPeeBearBriefing({ ...briefingContext, siargao: false, areaLabel: 'Sydney', surfSignal: sourceModel });
  assert.equal(facts.length, 5);
  assert.equal(new Set(facts).size, 5);
  assert.match(facts[0], /covers Siargao only/);
  assert.match(facts[1], /No Tonight schedule/);
  assert.match(facts[2], /viewing Sydney/);
  assert.match(facts[3], /List shows a searchable view/);
  assert.match(facts[4], /Numbered pins.*Map key/);
  assert.doesNotMatch(facts.join(' '), /try|free idea|0\.8 m|VIP|book now|pay now/i);
});

test('Tonight is second, uses the destination clock, and counts only eligible public meetups', () => {
  const meetup = shapeMeetup({
    id: 'public', title: 'Photo walk', placeLabel: 'General Luna', venueId: null,
    approxLat: 9.79, approxLng: 126.158, startTime: new Date('2026-12-17T11:00:00Z'),
  }, { goingCount: 0, viewerIdentified: false, viewerRsvped: false, distanceKm: 0.4 });
  const dare = { ...meetup, type: 'dare' as const, startsAt: null, title: 'Unscheduled dare' };
  const expired = { ...meetup, startsAt: '2026-12-17T06:00:00Z', endsAt: '2026-12-17T09:00:00Z' };
  const snapshot = {
    center: { lat: 9.79, lng: 126.158, radiusKm: 5 },
    window: { startUtc: briefingNow.toISOString(), endUtc: '2026-12-17T20:00:00Z', tz: 'Asia/Manila' },
    totals: { activities: 3, dares: 1, meetups: 2, going: 0 }, activities: [meetup, dare, expired],
  };
  const facts = buildPeeBearBriefing({ ...briefingContext, snapshot, surfSignal: sourceModel });
  assert.equal(facts[1], 'Published meetup: Photo walk · Thu 7 PM.');
  assert.equal(facts[3], '1 public meetup listed within 5 km of this map view.');
  const nextNight = new Date('2026-12-17T20:01:00Z');
  assert.match(buildPeeBearBriefing({ ...briefingContext, snapshot, now: nextNight })[1],
    /Usual Friday in Siargao: Mama Coco \+ Barbosa\. Not confirmed\./);
});

test('Tonight uses vetted dated Compass schedules ahead of a clearly unconfirmed weekly guide', () => {
  const compass = {
    item: {
      venueId: 'room', venueSlug: 'open-room', venueName: 'Open Room', slug: 'acoustic-test', title: 'Acoustic set',
      startsAt: '2026-12-17T11:00:00.000Z', endsAt: '2026-12-17T12:00:00.000Z', eligibleUntil: '2026-12-17T11:45:00.000Z',
      scheduleSource: 'source-checked' as const,
    },
    copy: 'Scheduled from 7 PM', pin: false, muted: false, nextMs: null,
  };
  assert.equal(buildPeeBearBriefing({ ...briefingContext, compass })[1], 'Acoustic set at Open Room. Scheduled from 7 PM.');
  assert.equal(buildPeeBearBriefing({ ...briefingContext, compass: { ...compass, muted: true } })[1],
    'Usual Thursday in Siargao: Bed and Brew. Not confirmed.');
});
