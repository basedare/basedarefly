'use client';

import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Focus, List, Map as MapIcon, MapPin, Search, X } from 'lucide-react';
import type { AdventureSpriteKind } from '@/lib/map-adventure-policy';
import { SURF_SPOT_PATHS } from '@/lib/map-surf-art';
import { MAP_PLACE_LABELS } from './map-symbols';

export type AtlasNearbyRow = {
  id: string;
  name: string;
  kind: AdventureSpriteKind | 'reef';
  selected: boolean;
  keywords?: string;
  onSelect: () => void;
};

type AtlasFreeIdea = { title: string; minutes: number; href: string };

export function AtlasMapHeader({ showingList, setShowingList, mapButtonRef, standalone = false }: {
  showingList: boolean;
  setShowingList: (value: boolean) => void;
  mapButtonRef?: Ref<HTMLButtonElement>;
  standalone?: boolean;
}) {
  return (
    <div className="atlas-map-header">
      {standalone ? <Link className="atlas-wordmark" href="/" aria-label="BaseDare home">
        <Image src="/assets/basedare-wordmark-liquid-v2.webp" alt="" width={174} height={44} unoptimized />
      </Link> : null}
      <div className="atlas-map-switch" role="group" aria-label="Discovery view">
        <button type="button" ref={mapButtonRef} aria-pressed={!showingList} onClick={() => setShowingList(false)}>
          <MapIcon size={17} aria-hidden="true" /> Map
        </button>
        <button type="button" aria-pressed={showingList} onClick={() => setShowingList(true)}>
          <List size={17} aria-hidden="true" /> List
        </button>
      </div>
    </div>
  );
}

export function AtlasMapUnavailable({ onReload }: { onReload: () => void }) {
  return (
    <aside className="atlas-map-unavailable" aria-label="Map availability">
      <div role="status">
        <p className="atlas-map-unavailable-title">3D map unavailable</p>
        <p>This browser couldn’t start the map. List and Free Ideas still work.</p>
      </div>
      <button type="button" onClick={onReload}>Reload map</button>
    </aside>
  );
}

function searchLabel(text: string) {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase().trim();
}

const labelFor = (kind: AtlasNearbyRow['kind']) => kind === 'reef' ? 'Reef breaks' : MAP_PLACE_LABELS[kind];

export function AtlasNearbyList({ areaLabel, rows, idea, status, onClose, footer }: {
  areaLabel: string;
  rows: AtlasNearbyRow[];
  idea?: AtlasFreeIdea;
  status: 'loading' | 'ready' | 'error' | 'offline';
  onClose: () => void;
  footer?: ReactNode;
}) {
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const q = searchLabel(query);
  const matching = rows
    .filter(row => searchLabel(row.name + ' ' + labelFor(row.kind) + ' ' + (row.keywords ?? '')).includes(q))
    .sort((a, b) => Number(b.selected) - Number(a.selected) || a.name.localeCompare(b.name));
  const showIdea = idea && searchLabel(idea.title + ' free idea').includes(q);
  const ideaRow = showIdea ? (
    <li className="atlas-list-idea" key="atlas-free-idea">
      <Link href={idea.href} className="atlas-list-row" prefetch={false}>
        <Image src="/assets/peebear-head.webp" width={42} height={32} alt="" unoptimized />
        <span><strong>{idea.title}</strong><small>Free idea · Anywhere · {idea.minutes} min</small></span>
      </Link>
    </li>
  ) : null;
  useEffect(() => {
    // Keep phone keyboards closed until the search field is tapped.
    if (window.matchMedia('(pointer: fine)').matches) inputRef.current?.focus({ preventScroll: true });
  }, []);
  const rowFor = (row: AtlasNearbyRow) => (
    <li key={row.id}>
      <button type="button" className="atlas-list-row" aria-current={row.selected ? 'location' : undefined} onClick={row.onSelect}>
        {row.kind === 'reef' ? (
          <svg className="atlas-list-art surf-spot-glyph" viewBox="0 0 48 44" aria-hidden="true">
            {SURF_SPOT_PATHS.map(path => <path key={path.d} className={path.className} d={path.d} />)}
          </svg>
        ) : <span className={`atlas-list-art adventure-sprite--${row.kind}`} aria-hidden="true" />}
        <span><strong>{row.name}</strong><small>{labelFor(row.kind)}</small></span>
        <MapPin size={17} aria-hidden="true" className="atlas-list-location" />
      </button>
    </li>
  );
  return (
    <aside className="atlas-discovery-list" aria-labelledby={titleId} onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
    }}>
      <header>
        <h2 id={titleId}>Explore {areaLabel}</h2>
        <button className="atlas-round-close" type="button" aria-label="Close list" onClick={onClose}><X size={18} /></button>
      </header>
      <label className="atlas-list-search">
        <Search size={18} aria-hidden="true" />
        <input ref={inputRef} type="search" placeholder="Find a place or activity" aria-label="Find a place or activity"
          value={query} onChange={event => { setQuery(event.target.value); if (scrollRef.current) scrollRef.current.scrollTop = 0; }} />
      </label>
      <p className="atlas-list-count" aria-live="polite">
        {status === 'offline' && rows.length === 0 ? 'Place data isn’t available for this area.' : status === 'error' ? 'Places couldn’t be refreshed.' : status === 'loading' && matching.length === 0 ? 'Checking nearby places…' : `${matching.length} ${matching.length === 1 ? 'place' : 'places'}`}
        {showIdea ? ' · 1 free idea' : ''}
      </p>
      <div ref={scrollRef} className="atlas-list-scroll">
        <ul>
          {matching[0]?.selected ? rowFor(matching[0]) : null}
          {ideaRow}
          {(matching[0]?.selected ? matching.slice(1) : matching).map(rowFor)}
        </ul>
        {!ideaRow && matching.length === 0 && (status === 'ready' || (status === 'offline' && rows.length > 0)) ? <p className="atlas-list-empty">{q ? 'No matches. Try a shorter search.' : 'No places match this map view yet.'}</p> : null}
      </div>
      {footer ? <div className="atlas-list-footer">{footer}</div> : null}
    </aside>
  );
}

export function AtlasPlaceSummary({ title, kind, description, address, detailsHref, onClose, onZoom, onDetails, dragHandle, challengePreview }: {
  title: string;
  kind: AdventureSpriteKind;
  description?: string | null;
  address?: string | null;
  detailsHref?: string | null;
  onClose: () => void;
  onZoom?: () => void;
  onDetails: () => void;
  dragHandle?: ReactNode;
  challengePreview?: ReactNode;
}) {
  const titleId = useId();
  return (
    <section className="atlas-place-summary" aria-labelledby={titleId}>
      {dragHandle}
      <div className="atlas-place-heading">
        <div><p>{MAP_PLACE_LABELS[kind]}</p><h2 id={titleId}>{title}</h2></div>
        <button className="atlas-round-close" type="button" onClick={onClose} aria-label="Close place panel"><X size={18} /></button>
      </div>
      {description || address ? <p className="atlas-place-description">{description || address}</p> : null}
      {challengePreview}
      <div className="atlas-place-actions">
        {onZoom ? <button type="button" onClick={onZoom}><Focus size={18} aria-hidden="true" />Zoom here</button> : null}
        {detailsHref ? <Link href={detailsHref} prefetch={false}>Details</Link> : <button type="button" onClick={onDetails}>Details</button>}
      </div>
    </section>
  );
}
