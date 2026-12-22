// Dual-engine natural Turkish TTS service for KaşifHarita AI:
// 1) Primary: Live FastAPI Neural Turkish Voices (Ahmet, Defne, Emel MP3 via HTML5 Audio)
//    with smart sentence-chunk parallel prefetch so rich full-province narrations start fast
//    and flow seamlessly without gaps!
// 2) Fallback: Fixed Chromium-safe Web Speech API (window.speechSynthesis) for offline / GitHub Pages.

import type { TtsVoiceId } from '../types/game';

export interface SpeakOptions {
  rate?: number;
  pitch?: number;
  voice?: TtsVoiceId;
  onStart?: () => void;
  onEnd?: () => void;
}

export type TtsEngineKind = 'neural' | 'browser';
export type TtsPhase = 'idle' | 'loading' | 'speaking';
type TtsListener = (speaking: boolean) => void;
type TtsPhaseListener = (phase: TtsPhase) => void;

const API_BASE_URL: string =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
  'http://localhost:8000/api/v1';

let activePhase: TtsPhase = 'idle';
let activeUtteranceId = 0;
let activeAudio: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;
let activeFetchControllers: AbortController[] = [];
let activeFallbackTimer: number | null = null;
let cachedTurkishVoice: SpeechSynthesisVoice | null = null;
let lastUsedEngine: TtsEngineKind = 'neural';
let defaultTtsVoice: TtsVoiceId = 'ahmet';

const audioBlobCache = new Map<string, Blob>();
const listeners = new Set<TtsListener>();
const phaseListeners = new Set<TtsPhaseListener>();

export function setDefaultTtsVoice(voice: TtsVoiceId): void {
  defaultTtsVoice = voice;
}

export function getDefaultTtsVoice(): TtsVoiceId {
  return defaultTtsVoice;
}

export function getTtsPhase(): TtsPhase {
  return activePhase;
}

function notifyPhase(phase: TtsPhase): void {
  activePhase = phase;
  const isActive = phase !== 'idle';
  listeners.forEach((cb) => {
    try {
      cb(isActive);
    } catch {
      // Never break TTS flow on subscriber error
    }
  });
  phaseListeners.forEach((cb) => {
    try {
      cb(phase);
    } catch {
      // Never break TTS flow on subscriber error
    }
  });
}

function isBrowserSpeechSupported(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      Boolean(window.speechSynthesis) &&
      typeof window.SpeechSynthesisUtterance !== 'undefined'
    );
  } catch {
    return false;
  }
}

export function isTtsSupported(): boolean {
  try {
    return (
      (typeof window !== 'undefined' && typeof window.Audio !== 'undefined') ||
      isBrowserSpeechSupported()
    );
  } catch {
    return false;
  }
}

export function getActiveTtsEngine(): TtsEngineKind {
  return lastUsedEngine;
}

function pickBestTurkishVoice(): SpeechSynthesisVoice | null {
  if (!isBrowserSpeechSupported()) return null;
  try {
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return cachedTurkishVoice;

    const exactTr = voices.find((v) => v.lang.toLowerCase() === 'tr-tr');
    if (exactTr) {
      cachedTurkishVoice = exactTr;
      return exactTr;
    }

    const prefixTr = voices.find((v) => v.lang.toLowerCase().startsWith('tr'));
    if (prefixTr) {
      cachedTurkishVoice = prefixTr;
      return prefixTr;
    }

    const nameTr = voices.find((v) => v.name.toLowerCase().includes('turkish'));
    if (nameTr) {
      cachedTurkishVoice = nameTr;
      return nameTr;
    }
  } catch {
    // Safe fallback
  }
  return null;
}

if (isBrowserSpeechSupported()) {
  try {
    pickBestTurkishVoice();
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', () => {
        pickBestTurkishVoice();
      });
    }
  } catch {
    // Ignore in restricted environments
  }
}

