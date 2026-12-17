import recordings from './peebear-recordings.json' with { type: 'json' };

export const BEAR_MOUTH_SHAPES = ['MBP', 'A', 'E', 'O', 'U', 'FV', 'L', 'CH'] as const;
export type BearMouthShape = (typeof BEAR_MOUTH_SHAPES)[number];
export type BearMouth = { shape: BearMouthShape; weight: number };
type Recording = {
  index: number;
  file: string;
  sha256: string;
  bytes: number;
  durationMs: number;
  audibleOnsetMs: number;
  timebaseHz: number;
  rmsU8: string;
};
const catalog: Readonly<Record<string, Recording | undefined>> = recordings;
export const PEEBEAR_AUDIO_DIR = '/assets/map/peebear-voice/';
const SAFE_BASENAME = /^[a-z0-9][a-z0-9-]{1,78}\.mp3$/;
const CLOSED: BearMouth = { shape: 'MBP', weight: 1 };

/** Never select a recording by category alone. Live words must match exactly. */
export function peeBearRecording(beat: number, line: string): Recording | undefined {
  const hit = Object.prototype.hasOwnProperty.call(catalog, line) ? catalog[line] : undefined;
  return hit?.index === beat && SAFE_BASENAME.test(hit.file) ? hit : undefined;
}

export function peeBearLocalVoice(voices: readonly SpeechSynthesisVoice[]) {
  const english = voices.filter(voice => voice.localService === true && /^en(?:[-_]|$)/i.test(voice.lang));
  return english.find(voice => voice.default) ?? english.find(voice => /^en[-_]PH$/i.test(voice.lang)) ?? english[0];
}

/** Convert only known units in exact numeric fields, never names or arbitrary text. */
export function peeBearSpokenLine(beat: number, line: string) {
  if (beat === 0) {
    return line.replace(
      /^(Offshore model [^:]+(?::\d{2})? (?:AM|PM): )(\d+(?:\.\d)?) m at (\d+)s\./,
      (_match, prefix: string, metres: string, seconds: string) =>
        `${prefix}${metres} ${Number(metres) === 1 ? 'metre' : 'metres'} at ${seconds} ${seconds === '1' ? 'second' : 'seconds'}.`,
    );
  }
  if (beat === 3) {
    return line.replace(/^(\d+ public meetups? listed within )(\d+(?:\.\d+)?) km of this map view\.$/,
      (_match, prefix: string, km: string) => `${prefix}${km} ${Number(km) === 1 ? 'kilometre' : 'kilometres'} of this map view.`);
  }
  return line;
}

type Recorded = { line: string; kind: 'media'; src: string; clip: Recording; samples: string; playing: boolean };
type Native = {
  line: string; kind: 'native'; synth: SpeechSynthesis; utterance: SpeechSynthesisUtterance;
  boundaryAt: number; word: string;
};
type Active = Recorded | Native;

function shapeFor(unit: string): BearMouthShape {
  if (/^(?:ch|sh|j|zh)/i.test(unit)) return 'CH';
  if (/^[bmp]/i.test(unit)) return 'MBP';
  if (/^[fv]/i.test(unit)) return 'FV';
  if (/^l/i.test(unit)) return 'L';
  if (/^o/i.test(unit)) return 'O';
  if (/^[uwq]/i.test(unit)) return 'U';
  if (/^[eiy]/i.test(unit)) return 'E';
  return 'A';
}

/**
 * All playback enters through the tap handler. No prefetch or forecast payloads
 * go to a provider. Native speech may be unavailable on a given device; never
 * substitute a remote, default or unverified OS voice.
 */
