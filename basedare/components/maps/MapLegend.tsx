'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Image from 'next/image';
import { Layers3, X } from 'lucide-react';
import { MEETUP_TYPES, MEETUP_TYPE_GLYPH, MEETUP_TYPE_LABELS } from '@/lib/meetups';
import { SURF_SPOT_PATHS } from '@/lib/map-surf-art';
import { BOAT_CREW_SPRITE, MAP_BADGE_EXAMPLES, MAP_PLACE_LABELS, MAP_RELIC_GLYPH } from './map-symbols';
import './night-atlas.css';

type Placement = { side: 'above' | 'below'; height: number };

export default function MapLegend({ className = '' }: { className?: string }) {
  const [placement, setPlacement] = useState<Placement | null>(null);
  const open = placement !== null;
  const panelId = useId();
  const titleId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const toggle = toggleRef.current;
    const panel = panelRef.current;
    if (!toggle || !panel) return;
    const map = toggle.closest('.basedare-maplibre-map');
    const visual = window.visualViewport;
    const measure = () => {
      const bounds = map?.getBoundingClientRect();
      const button = toggle.getBoundingClientRect();
      const top = Math.max(visual?.offsetTop ?? 0, bounds?.top ?? 0);
      const viewportBottom = visual ? visual.offsetTop + visual.height : window.innerHeight;
      const bottom = Math.min(viewportBottom, bounds?.bottom ?? viewportBottom);
      const above = button.top - top - 12;
      const below = bottom - button.bottom - 12;
      const next: Placement = {
        side: above >= below ? 'above' : 'below',
        height: Math.max(48, Math.floor(Math.max(above, below))),
      };
      setPlacement(prev => !prev || (prev.height === next.height && prev.side === next.side) ? prev : next);
    };
    measure();
    panel.focus({ preventScroll: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (map) observer?.observe(map);
    visual?.addEventListener('resize', measure);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      visual?.removeEventListener('resize', measure);
      window.removeEventListener('resize', measure);
    };
  }, [open]);

  const close = () => {
    setPlacement(null);
    toggleRef.current?.focus({ preventScroll: true });
  };

  return (
    <div className={`atlas-key ${className}`} onClick={event => event.stopPropagation()} onKeyDown={event => {
      if (event.key === 'Escape' && open) {
        event.stopPropagation();
        close();
      }
    }}>
      <button
        ref={toggleRef}
        type="button"
        className="atlas-key-toggle"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => open ? close() : setPlacement({ side: 'above', height: 160 })}
      >
        <Layers3 size={16} aria-hidden="true" /> Map key
      </button>
      {placement ? (
        <div
          ref={panelRef}
          tabIndex={-1}
          id={panelId}
          className="atlas-key-panel"
          role="region"
          aria-labelledby={titleId}
          data-side={placement.side}
          style={{ maxHeight: placement.height }}
        >
          <header className="atlas-key-header">
            <div><h2 id={titleId}>Map key</h2><p>Shapes show places. Badges show what’s happening.</p></div>
            <button type="button" className="atlas-key-close" aria-label="Close map key" onClick={close}>
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <ul className="atlas-key-places" aria-label="Place artwork">
            {Object.entries(MAP_PLACE_LABELS).map(([kind, label]) => (
              <li key={kind}><span className={`atlas-key-art adventure-sprite--${kind}`} aria-hidden="true" /><span>{label}</span></li>
            ))}
            <li>
              <svg className="atlas-key-art surf-spot-glyph" viewBox="0 0 48 44" aria-hidden="true">
                {SURF_SPOT_PATHS.map(path => <path key={path.d} className={path.className} d={path.d} />)}
              </svg>
              <span>Reef breaks in the water</span>
            </li>
            <li>
              <Image className="atlas-key-art" src={BOAT_CREW_SPRITE} alt="" width={32} height={32} unoptimized />
              <span>Outrigger crew</span>
            </li>
          </ul>
          <ul className="atlas-key-notes" aria-label="Map controls">
            <li><span className="atlas-key-cluster" aria-hidden="true">3</span><span>Grouped places. Tap to zoom.</span></li>
            <li><span className="atlas-key-selected" aria-hidden="true" /><span>Selected place, not a reward.</span></li>
          </ul>
          <details>
            <summary>Activity badges & meetups</summary>
            <ul className="atlas-key-badges">
              {MAP_BADGE_EXAMPLES.map(badge => (
                <li key={badge.kind}>
                  <span className={`atlas-key-badge atlas-key-badge--${badge.kind}`} aria-hidden="true">
                    {badge.kind === 'update'
                      ? <i />
                      : <><i>{MAP_RELIC_GLYPH[badge.kind]}</i>{badge.label}</>}
                  </span>
                  <span><strong>{badge.name}</strong><small>{badge.detail}</small></span>
                </li>
              ))}
            </ul>
            <p className="atlas-key-meetup-note">Free meetups use activity icons. A turquoise rim marks one happening now.</p>
            <ul className="atlas-key-meetups" aria-label="Meetup artwork">
              {MEETUP_TYPES.map(type => (
                <li key={type}><span aria-hidden="true">{MEETUP_TYPE_GLYPH[type]}</span>{MEETUP_TYPE_LABELS[type]}</li>
              ))}
            </ul>
          </details>
        </div>
      ) : null}
    </div>
  );
}