export function subscribeTtsState(listener: TtsListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function subscribeTtsPhase(listener: TtsPhaseListener): () => void {
  phaseListeners.add(listener);
  return () => {
    phaseListeners.delete(listener);
  };
}

export function isCurrentlySpeaking(): boolean {
  if (activePhase !== 'idle') return true;
  if (activeAudio && !activeAudio.paused && !activeAudio.ended) {
    return true;
  }
  if (isBrowserSpeechSupported()) {
    try {
      return Boolean(window.speechSynthesis.speaking);
    } catch {
      return false;
    }
  }
  return false;
}

function cleanupAudio(): void {
  if (activeFetchControllers.length > 0) {
    for (const ctrl of activeFetchControllers) {
      try {
        ctrl.abort();
      } catch {
        // Ignore abort errors
      }
    }
    activeFetchControllers = [];
  }
  if (activeFallbackTimer !== null) {
    window.clearTimeout(activeFallbackTimer);
    activeFallbackTimer = null;
  }
  if (activeAudio) {
    try {
      activeAudio.onplay = null;
      activeAudio.onended = null;
      activeAudio.onerror = null;
      activeAudio.pause();
      activeAudio.currentTime = 0;
      activeAudio.src = '';
    } catch {
      // Ignore
    }
    activeAudio = null;
  }
  if (activeObjectUrl) {
    try {
      URL.revokeObjectURL(activeObjectUrl);
    } catch {
      // Ignore
    }
    activeObjectUrl = null;
  }
}

export function stopSpeaking(): void {
  activeUtteranceId += 1;
  cleanupAudio();
  if (isBrowserSpeechSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
  if (activePhase !== 'idle') {
    notifyPhase('idle');
  }
}

/**
 * Splits long narrations on natural Turkish sentence boundaries so the first
 * chunk (~220-280 chars) begins speaking quickly while subsequent chunks prefetch
 * in parallel for seamless, gap-free full-province storytelling.
 */
function splitIntoSpeechChunks(text: string): string[] {
  if (text.length <= 320) return [text];

  const sentences = text.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) ?? [text];
  const chunks: string[] = [];
  let current = '';

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;
    const maxForThisChunk = chunks.length === 0 ? 270 : 440;
    if (current && current.length + 1 + sentence.length > maxForThisChunk) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current.trim()) {
    chunks.push(current.trim());
  }

  // Merge a tiny trailing tail into the previous chunk for natural closing cadence
  if (chunks.length >= 2 && chunks[chunks.length - 1].length < 85) {
    const tail = chunks.pop()!;
    chunks[chunks.length - 1] = `${chunks[chunks.length - 1]} ${tail}`;
  }

  return chunks.length > 0 ? chunks : [text];
}

function speakWithBrowserFallback(
  cleaned: string,
  currentId: number,
  opts?: SpeakOptions
): void {
  lastUsedEngine = 'browser';
  if (!isBrowserSpeechSupported()) {
    if (currentId === activeUtteranceId) {
      notifyPhase('idle');
    }
    opts?.onEnd?.();
    return;
  }

  try {
    window.speechSynthesis.cancel();

    // Small 65ms delay works around Chromium/Windows bug where cancel() + immediate speak() drops audio.
    activeFallbackTimer = window.setTimeout(() => {
      activeFallbackTimer = null;
      if (currentId !== activeUtteranceId) return;

      const utterance = new window.SpeechSynthesisUtterance(cleaned);
      utterance.lang = 'tr-TR';
      utterance.rate = opts?.rate ?? 1.0;
      utterance.pitch = opts?.pitch ?? 1.02;

      const voice = pickBestTurkishVoice();
      if (voice) {
        utterance.voice = voice;
      }

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (currentId === activeUtteranceId) {
          notifyPhase('idle');
        }
        opts?.onEnd?.();
      };

      utterance.onstart = () => {
        if (currentId !== activeUtteranceId) return;
        notifyPhase('speaking');
        opts?.onStart?.();
      };
      utterance.onend = finish;
      utterance.onerror = finish;

      try {
        window.speechSynthesis.resume();
      } catch {
        // Ignore
      }
      window.speechSynthesis.speak(utterance);
    }, 65);
  } catch {
    if (currentId === activeUtteranceId) {
      notifyPhase('idle');
    }
    opts?.onEnd?.();
  }
}

