'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Compass, X } from 'lucide-react';
import {
  MAP_COMPASS_COOLDOWN_MS,
  readMapCompass,
  type MapCompassReading,
  type MapCompassSample,
} from '@/lib/map-compass';
import styles from './map-compass.module.css';

export function useMapCompass(sample: MapCompassSample | null) {
  const [mutedUntil, setMutedUntil] = useState(0);
  const [lastTick, setLastTick] = useState(0);
  const tick = Math.max(lastTick, sample?.receivedAt ?? 0);
  const reading = useMemo(() => readMapCompass(sample, tick, mutedUntil), [sample, tick, mutedUntil]);

  useEffect(() => {
    const refresh = () => setLastTick(performance.now());
    const timeout = reading.nextMs === null ? null : window.setTimeout(refresh, reading.nextMs);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      if (timeout !== null) window.clearTimeout(timeout);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, [reading.nextMs, sample, tick]);

  return {
    reading,
    hide: () => {
      const at = performance.now();
      setLastTick(at);
      setMutedUntil(at + MAP_COMPASS_COOLDOWN_MS);
    },
  };
}

type FreeIdea = { title: string; href: string };
export default function MapCompass({ reading, idea, onHide }: {
  reading: MapCompassReading;
  idea: FreeIdea;
  onHide: () => void;
}) {
  if (reading.muted) return null;
  const { item } = reading;
  const href = item ? '/events/' + encodeURIComponent(item.slug) : idea.href;
  const title = item?.title ?? idea.title;
  return <aside className={styles.card} aria-label="Map Compass">
    <Link href={href} prefetch={false} className={styles.link}>
      <Compass aria-hidden="true" size={20} className={styles.compass} />
      <span className={styles.copy}>
        <span className={styles.eyebrow}>Map Compass</span>
        <strong>{title}</strong>
        <span>{item ? item.venueName + ' · ' + reading.copy : reading.copy}</span>
        {item && <span className={styles.source}>{item.scheduleSource === 'venue-schedule' ? 'Venue-backed schedule' : 'Source checked'} · Check before going</span>}
      </span>
      <ArrowUpRight aria-hidden="true" size={15} className={styles.arrow} />
    </Link>
    <button type="button" onClick={onHide} aria-label="Hide Map Compass for 10 minutes" className={styles.hide}>
      <X aria-hidden="true" size={17} />
    </button>
  </aside>;
}