export function createMapPeeBearVoice(audio: HTMLAudioElement) {
  let active: Active | null = null;
  const native = typeof window.SpeechSynthesisUtterance === 'function' ? window.speechSynthesis : undefined;

  // Retrieve the device list once to allow browsers to populate it. Do not
  // queue any text, start a permission flow or auto-speak on voiceschanged.
  try { native?.getVoices(); } catch { /* Static clips and captions still work. */ }

  const stop = () => {
    const item = active;
    active = null; // Invalidate callbacks before cancellation, including reentrant events.
    if (item?.kind === 'native') {
      item.utterance.onend = item.utterance.onerror = item.utterance.onstart = item.utterance.onboundary = null;
      try { item.synth.cancel(); } catch { /* Native engine refused cancellation. */ }
    }
    if (audio.hasAttribute('src')) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
  };
  const mediaPlaying = () => {
    if (active?.kind === 'media' && audio.getAttribute('src') === active.src)
      active.playing = !audio.paused && !audio.ended && audio.readyState >= 2;
  };
  const mediaWaiting = () => { if (active?.kind === 'media') active.playing = false; };
  const mediaDone = () => { if (active?.kind === 'media' && (audio.ended || audio.error)) stop(); };
  audio.addEventListener('playing', mediaPlaying);
  audio.addEventListener('waiting', mediaWaiting);
  audio.addEventListener('pause', mediaWaiting);
  audio.addEventListener('ended', mediaDone);
  audio.addEventListener('error', mediaDone);

  function say(beat: number, line: string) {
    const wasOurNative = active?.kind === 'native';
    stop();
    if (!line.trim() || document.hidden) return;
    const clip = peeBearRecording(beat, line);
    if (clip) {
      const src = PEEBEAR_AUDIO_DIR + clip.file;
      let samples = '';
      try { samples = window.atob(clip.rmsU8); } catch { /* Audio is still usable without mouth data. */ }
      const item: Recorded = { kind: 'media', line, src, clip, samples, playing: false };
      active = item;
      audio.src = src;
      try {
        void audio.play().catch(() => { if (active === item) stop(); });
      } catch { if (active === item) stop(); }
      return;
    }
    // Treat public titles as plain words only. The API also accepts SSML;
    // never let a title or label unambiguously supply markup to the engine.
    if (!native || /[<>]/.test(line)) return;
    try {
      if (native.paused || (!wasOurNative && (native.pending || native.speaking))) return;
      const localVoice = peeBearLocalVoice(native.getVoices());
      if (!localVoice) return;
      const utterance = new window.SpeechSynthesisUtterance(peeBearSpokenLine(beat, line));
      utterance.voice = localVoice;
      utterance.lang = localVoice.lang;
      utterance.pitch = 0.86;
      utterance.rate = 0.92;
      const item: Native = { kind: 'native', line, synth: native, utterance, boundaryAt: -1, word: '' };
      active = item;
      const word = (charIndex: number) => {
        if (active !== item || !Number.isInteger(charIndex) || charIndex < 0 || charIndex >= utterance.text.length) return;
        item.word = utterance.text.slice(charIndex).match(/^\s*([\p{L}\p{N}]+(?:[.'’][\p{L}\p{N}]+)*)/u)?.[1] ?? '';
        item.boundaryAt = performance.now();
      };
      utterance.onstart = () => word(0);
      utterance.onboundary = event => { if (event.name === 'word') word(event.charIndex); };
      utterance.onend = utterance.onerror = () => { if (active === item) active = null; };
      native.speak(utterance);
    } catch { if (active?.kind === 'native') stop(); }
  }

  return {
    say,
    stop,
    current: () => active?.line,
    mouth(): BearMouth | null {
      if (!active) return null;
      if (active.kind === 'media') {
        if (!active.playing || audio.paused || audio.ended || audio.seeking || audio.muted || !audio.volume || audio.readyState < 2) return null;
        const at = Math.floor(audio.currentTime * active.clip.timebaseHz);
        const energy = (active.samples.charCodeAt(at) || 0) / 255;
        return energy < 0.025 ? CLOSED : { shape: 'A', weight: Math.min(0.94, energy) };
      }
      if (active.boundaryAt < 0 || active.synth.paused) return null;
      // Many local engines omit word events. Use an onset cue as available;
      // do not run an artificial repeating talk loop independent of audio.
      const age = performance.now() - active.boundaryAt;
      const span = Math.min(360, 118 + active.word.length * 31);
      if (!active.word || age > span) return CLOSED;
      const progress = age / span;
      const shape = shapeFor(active.word.slice(Math.min(active.word.length - 1, Math.floor(progress * active.word.length))));
      return { shape, weight: shape === 'MBP' ? 1 : 0.47 + Math.sin(Math.PI * progress) * 0.37 };
    },
    dispose() {
      stop();
      audio.removeEventListener('playing', mediaPlaying);
      audio.removeEventListener('waiting', mediaWaiting);
      audio.removeEventListener('pause', mediaWaiting);
      audio.removeEventListener('ended', mediaDone);
      audio.removeEventListener('error', mediaDone);
    },
  };
}
