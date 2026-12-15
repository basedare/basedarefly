'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ChallengeDeadline } from '../../lib/discovery-challenge-window';
import { AtlasChallengeDeadline, useAtlasChallengeDeadline } from './AtlasChallengeDeadline';
import { readAtlasDeadline, sampleAtlasDeadline, type AtlasDeadlineSample } from './atlas-challenge-clock';

type ChallengeRef = {
  id: string;
  shortId: string;
  title: string;
  venueSlug: string;
};

type AtlasPlaceChallengeProps = {
  challenge: ChallengeRef;
  latitude: number;
  longitude: number;
  timeZone?: string | null;
};

type PreviewState = {
  mode: 'checking' | 'ready' | 'unavailable';
  sample: AtlasDeadlineSample | null;
  verifiedOnce: boolean;
  reveal?: boolean;
};

async function readSelectedChallenge(
  challenge: Pick<ChallengeRef, 'id' | 'shortId' | 'venueSlug'>,
  latitude: number,
  longitude: number,
  signal: AbortSignal,
) {
  // Refresh only this venue's confirmed challenge. No player location, auth
  // details, write, or global map poll are needed to verify its window.
  const url = new URL('/api/dares/nearby', window.location.origin);
  url.searchParams.set('lat', String(latitude));
  url.searchParams.set('lng', String(longitude));
  url.searchParams.set('radius', '1');
  url.searchParams.set('limit', '50');
  const sentAt = performance.now();
  const response = await fetch(url, { cache: 'no-store', signal });
  if (!response.ok) return null;
  const payload = await response.json() as {
    success?: boolean;
    data?: { dares?: Array<{
      id: string; shortId?: string; venueSlug?: string; status?: string; isCommunitySpark?: boolean;
      deadline?: ChallengeDeadline | null;
    }> };
  };
  if (payload.success !== true || !Array.isArray(payload.data?.dares)) return null;
  const dare = payload.data.dares.find(row => row.id === challenge.id && row.shortId === challenge.shortId
    && row.venueSlug === challenge.venueSlug && row.status === 'PENDING' && row.isCommunitySpark === true);
  return sampleAtlasDeadline(dare?.deadline, response.headers, sentAt, performance.now());
}

function ChallengeDetails({ challenge, latitude, longitude, timeZone }: AtlasPlaceChallengeProps) {
  const { id, shortId, venueSlug } = challenge;
  const [view, setView] = useState<PreviewState>({ mode: 'checking', sample: null, verifiedOnce: false });
  const activeRead = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    if (activeRead.current) return;
    const controller = new AbortController();
    activeRead.current = controller;
    setView(current => current.mode === 'checking' ? current : { ...current, mode: 'checking', reveal: false });
    try {
      const next = await readSelectedChallenge({ id, shortId, venueSlug }, latitude, longitude, controller.signal);
      if (controller.signal.aborted) return;
      const now = performance.now();
      setView(current => {
        // Don't turn a known elapsed window back into an actionable unknown
        // just because the server no longer lists it.
        const elapsed = current.sample && readAtlasDeadline(current.sample, now).phase === 'closed';
        return {
          mode: next ? 'ready' : 'unavailable',
          sample: next ?? (elapsed ? current.sample : null),
          verifiedOnce: next !== null || current.verifiedOnce,
          reveal: next !== null && !current.verifiedOnce,
        };
      });
    } catch {
      if (controller.signal.aborted) return;
      const now = performance.now();
      setView(current => ({
        ...current, mode: 'unavailable',
        sample: current.sample && readAtlasDeadline(current.sample, now).phase === 'closed' ? current.sample : null,
      }));
    } finally {
      if (activeRead.current === controller) activeRead.current = null;
    }
  }, [id, shortId, venueSlug, latitude, longitude]);

  useEffect(() => {
    const firstRead = window.setTimeout(() => { void reload(); }, 0);
    return () => {
      window.clearTimeout(firstRead);
      activeRead.current?.abort();
      activeRead.current = null;
    };
  }, [reload]);

  const reading = useAtlasChallengeDeadline(view.sample, () => { void reload(); });
  const closed = reading?.phase === 'closed';
  const active = view.mode === 'ready' && reading?.phase === 'open';
  const hasReadout = Boolean(reading) && (view.mode === 'ready' || closed);

  return (
    <div className="atlas-place-challenge-details">
      {hasReadout ? <AtlasChallengeDeadline reading={reading} sample={view.sample} timeZone={timeZone} reveal={view.reveal} /> : (
        <p className="atlas-place-challenge-notice" role="status">
          {view.mode === 'unavailable' ? 'Challenge availability couldn’t be confirmed.' : 'Checking availability…'}
        </p>
      )}
      <div className="atlas-place-challenge-controls">
        {view.verifiedOnce ? (
          <a role="link" tabIndex={0} aria-disabled={!active}
            href={active ? '/dare/' + encodeURIComponent(shortId) : undefined}
            onClick={event => {
              if (!active || !view.sample || readAtlasDeadline(view.sample, performance.now()).phase !== 'open') {
                event.preventDefault();
              }
            }}>
            {closed ? 'Challenge closed' : 'View dare'}
          </a>
        ) : null}
        {view.mode === 'unavailable' && !closed ? (
          <button type="button" onClick={() => { void reload(); }}>Check again</button>
        ) : null}
      </div>
    </div>
  );
}

/** Only mount for a confirmed free challenge at the selected canonical venue. */
export function AtlasPlaceChallenge(props: AtlasPlaceChallengeProps) {
  const { challenge } = props;
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  return (
    <div className="atlas-place-challenge">
      <button type="button" className="atlas-place-challenge-toggle" aria-expanded={expanded}
        aria-controls={expanded ? panelId : undefined} onClick={() => setExpanded(open => !open)}>
        <span><small>Free challenge</small><strong>{challenge.title}</strong></span>
        <svg viewBox="0 0 20 20" height="18" width="18" aria-hidden="true">
          <path d={expanded ? 'm5.5 12 4.5-4.5 4.5 4.5' : 'm5.5 8 4.5 4.5 4.5-4.5'} fill="none"
            stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {expanded ? <div id={panelId}><ChallengeDetails key={challenge.id} {...props} /></div> : null}
    </div>
  );
}
