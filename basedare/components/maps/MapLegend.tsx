'use client';

import { useEffect, useRef, useState } from 'react';
import { BadgeCheck, Info, MoonStar, Sparkles, UsersRound, X, Zap } from 'lucide-react';

/** Measure available space when opening so the key fits a scrolled mobile map. */
export default function MapLegend({ className = '' }: { className?: string }) {
  const [availableHeight, setAvailableHeight] = useState<number | null>(null);
  const open = availableHeight !== null;
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // Keep the legend inside the map after rotation, viewport or address-bar changes.
  // CSS handles the normal case. Never subscribe to map movement or document scroll.
  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const toggle = toggleRef.current;
    if (!panel || !toggle) return;
    const viewport = toggle.closest('.basedare-maplibre-map');
    const measure = () => {
      const top = Math.max(0, viewport?.getBoundingClientRect().top ?? 0);
      setAvailableHeight(Math.max(96, toggle.getBoundingClientRect().top - top - 76));
    };
    measure();
    panel.focus({ preventScroll: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (viewport) observer?.observe(viewport);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [open]);
  const close = () => { setAvailableHeight(null); toggleRef.current?.focus({ preventScroll: true }); };
  return (
    <div className={`map-key ${className}`} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === 'Escape') close(); }}>
      <button ref={toggleRef} type="button" className="map-key-toggle" aria-expanded={open} aria-controls="basedare-map-key" onClick={() => open ? close() : setAvailableHeight(160)}><Info size={15} aria-hidden="true" /><span>Map key</span></button>
      {open ? <div ref={panelRef} tabIndex={-1} id="basedare-map-key" className="map-key-panel" role="region" aria-label="Map key" style={{ maxHeight: availableHeight }}>
        <div className="map-key-header"><div><p className="map-key-heading">Map key</p></div><button type="button" className="map-key-close" aria-label="Close map key" onClick={close}><X size={15} aria-hidden="true" /></button></div>
        <p className="map-key-intro">Icons show places. Badges show what you can do.</p>
        <ul>
          <li><span className="map-key-example map-key-place" aria-hidden="true" /><span><strong>Places</strong><small>Cafés, bars, surf spots and more</small></span></li>
          <li><span className="map-key-example map-key-paid" aria-hidden="true"><Zap size={20} strokeWidth={2.5} /></span><span><strong>Paid dare</strong><small>A challenge with a reward</small></span></li>
          <li><span className="map-key-example map-key-free" aria-hidden="true"><Sparkles size={20} strokeWidth={2.5} /></span><span><strong>Free challenge</strong><small>Join without a cash reward</small></span></li>
          <li><span className="map-key-example map-key-meet" aria-hidden="true"><UsersRound size={19} strokeWidth={2.5} /></span><span><strong>Meetup or crew</strong><small>People making a plan</small></span></li>
          <li><span className="map-key-example map-key-tonight" aria-hidden="true"><MoonStar size={20} strokeWidth={2.5} /></span><span><strong>Tonight</strong><small>Listed for this evening</small></span></li>
          <li><span className="map-key-example map-key-update" aria-hidden="true"><BadgeCheck size={20} strokeWidth={2.5} /></span><span><strong>Recent update</strong><small>A verified visit or contribution</small></span></li>
        </ul>
        <p className="map-key-footer"><span aria-hidden="true">3</span> Grouped places. Tap to zoom in.</p>
      </div> : null}
      <style jsx>{`

        .map-key {
          position: absolute;
          right: max(12px, env(safe-area-inset-right));
          bottom: 114px;
          z-index: 30;
          color: #fcfbff;
          font-family: var(--font-alpha), Figtree, system-ui, sans-serif;
        }
        .map-key-toggle, .map-key-panel {
          border: 1px solid #a19bc557;
          background: radial-gradient(ellipse at top left,#37295566,transparent 60%),
                      linear-gradient(148deg,#191928fc,#0b0c16fd);
          box-shadow: inset 0 1px 0 #fff2, inset 0 -2px 0 #08070e88, 0 3px 6px #03031155, 0 10px 28px #03031155;
        }
        .map-key-toggle {
          display: flex; min-height: 44px; align-items: center; justify-content: center;
          gap: 8px; padding: 0 14px; cursor: pointer; border-radius: 15px;
          font-size: 13px; font-weight: 700; touch-action: manipulation;
        }
        .map-key-toggle :global(svg) { color: #ffda76; }
        .map-key-toggle:hover, .map-key-toggle[aria-expanded="true"] { border-color: #ffdf88; color: #ffdf88; }
        .map-key-toggle:focus-visible, .map-key-close:focus-visible { outline: 3px solid #89f6fe; outline-offset: 2px; }
        .map-key-panel {
          position: absolute; right: 0; bottom: calc(100% + 8px);
          width: min(306px,calc(100vw - 48px - env(safe-area-inset-left) - env(safe-area-inset-right)));
          overflow-y: auto; overscroll-behavior: contain; padding: 0 16px 14px;
          border-radius: 22px; box-shadow: 0 20px 50px #02010c8f, inset 0 1px 0 #fff2;
        }
        .map-key-panel:focus-visible { outline: 2px solid #a3f3f7; outline-offset: 2px; }
        .map-key-header {
          display: flex; align-items: center; justify-content: space-between; gap: 8px;
          position: sticky; top: 0; z-index: 1; margin-inline: -16px; padding: 5px 12px 2px 16px;
          background: linear-gradient(#1c1b2c 87%,#1c1b2c00);
        }
        .map-key-close { display: grid; width: 44px; height: 44px; flex-shrink: 0; place-items: center; border-radius: 50%; color: #e6e1f3; }
        .map-key-close:hover { background: #ffffff0a; color: #fff; }
        .map-key-heading { margin: 0; font-size: 21px; line-height: 1.1; font-weight: 800; letter-spacing: -.035em; }
        .map-key-intro { margin: 0 0 13px; color: #d2cdde; font-size: 13px; line-height: 1.35; }
        ul { display: grid; gap: 11px; margin: 0; padding: 0; list-style: none; }
        li { display: flex; align-items: center; gap: 11px; }
        strong, small { display: block; }
        strong { font-size: 14px; font-weight: 800; line-height: 1.3; }
        small { margin-top: 1px; color: #bcb9cd; font-size: 12px; line-height: 1.35; }
        .map-key-example {
          display: grid; position: relative; width: 36px; height: 36px; flex: 0 0 36px;
          place-items: center; border: 1px solid #ffffff27; border-radius: 12px;
          background: #ffffff08; box-shadow: 0 3px 5px #04041052,inset 0 1px 0 #fff1;
          font-size: 20px; font-weight: 800; line-height: 1;
        }
        .map-key-place { background: url('/assets/map/graffiti-v1/cafe.webp') center/38px no-repeat; }
        .map-key-paid { color: #f5d66b; border-color: #f5c5184d; background: #f5c5180c; }
        .map-key-free { color: #67e8f9; border-color: #22d3ee4d; background: #22d3ee0c; }
        .map-key-meet { color: #67e8f9; letter-spacing: 2px; font-size: 15px; }
        .map-key-tonight { color: #d7baff; border-color: #b87fff4d; }
        .map-key-update { color: #fff; font-size: 25px; }
        .map-key-footer { display: flex; align-items: center; gap: 9px; margin: 14px 0 0; padding-top: 12px; border-top: 1px solid #ffffff14; color: #c6c2d8; font-size: 12px; line-height: 1.5; }
        .map-key-footer span { display: grid; width: 24px; height: 24px; flex-shrink: 0; place-items: center; border: 1px solid #b87fff66; border-radius: 50%; color: #fff; font-size: 12px; font-weight: 800; }
        @media (min-width: 768px) { .map-key { right: max(20px, env(safe-area-inset-right)); bottom: max(20px, env(safe-area-inset-bottom)); } }
      `}</style>
    </div>
  );
}
