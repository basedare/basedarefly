'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { formatAtlasDeadlineTime, readAtlasDeadline, type AtlasDeadlineReading, type AtlasDeadlineSample } from './atlas-challenge-clock';
import './atlas-challenge-deadline.css';

type RefreshReason = 'expired' | 'stale' | 'resume';

export function useAtlasChallengeDeadline(
  sample: AtlasDeadlineSample | null,
  onRefresh: (reason: RefreshReason, sample: AtlasDeadlineSample) => void,
): AtlasDeadlineReading | null {
  const [snapshot, setSnapshot] = useState<{ sample: AtlasDeadlineSample; reading: AtlasDeadlineReading } | null>(null);
  const refreshRef = useRef(onRefresh);
  useEffect(() => { refreshRef.current = onRefresh; }, [onRefresh]);

  useEffect(() => {
    if (!sample) return;
    let timer: number | undefined;
    let refreshRequested = false;
    let needsNewSample = document.visibilityState === 'hidden';

    const requestRefresh = (reason: RefreshReason) => {
      if (refreshRequested) return;
      refreshRequested = true;
      refreshRef.current(reason, sample);
    };
    const update = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === 'hidden') {
        needsNewSample = true;
        return;
      }
      const current = readAtlasDeadline(sample, performance.now());
      const reading: AtlasDeadlineReading = needsNewSample && current.phase !== 'closed'
        ? { phase: 'checking', reason: 'refresh', nextMs: null }
        : current;
      setSnapshot({ sample, reading });
      if (reading.phase === 'closed') requestRefresh('expired');
      else if (needsNewSample) requestRefresh('resume');
      else if (reading.phase === 'checking' && reading.reason === 'refresh') requestRefresh('stale');
      if (reading.nextMs !== null) timer = window.setTimeout(update, reading.nextMs);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') needsNewSample = true;
      update();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      needsNewSample = true;
      update();
    };
    timer = window.setTimeout(update, 0);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [sample]);

  // Never reuse the last challenge's reading while a new one is mounting.
  return snapshot?.sample === sample ? snapshot.reading : null;
}

export function AtlasChallengeDeadline({ sample, reading, timeZone, reveal = false }: {
  sample: AtlasDeadlineSample | null;
  reading: AtlasDeadlineReading | null;
  timeZone?: string | null;
  reveal?: boolean;
}) {
  const gradientId = useId();
  if (!sample || !reading) return null;
  const open = reading.phase === 'open';
  const closed = reading.phase === 'closed';
  return (
    <div className="atlas-challenge-window" data-window-state={reading.phase}>
      {open ? (
        <svg className="atlas-challenge-dial" data-reveal={reveal ? "true" : undefined} viewBox="0 0 48 48" width="42" height="42" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id={gradientId} x1="0" x2="1" y1="0" y2="1">
              <stop stopColor="#fff0bd" />
              <stop offset=".49" stopColor="#d4aa56" />
              <stop offset="1" stopColor="#7a5931" />
            </linearGradient>
          </defs>
          <circle className="atlas-challenge-dial-bezel" cx="24" cy="24" r="22" stroke={'url(#' + gradientId + ')'} />
          <circle className="atlas-challenge-dial-ticks" cx="24" cy="24" r="17.6" pathLength="60" />
          <circle className="atlas-challenge-dial-inlay" cx="24" cy="24" r="13.35" />
          <path className="atlas-challenge-dial-index" d="M24 3.8a20.2 20.2 0 0 1 18.45 11.9" />
          <path className="atlas-challenge-dial-hands" d="M24 15.5v8.3l5.5 3.9" />
          <circle className="atlas-challenge-dial-pivot" cx="24" cy="23.8" r="1.6" />
        </svg>
      ) : null}
      <div className="atlas-challenge-window-copy">
        {open ? (
          <>
            <p className="atlas-challenge-window-label" aria-hidden="true">Challenge closes in</p>
            <p className="atlas-challenge-window-reading" role="timer" aria-live="off">
              <span aria-hidden="true">{reading.short}</span>
              <span className="atlas-challenge-window-sr">Challenge closes in {reading.spoken}.</span>
            </p>
            <time className="atlas-challenge-window-exact" dateTime={sample.deadline.expiresAt}>
              {formatAtlasDeadlineTime(sample.deadline.expiresAt, timeZone)}
            </time>
          </>
        ) : (
          <p className="atlas-challenge-window-state">
            {closed ? 'Challenge window closed' : 'Checking availability…'}
          </p>
        )}
      </div>
      <span role="status" className="atlas-challenge-window-sr">
        {closed ? 'The challenge window has closed.' : ''}
      </span>
    </div>
  );
}
