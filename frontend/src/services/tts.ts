// Dual-engine Turkish TTS service for KaşifHarita AI:
// 1) Primary: Live FastAPI Neural Turkish Voice (tr-TR-EmelNeural MP3 via HTML5 Audio)
//    — works reliably across every browser, OS, and embedded WebView!
// 2) Fallback: Fixed Chromium-safe Web Speech API (window.speechSynthesis) for offline / GitHub Pages.

export interface SpeakOptions {
  rate?: number;
  pitch?: number;
  onStart?: () => void;
  onEnd?: () => void;
}

export type TtsEngineKind = 'neural' | 'browser';
type TtsListener = (speaking: boolean) => void;

const API_BASE_URL: string =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
  'http://localhost:8000/api/v1';

let activeSpeaking = false;
let activeUtteranceId = 0;
let activeAudio: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;
let activeFetchAbort: AbortController | null = null;
let activeFallbackTimer: number | null = null;
let cachedTurkishVoice: SpeechSynthesisVoice | null = null;
let lastUsedEngine: TtsEngineKind = 'neural';

const audioBlobCache = new Map<string, Blob>();
const listeners = new Set<TtsListener>();

function notifyListeners(speaking: boolean): void {
  activeSpeaking = speaking;
  listeners.forEach((cb) => {
    try {
      cb(speaking);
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

export function isCurrentlySpeaking(): boolean {
  if (activeAudio && !activeAudio.paused && !activeAudio.ended) {
    return true;
  }
  if (isBrowserSpeechSupported()) {
    try {
      return activeSpeaking || Boolean(window.speechSynthesis.speaking);
    } catch {
      return activeSpeaking;
    }
  }
  return activeSpeaking;
}

function cleanupAudio(): void {
  if (activeFetchAbort) {
    try {
      activeFetchAbort.abort();
    } catch {
      // Ignore abort errors
    }
    activeFetchAbort = null;
  }
  if (activeFallbackTimer !== null) {
    window.clearTimeout(activeFallbackTimer);
    activeFallbackTimer = null;
  }
  if (activeAudio) {
    try {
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
  if (activeSpeaking) {
    notifyListeners(false);
  }
}

function speakWithBrowserFallback(
  cleaned: string,
  currentId: number,
  opts?: SpeakOptions
): void {
  lastUsedEngine = 'browser';
  if (!isBrowserSpeechSupported()) {
    if (currentId === activeUtteranceId) {
      notifyListeners(false);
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
          notifyListeners(false);
        }
        opts?.onEnd?.();
      };

      utterance.onstart = () => {
        if (currentId !== activeUtteranceId) return;
        notifyListeners(true);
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
      notifyListeners(false);
    }
    opts?.onEnd?.();
  }
}

async function fetchNeuralTtsBlob(
  cleaned: string,
  rate: number,
  signal: AbortSignal
): Promise<Blob | null> {
  const cacheKey = `${rate.toFixed(2)}|${cleaned}`;
  const cached = audioBlobCache.get(cacheKey);
  if (cached) return cached;

  const timeoutId = window.setTimeout(() => {
    if (!signal.aborted && activeFetchAbort) {
      activeFetchAbort.abort();
    }
  }, 6000);

  try {
    const res = await fetch(`${API_BASE_URL}/ai/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: cleaned, rate }),
      signal,
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob || blob.size < 256) return null;
    if (audioBlobCache.size >= 40) {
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
  notifyListeners(true);

  const controller = new AbortController();
  activeFetchAbort = controller;

  void (async () => {
    const blob = await fetchNeuralTtsBlob(cleaned, rate, controller.signal);
    if (currentId !== activeUtteranceId) return;

    if (blob && typeof window !== 'undefined' && typeof window.Audio !== 'undefined') {
      lastUsedEngine = 'neural';
      const url = URL.createObjectURL(blob);
      activeObjectUrl = url;
      const audio = new window.Audio(url);
      activeAudio = audio;

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (currentId === activeUtteranceId) {
          cleanupAudio();
          notifyListeners(false);
        }
        opts?.onEnd?.();
      };

      audio.onplay = () => {
        if (currentId !== activeUtteranceId) return;
        notifyListeners(true);
        opts?.onStart?.();
      };
      audio.onended = finish;
      audio.onerror = () => {
        if (currentId !== activeUtteranceId) return;
        cleanupAudio();
        speakWithBrowserFallback(cleaned, currentId, opts);
      };

      try {
        await audio.play();
        return;
      } catch {
        if (currentId !== activeUtteranceId) return;
        cleanupAudio();
        speakWithBrowserFallback(cleaned, currentId, opts);
        return;
      }
    }

    // Offline / GitHub Pages fallback -> fixed browser Web Speech API
    speakWithBrowserFallback(cleaned, currentId, opts);
  })();
}