async function fetchNeuralTtsBlob(
  chunkText: string,
  rate: number,
  voice: TtsVoiceId,
  controller: AbortController
): Promise<Blob | null> {
  const cacheKey = `${voice}|${rate.toFixed(2)}|${chunkText}`;
  const cached = audioBlobCache.get(cacheKey);
  if (cached) return cached;

  const timeoutId = window.setTimeout(() => {
    if (!controller.signal.aborted) {
      controller.abort();
    }
  }, 15000);

  try {
    const res = await fetch(`${API_BASE_URL}/ai/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: chunkText, rate, voice }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob || blob.size < 256) return null;
    if (audioBlobCache.size >= 96) {
      const oldestKey = audioBlobCache.keys().next().value;
      if (oldestKey) audioBlobCache.delete(oldestKey);
    }
    audioBlobCache.set(cacheKey, blob);
    return blob;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function playSingleAudioBlob(
  blob: Blob,
  currentId: number,
  onFirstPlay: () => void
): Promise<'ended' | 'aborted' | 'error'> {
  return new Promise((resolve) => {
    if (currentId !== activeUtteranceId) {
      resolve('aborted');
      return;
    }

    if (activeObjectUrl) {
      try {
        URL.revokeObjectURL(activeObjectUrl);
      } catch {
        // Ignore
      }
      activeObjectUrl = null;
    }

    const url = URL.createObjectURL(blob);
    activeObjectUrl = url;
    const audio = new window.Audio(url);
    activeAudio = audio;

    let settled = false;
    const settle = (outcome: 'ended' | 'aborted' | 'error') => {
      if (settled) return;
      settled = true;
      audio.onplay = null;
      audio.onended = null;
      audio.onerror = null;
      if (activeObjectUrl === url) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore
        }
        activeObjectUrl = null;
      }
      if (activeAudio === audio) {
        activeAudio = null;
      }
      resolve(outcome);
    };

    audio.onplay = () => {
      if (currentId !== activeUtteranceId) {
        settle('aborted');
        return;
      }
      onFirstPlay();
    };
    audio.onended = () => settle('ended');
    audio.onerror = () => settle('error');

    audio.play().catch(() => {
      settle('error');
    });
  });
}

export function speakTurkish(text: string, opts?: SpeakOptions): void {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    opts?.onEnd?.();
    return;
  }

  // Stop any current playback cleanly
  activeUtteranceId += 1;
  const currentId = activeUtteranceId;
  cleanupAudio();
  if (isBrowserSpeechSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }

  const rate = opts?.rate ?? 1.0;
  const voice: TtsVoiceId = opts?.voice ?? defaultTtsVoice;
  const chunks = splitIntoSpeechChunks(cleaned);

  notifyPhase('loading');

  // Launch parallel fetch promises for all chunks so chunk 2+ is ready while chunk 1 plays!
  const controllers = chunks.map(() => new AbortController());
  activeFetchControllers = controllers;
  const blobPromises = chunks.map((chunk, idx) =>
    fetchNeuralTtsBlob(chunk, rate, voice, controllers[idx])
  );

  void (async () => {
    const canPlayHtmlAudio = typeof window !== 'undefined' && typeof window.Audio !== 'undefined';
    if (!canPlayHtmlAudio) {
      if (currentId !== activeUtteranceId) return;
      speakWithBrowserFallback(cleaned, currentId, opts);
      return;
    }

    let started = false;

    for (let i = 0; i < blobPromises.length; i += 1) {
      const blob = await blobPromises[i];
      if (currentId !== activeUtteranceId) return;

      if (!blob) {
        // If chunk 0 failed (e.g., offline / GitHub Pages), gracefully fall back to browser voice
        if (i === 0) {
          cleanupAudio();
          speakWithBrowserFallback(cleaned, currentId, opts);
          return;
        }
        // If a later chunk failed mid-story, finish remaining chunks with browser fallback
        const remainingText = chunks.slice(i).join(' ');
        cleanupAudio();
        speakWithBrowserFallback(remainingText, currentId, opts);
        return;
      }

      lastUsedEngine = 'neural';
      const outcome = await playSingleAudioBlob(blob, currentId, () => {
        if (!started) {
          started = true;
          notifyPhase('speaking');
          opts?.onStart?.();
        }
      });

      if (currentId !== activeUtteranceId || outcome === 'aborted') {
        return;
      }

      if (outcome === 'error') {
        const remainingText = chunks.slice(i).join(' ');
        cleanupAudio();
        speakWithBrowserFallback(remainingText, currentId, opts);
        return;
      }
    }

    if (currentId === activeUtteranceId) {
      cleanupAudio();
      notifyPhase('idle');
      opts?.onEnd?.();
    }
  })();
}
