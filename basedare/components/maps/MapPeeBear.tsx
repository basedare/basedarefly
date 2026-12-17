'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { createMapPeeBearVoice } from './map-peebear-voice';
import type { BearGesture, BearPhase, BearScene } from './peebear-scene';
import styles from './map-peebear.module.css';
import type { PeeBearBriefing } from './map-peebear-tonight';

const SPEECH_EMOTES: readonly BearGesture[] = ['WaveRight', 'WaveRight', 'Hop', 'WaveRight', 'Hop'];
const EMOTE_LEAD_MS = 260;
const SPEECH_CHUNK_MS = 115;
const MUTE_KEY = 'basedare:peebear:muted';

type Rollout = { line: string; visible: string };
type SpeechRun = { timer: number; emote?: Animation };

export type MapCompanion = {
  obscured: boolean;
  spotOpen: boolean;
  fallback: boolean;
  briefing: PeeBearBriefing;
  onOpenTonight: (trigger: HTMLButtonElement) => void;
};

type Props = MapCompanion & { ideasOpen: boolean; freePick: number };

/** Keep every reaction local. The map supplies five short public facts. */
export default function MapPeeBear({ obscured, spotOpen, fallback, ideasOpen, freePick, briefing, onOpenTonight }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const voice = useRef<ReturnType<typeof createMapPeeBearVoice> | null>(null);
  const [muted, setMuted] = useState(false);
  const speech = useId();
  const bubble = useId();
  const [phase, setPhase] = useState<BearPhase>('peek');
  const [beat, setBeat] = useState(0);
  const lastBeat = useRef(0);
  const [rollout, setRollout] = useState<Rollout | null>(null);
  const speechRun = useRef<SpeechRun | null>(null);
  const [fits, setFits] = useState(false);
  const [reduced, setReduced] = useState(true);
  const [inView, setInView] = useState(false);
  const [moving, setMoving] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const [requested, setRequested] = useState(false);
  const [scene, setScene] = useState<BearScene | null>(null);
  const pending = useRef<{ name: BearGesture; until: number } | null>(null);
  const blocked = obscured || spotOpen || ideasOpen || keyOpen;
  const hidden = blocked || !fits;
  const paused = hidden || moving || !inView;
  const peek = phase === 'peek';
  const leaving = phase === 'dismissing';
  const open = !peek && !leaving;
  const line = peek ? '' : leaving ? 'Bah-bye!' : briefing[beat];
  const rollingLine = open && !reduced && !paused && rollout?.line === line ? rollout : null;
  const visibleLine = rollingLine?.visible ?? line;
  // The announcement updates on the first word reveal, then remains one full line.
  const announcement = rollingLine && !rollingLine.visible ? '' : line;

  useLayoutEffect(() => {
    if (!audio.current) return;
    try { setMuted(window.localStorage.getItem(MUTE_KEY) === '1'); } catch { /* Optional preference. */ }
    const controller = createMapPeeBearVoice(audio.current);
    voice.current = controller;
    const hide = () => { if (document.hidden) controller.stop(); };
    window.addEventListener('pagehide', controller.stop);
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', controller.stop);
      voice.current = null;
      controller.dispose();
    };
  }, []);
  useLayoutEffect(() => {
    const active = voice.current?.current();
    if (active && (paused || muted || !open || active !== line)) voice.current?.stop();
  }, [line, muted, open, paused]);
  useLayoutEffect(() => {
    if (!scene) return;
    scene.setMouthReader(() => voice.current?.mouth() ?? null);
    return () => scene.setMouthReader(null);
  }, [scene]);

  const cancelSpeech = useCallback(() => {
    const run = speechRun.current;
    if (!run) return;
    speechRun.current = null;
    window.clearTimeout(run.timer);
    run.emote?.cancel();
  }, []);
  useEffect(() => cancelSpeech, [cancelSpeech]);
  useEffect(() => {
    if (!open || reduced || paused || (rollout && rollout.line !== line)) {
      cancelSpeech();
      if (rollout) setRollout(null);
    }
  }, [cancelSpeech, line, open, paused, reduced, rollout]);

  useLayoutEffect(() => {
    const map = host.current?.closest<HTMLElement>('.basedare-maplibre-map');
    if (!map) return;
    const key = map.querySelector('.atlas-key-toggle');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let visible = true;
    const sync = () => {
      setKeyOpen(key?.getAttribute('aria-expanded') === 'true');
      setMoving(map.dataset.mapMoving === 'true');
      setReduced(motion.matches);
      setInView(visible && !document.hidden);
    };
    const observer = new MutationObserver(sync);
    observer.observe(map, { attributes: true, attributeFilter: ['data-map-moving'] });
    if (key) observer.observe(key, { attributes: true, attributeFilter: ['aria-expanded'] });
    const view = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    view?.observe(map);
    motion.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      observer.disconnect();
      view?.disconnect();
      motion.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  // The rail is a percentage of the actual map, not the window. A compact map
  // can run out of vertical space; step inwards rather than cover its controls.
  useLayoutEffect(() => {
    const node = host.current;
    const map = node?.closest<HTMLElement>('.basedare-maplibre-map');
    const ideas = map?.querySelector('.atlas-idea-button');
    const rail = map?.querySelector('.map-navigation-controls');
    if (!node || !map || !ideas || !rail || blocked) return;
    const place = () => {
      const rect = map.getBoundingClientRect();
      const nav = rail.getBoundingClientRect();
      const compass = map.querySelector('[aria-label="Map Compass"]');
      if (compass) resize?.observe(compass);
      const card = compass?.getBoundingClientRect();
      const width = peek ? 48 : 76;
      let bottom = rect.bottom - ideas.getBoundingClientRect().top + (peek ? 18 : 7);
      let right = peek ? 2 : 5;
      if (card && (!peek || rect.right - card.right < width + 3)) bottom = Math.max(bottom, rect.bottom - card.top + 8);
      if (nav.width && rect.bottom - bottom - width < nav.bottom + 6) {
        right = Math.max(right, rect.right - nav.left + 6);
        if (card) bottom = Math.max(bottom, rect.bottom - card.top + 8);
      }
      node.style.setProperty('--inset', right + 'px');
      node.style.setProperty('--foot', bottom + 'px');
      node.style.setProperty('--space', Math.floor(rect.width - right - 93) + 'px');
      setFits(rect.height - bottom >= 214 && rect.width - right >= 238);
    };
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    for (const target of [map, rail, ideas]) resize?.observe(target);
    window.addEventListener('resize', place);
    const layers = new MutationObserver(place);
    layers.observe(map, { childList: true });
    place();
    return () => { resize?.disconnect(); layers.disconnect(); window.removeEventListener('resize', place); };
  }, [blocked, peek]);

  useEffect(() => {
    if (requested || fallback || paused) return;
    const timer = window.setTimeout(() => setRequested(true), peek ? 750 : 0);
    return () => window.clearTimeout(timer);
  }, [requested, fallback, paused, peek]);

  useEffect(() => {
    const surface = canvas.current;
    if (!surface || !requested || fallback || !window.WebGL2RenderingContext) return;
    let instance: BearScene | undefined;
    const controller = new AbortController();
    const lost = () => {
      surface.style.opacity = '0';
      instance?.dispose();
      instance = undefined;
      setScene(null);
    };
    surface.addEventListener('webglcontextlost', lost);
    void import('./peebear-scene').then(async ({ loadBear }) => {
      controller.signal.throwIfAborted();
      const loaded = await loadBear(surface, controller.signal);
      if (controller.signal.aborted) return loaded.dispose();
      instance = loaded;
      setScene(loaded);
    }).catch(() => { /* The poster and both controls stay usable without WebGL. */ });
    return () => {
      controller.abort();
      surface.removeEventListener('webglcontextlost', lost);
      instance?.dispose();
      surface.style.opacity = '0';
      setScene(null);
    };
  }, [requested, fallback]);

  useEffect(() => {
    if (spotOpen) pending.current = { name: 'WaveRight', until: performance.now() + 12000 };
  }, [spotOpen]);
  useEffect(() => {
    if (freePick > 0) pending.current = { name: 'Hop', until: performance.now() + 12000 };
  }, [freePick]);
  useEffect(() => {
    scene?.update(phase, paused, reduced);
    if (paused || !scene) return;
    const cue = pending.current;
    pending.current = null;
    if (cue && !reduced && phase === 'active' && cue.until > performance.now()) scene.react(cue.name);
  }, [scene, phase, paused, reduced]);

  useEffect(() => {
    if (phase !== 'summoning' && phase !== 'dismissing') return;
    const timer = window.setTimeout(() => setPhase(leaving ? 'peek' : 'active'), reduced ? 0 : leaving ? 1080 : 420);
    return () => window.clearTimeout(timer);
  }, [phase, leaving, reduced]);

  const speak = (trusted: boolean) => {
    const next = open ? (lastBeat.current + 1) % briefing.length : 0;
    const target = briefing[next];
    const speakVoice = () => {
      if (paused || muted || !trusted) voice.current?.stop();
      else voice.current?.say(next, target);
    };
    lastBeat.current = next;
    setBeat(next);
    cancelSpeech();
    if (!open) setPhase(reduced ? 'active' : 'summoning');
    if (reduced || paused) {
      speakVoice();
      setRollout(null);
      return;
    }

    const words = target.match(/\S+\s*/gu) ?? [];
    const run: SpeechRun = { timer: 0 };
    speechRun.current = run;
    if (open && scene) scene.react(SPEECH_EMOTES[next], true);
    else if (open && stage.current?.animate) {
      // With a static poster, the same tap gets a very small nod instead.
      run.emote = stage.current.animate([
        { translate: '0 0' }, { translate: '0 -3px' }, { translate: '0 0' },
      ], { duration: 330, easing: 'ease-in-out' });
    }
    setRollout({ line: target, visible: '' });
    // Start from the input event. Deferring play/speak to an effect or the
    // caption timer loses gesture permission in some mobile browsers.
    speakVoice();
    let end = 0;
    const reveal = () => {
      if (speechRun.current !== run) return;
      end = Math.min(end + 2, words.length);
      setRollout({ line: target, visible: words.slice(0, end).join('').trimEnd() });
      if (end < words.length) run.timer = window.setTimeout(reveal, SPEECH_CHUNK_MS);
      else speechRun.current = null;
    };
    run.timer = window.setTimeout(reveal, EMOTE_LEAD_MS);
  };

  const dismiss = () => {
    voice.current?.stop();
    cancelSpeech();
    setRollout(null);
    setPhase(reduced ? 'peek' : 'dismissing');
    trigger.current?.focus({ preventScroll: true });
  };
  const toggleVoice = () => {
    const next = !muted;
    if (next) voice.current?.stop();
    setMuted(next);
    try { window.localStorage.setItem(MUTE_KEY, next ? '1' : '0'); } catch { /* In-memory mute still works. */ }
  };
  return (
    <div ref={host} className={styles.corner} data-phase={phase} data-moving={moving || undefined}
      data-static={!scene || undefined} hidden={hidden}
      onKeyDown={event => {
        if (open && event.key === 'Escape') { event.stopPropagation(); dismiss(); }
      }}>
      <audio hidden aria-hidden="true" preload="none" ref={audio} />
      <button type="button" className={styles.bear} ref={trigger}
        aria-label={open ? 'Next PeeBear update' : 'Summon PeeBear'} aria-expanded={open}
        aria-controls={bubble} aria-describedby={open ? speech : undefined}
        onClick={event => speak(event.nativeEvent.isTrusted)}>
        <span className={styles.stage} ref={stage} aria-hidden="true">
          <canvas className={styles.model} ref={canvas} />
        </span>
      </button>
      <span className={styles.speechLive} id={speech} role="status" aria-live="polite" aria-atomic="true">{announcement}</span>
      <div className={styles.bubble} id={bubble} hidden={peek}>
        {open ? <>
          <div className={styles.copySlot} aria-hidden="true">
            {briefing.map((fact, index) => <span key={index} className={styles.copySizer}>{fact}</span>)}
            <span data-peebear-caption="true">{visibleLine}</span>
          </div>
          <div className={styles.speechFooter}>
            <button type="button" className={styles.close} aria-label="Dismiss PeeBear" onClick={dismiss}>×</button>
            <button type="button" className={styles.voice} aria-label="PeeBear voice" aria-pressed={!muted}
              title={muted ? 'Turn on PeeBear voice' : 'Mute PeeBear'} onClick={toggleVoice}>
              {muted ? <VolumeX size={17} aria-hidden="true" /> : <Volume2 size={17} aria-hidden="true" />}
            </button>
            {beat !== 1 && <span className={styles.progress} aria-hidden="true">{beat + 1}/{briefing.length}</span>}
            {beat === 1 && <button type="button" className={styles.tonight} aria-controls="atlas-map-guide-content" aria-label="Tonight details"
              onClick={event => onOpenTonight(event.currentTarget)}>Tonight</button>}
          </div>
        </> : <span aria-hidden="true">{line}</span>}
      </div>
    </div>
  );
}
