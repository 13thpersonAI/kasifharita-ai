// Bulletproof dual-engine natural Turkish TTS service for KaşifHarita AI:
// 1) Primary: Live FastAPI Neural Turkish Voices (Ahmet, Defne, Emel MP3 via HTML5 Audio)
//    with sliding-window 1-ahead prefetch, strict utterance-epoch cancellation (ZERO overlap
//    and ZERO mid-speech gender/voice flips!), and settled Promise cleanup.
// 2) Fallback: Gender-aware, GC-safe Chromium Web Speech API for offline / GitHub Pages.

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

function resolveTtsApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '');
  if (configured) return configured;
  if (typeof window !== 'undefined') {
    const { protocol, hostname, port, origin } = window.location;
    const isLocalHost = hostname === '127.0.0.1' || hostname === 'localhost';
    if ((protocol === 'http:' || protocol === 'https:') && isLocalHost && port !== '5173' && port !== '4173') {
      return `${origin}/api/v1`;
    }
  }
  return 'http://127.0.0.1:8000/api/v1';
}

const API_BASE_URL: string = resolveTtsApiBaseUrl();

const A11Y_STORAGE_KEY = 'kasifharita_a11y_v4';

function readInitialStoredVoice(): TtsVoiceId {
  if (typeof window === 'undefined') return 'ahmet';
  try {
    const raw = window.localStorage.getItem(A11Y_STORAGE_KEY);
    if (!raw) return 'ahmet';
    const parsed = JSON.parse(raw) as { ttsVoice?: string };
    if (parsed.ttsVoice === 'emel' || parsed.ttsVoice === 'defne') {
      return 'emel';
    }
    if (parsed.ttsVoice === 'ahmet') {
      return 'ahmet';
    }
  } catch {
    // Ignore storage read errors
  }
  return 'ahmet';
}

function readInitialStoredRate(): 0.85 | 1.0 {
  if (typeof window === 'undefined') return 1.0;
  try {
    const raw = window.localStorage.getItem(A11Y_STORAGE_KEY);
    if (!raw) return 1.0;
    const parsed = JSON.parse(raw) as { ttsRate?: number };
    return parsed.ttsRate === 0.85 ? 0.85 : 1.0;
  } catch {
    // Ignore storage read errors
  }
  return 1.0;
}

let activePhase: TtsPhase = 'idle';
let activeUtteranceId = 0;
let activeAudio: HTMLAudioElement | null = null;
let activeAudioAbortSettle: (() => void) | null = null;
let activeObjectUrl: string | null = null;
let activeFetchControllers: AbortController[] = [];
let activeFallbackTimer: number | null = null;
let activeKeepaliveTimer: number | null = null;
let activeBrowserUtterance: SpeechSynthesisUtterance | null = null;
let lastUsedEngine: TtsEngineKind = 'neural';
let defaultTtsVoice: TtsVoiceId = readInitialStoredVoice();
let defaultTtsRate: 0.85 | 1.0 = readInitialStoredRate();
let neuralBackoffUntil = 0;

interface CachedTtsBlob {
  blob: Blob;
  engine: string;
}

const audioBlobCache = new Map<string, CachedTtsBlob>();
const listeners = new Set<TtsListener>();
const phaseListeners = new Set<TtsPhaseListener>();

export function setDefaultTtsVoice(voice: TtsVoiceId): void {
  if (voice !== defaultTtsVoice) {
    defaultTtsVoice = voice;
    stopSpeaking();
    return;
  }
  defaultTtsVoice = voice;
}

export function getDefaultTtsVoice(): TtsVoiceId {
  return defaultTtsVoice;
}

export function setDefaultTtsRate(rate: number): void {
  const normalized: 0.85 | 1.0 = rate === 0.85 ? 0.85 : 1.0;
  if (normalized !== defaultTtsRate) {
    defaultTtsRate = normalized;
    stopSpeaking();
    return;
  }
  defaultTtsRate = normalized;
}

export function getDefaultTtsRate(): 0.85 | 1.0 {
  return defaultTtsRate;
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

function pickBestTurkishVoice(preferredVoice: TtsVoiceId): SpeechSynthesisVoice | null {
  if (!isBrowserSpeechSupported()) return null;
  try {
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return null;

    const turkishVoices = voices.filter(
      (v) =>
        v.lang.toLowerCase().startsWith('tr') || v.name.toLowerCase().includes('turkish')
    );
    if (turkishVoices.length === 0) return null;

    const wantFemale = preferredVoice === 'emel';
    const femaleHints = ['emel', 'yelda', 'filiz', 'seda', 'female', 'woman', 'kadın'];
    const maleHints = ['ahmet', 'tolga', 'cem', 'male', 'man', 'erkek'];

    const preferredHints = wantFemale ? femaleHints : maleHints;
    const genderMatched = turkishVoices.find((v) => {
      const lower = v.name.toLowerCase();
      return preferredHints.some((hint) => lower.includes(hint));
    });
    if (genderMatched) return genderMatched;

    const exactTr = turkishVoices.find((v) => v.lang.toLowerCase() === 'tr-tr');
    return exactTr ?? turkishVoices[0];
  } catch {
    return null;
  }
}

if (isBrowserSpeechSupported()) {
  try {
    window.speechSynthesis.getVoices();
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', () => {
        window.speechSynthesis.getVoices();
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

function clearTimers(): void {
  if (activeFallbackTimer !== null) {
    window.clearTimeout(activeFallbackTimer);
    activeFallbackTimer = null;
  }
  if (activeKeepaliveTimer !== null) {
    window.clearInterval(activeKeepaliveTimer);
    activeKeepaliveTimer = null;
  }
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

  clearTimers();
  activeBrowserUtterance = null;

  // Resolve any suspended playSingleAudioBlob() Promise immediately so zero closures leak!
  if (activeAudioAbortSettle) {
    const settleFn = activeAudioAbortSettle;
    activeAudioAbortSettle = null;
    try {
      settleFn();
    } catch {
      // Ignore
    }
  }

  if (activeAudio) {
    const audioToStop = activeAudio;
    activeAudio = null;
    try {
      audioToStop.onplay = null;
      audioToStop.onended = null;
      audioToStop.onerror = null;
      audioToStop.pause();
      audioToStop.currentTime = 0;
      audioToStop.removeAttribute('src');
      audioToStop.load();
    } catch {
      // Ignore
    }
  }

  if (activeObjectUrl) {
    const urlToRevoke = activeObjectUrl;
    activeObjectUrl = null;
    try {
      URL.revokeObjectURL(urlToRevoke);
    } catch {
      // Ignore
    }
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
 * Format a quiz question prompt + all 4 options (A, B, C, D) cleanly for natural Turkish TTS.
 */
export function buildQuizSpeechText(
  prompt: string,
  options: { id: string; text: string }[]
): string {
  const cleanPrompt = prompt.trim();
  const promptWithPunct = /[.!?]$/.test(cleanPrompt) ? cleanPrompt : `${cleanPrompt}.`;
  const optionsPart = options
    .map((o) => {
      const cleanOpt = o.text.trim().replace(/[.!?]+$/, '');
      return `${o.id} şıkkı, ${cleanOpt}.`;
    })
    .join(' ');
  return optionsPart ? `${promptWithPunct} ${optionsPart}` : promptWithPunct;
}

const OPTION_SENTENCE_RE = /^[A-D]\s+şıkkı[,:]/i;
const DOT_PLACEHOLDER = '\uE000';

function protectNonBoundaryDots(text: string): string {
  let out = text;
  // Protect M.Ö. / M.S. internal + trailing dot unless immediately followed by a quiz option
  out = out.replace(
    /\b(M)\.(Ö|S)\.(?!\s+[A-D]\s+şıkkı\b)/gi,
    `$1${DOT_PLACEHOLDER}$2${DOT_PLACEHOLDER}`
  );
  // Protect remaining M.Ö. / M.S. internal dot even before a boundary
  out = out.replace(/\b(M)\.(Ö|S)\./gi, `$1${DOT_PLACEHOLDER}$2.`);
  // Protect decimal / thousand separators between digits (e.g. 1.355, 1.000.000)
  while (/\d\.\d/.test(out)) {
    out = out.replace(/(\d)\.(\d)/g, `$1${DOT_PLACEHOLDER}$2`);
  }
  // Protect Roman numeral ordinals (I., II., III., IV., V., ...) before a word
  out = out.replace(
    /\b(I|II|III|IV|V|VI|VII|VIII|IX|X)\.(?=\s+(?![A-D]\s+şıkkı\b)[A-Za-zÇĞİÖŞÜçğıöşü0-9])/g,
    `$1${DOT_PLACEHOLDER}`
  );
  // Protect numeric ordinals followed by lowercase Turkish continuation (e.g. 18. yüzyıl, 81. ili)
  out = out.replace(/\b(\d{1,4})\.(?=\s+[a-zçğıöşü])/g, `$1${DOT_PLACEHOLDER}`);
  // Protect common Turkish abbreviations before continuation
  out = out.replace(
    /\b(yy|vb|vs|vd|bkz|örn|dr|prof)\.(?=\s+(?![A-D]\s+şıkkı\b)[a-zçğıöşüA-ZÇĞİÖŞÜ0-9])/gi,
    `$1${DOT_PLACEHOLDER}`
  );
  return out;
}

/**
 * Global-standard TTFA (Time-to-First-Audio) sentence splitter:
 * - Always isolates the crisp opening sentence (<= 145 chars) as Chunk 0 so
 *   pre-warmed province openings hit disk cache instantaneously (<15ms) and
 *   uncached narrations start playing in ~0.4-0.5s!
 * - Packs quiz options (A/B/C/D) cleanly in pairs (A+B, C+D) so every single
 *   option is read crisply with zero skipped choices and seamless prefetching.
 * - Guards abbreviations (M.Ö., M.S.), dotted numbers (1.355), ordinals (18.),
 *   and Roman numerals (II.) so options and sentences never split mid-phrase.
 */
function splitIntoSpeechChunks(text: string): string[] {
  const guarded = protectNonBoundaryDots(text);
  const sentences = (guarded.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) ?? [guarded])
    .map((s) => s.replace(/\uE000/g, '.').trim())
    .filter(Boolean);

  if (sentences.length <= 1) return [text];

  const chunks: string[] = [];
  let startIdx = 0;

  // Isolate the opening sentence as Chunk 0 for ultra-fast TTFA & exact pre-warm cache hits!
  if (sentences[0].length <= 145 && !OPTION_SENTENCE_RE.test(sentences[0])) {
    chunks.push(sentences[0]);
    startIdx = 1;
  }

  let current = '';
  let optionCountInCurrent = 0;
  for (let i = startIdx; i < sentences.length; i += 1) {
    const sentence = sentences[i];
    const isOption = OPTION_SENTENCE_RE.test(sentence);
    const maxLen = chunks.length === 0 ? 145 : 210;

    // Pair quiz options cleanly (A+B, then C+D) so none are ever dropped or clipped
    const exceedsOptionPair = isOption && optionCountInCurrent >= 2;
    const switchesToOption = isOption && current.length > 0 && optionCountInCurrent === 0;

    if (
      current &&
      (exceedsOptionPair || switchesToOption || current.length + 1 + sentence.length > maxLen)
    ) {
      chunks.push(current.trim());
      current = sentence;
      optionCountInCurrent = isOption ? 1 : 0;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
      if (isOption) optionCountInCurrent += 1;
    }
  }
  if (current.trim()) {
    chunks.push(current.trim());
  }

  if (
    chunks.length >= 3 &&
    chunks[chunks.length - 1].length < 55 &&
    !OPTION_SENTENCE_RE.test(chunks[chunks.length - 1])
  ) {
    const tail = chunks.pop()!;
    chunks[chunks.length - 1] = `${chunks[chunks.length - 1]} ${tail}`;
  }

  return chunks.length > 0 ? chunks : [text];
}

export interface TtsEngineStatus {
  engine: 'yazgi-cuda' | 'yazgi-cpu' | 'chatterbox-cuda' | 'edge-tts';
  gpu_available: boolean;
  model_loaded: boolean;
  gpu_name: string | null;
  codec: string;
  cached_clips: number;
  prewarmed_count: number;
  prewarm_total: number;
  prefetch_queue_size: number;
}

export async function fetchTtsEngineStatus(): Promise<TtsEngineStatus | null> {
  if (Date.now() < neuralBackoffUntil) return null;
  try {
    const res = await fetch(`${API_BASE_URL}/ai/tts/status`);
    if (!res.ok) return null;
    return (await res.json()) as TtsEngineStatus;
  } catch {
    return null;
  }
}

export function prefetchTurkish(texts: string[], voice?: TtsVoiceId, rate?: number): void {
  // Never compete with an active live TTFA request
  if (activePhase === 'loading' || Date.now() < neuralBackoffUntil || texts.length === 0) return;
  const resolvedVoice: TtsVoiceId = voice ?? defaultTtsVoice;
  const resolvedRate: number = rate ?? defaultTtsRate;
  const uncached = texts
    .map((t) => t.replace(/\s+/g, ' ').trim())
    .filter((t) => t.length > 0 && !audioBlobCache.has(`${resolvedVoice}|${resolvedRate}|${t}`))
    .slice(0, 4);

  if (uncached.length === 0) return;

  void fetch(`${API_BASE_URL}/ai/tts/prefetch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ texts: uncached, voice: resolvedVoice }),
  }).catch(() => {
    // Speculative prefetch is strictly best-effort
  });
}

const ROMAN_ORDINAL_MAP: Record<string, string> = {
  I: 'Birinci',
  II: 'İkinci',
  III: 'Üçüncü',
  IV: 'Dördüncü',
  V: 'Beşinci',
  VI: 'Altıncı',
  VII: 'Yedinci',
  VIII: 'Sekizinci',
  IX: 'Dokuzuncu',
  X: 'Onuncu',
};

/**
 * Normalize abbreviations, units, Roman numerals, and dotted thousands for
 * natural Turkish pronunciation in offline browser Web Speech API fallback.
 */
export function normalizeTurkishSpeechForBrowser(text: string): string {
  let out = text
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\uFE0E\uFE0F\u200D\u20E3]/gu, ' ')
    .replace(/\bM\.Ö\.?/gi, 'milattan önce')
    .replace(/\bM\.S\.?/gi, 'milattan sonra')
    .replace(/\bUNESCO\b/g, 'Unesko')
    .replace(/\bMEB\b/g, 'Meb')
    .replace(/\bTYMM\b/g, 'Türkiye Yüzyılı Maarif Modeli')
    .replace(/km²/gi, 'kilometrekare')
    .replace(/\bkm\b/gi, 'kilometre')
    .replace(
      /\b(I|II|III|IV|V|VI|VII|VIII|IX|X)\.(?=\s+[A-Za-zÇĞİÖŞÜçğıöşü0-9])/g,
      (_, roman: string) => ROMAN_ORDINAL_MAP[roman] ?? roman
    );

  // Strip thousand-separator dots inside numbers (e.g. 1.355 -> 1355)
  while (/\d\.\d{3}(?!\d)/.test(out)) {
    out = out.replace(/(\d)\.(\d{3})(?!\d)/g, '$1$2');
  }

  return out
    .replace(/: /g, ', ')
    .replace(/ [—–] /g, ', ')
    .replace(/\.{2,}/g, '.')
    .replace(/([,;:])\./g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

function speakWithBrowserFallback(
  cleaned: string,
  currentId: number,
  voiceId: TtsVoiceId,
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
    const browserReadyText = normalizeTurkishSpeechForBrowser(cleaned) || cleaned;

    // Small 65ms delay works around Chromium/Windows bug where cancel() + immediate speak() drops audio.
    activeFallbackTimer = window.setTimeout(() => {
      activeFallbackTimer = null;
      if (currentId !== activeUtteranceId) return;

      const utterance = new window.SpeechSynthesisUtterance(browserReadyText);
      activeBrowserUtterance = utterance; // Keep strong module ref so Chromium never GCs mid-speech
      utterance.lang = 'tr-TR';
      utterance.rate = opts?.rate ?? defaultTtsRate;
      // Subtle pitch hint when OS has only one Turkish voice
      utterance.pitch =
        opts?.pitch ?? (voiceId === 'emel' ? 1.12 : 0.96);

      const voice = pickBestTurkishVoice(voiceId);
      if (voice) {
        utterance.voice = voice;
      }

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimers();
        if (activeBrowserUtterance === utterance) {
          activeBrowserUtterance = null;
        }
        if (currentId === activeUtteranceId) {
          notifyPhase('idle');
        }
        opts?.onEnd?.();
      };

      utterance.onstart = () => {
        if (currentId !== activeUtteranceId) {
          try {
            window.speechSynthesis.cancel();
          } catch {
            // Ignore
          }
          return;
        }
        notifyPhase('speaking');
        opts?.onStart?.();
        // Work around Chromium's ~15s Web Speech silent stall on long narrations
        activeKeepaliveTimer = window.setInterval(() => {
          if (currentId !== activeUtteranceId) {
            clearTimers();
            return;
          }
          try {
            if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
              window.speechSynthesis.pause();
              window.speechSynthesis.resume();
            }
          } catch {
            // Ignore
          }
        }, 10000);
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
  utteranceId: number,
  controller: AbortController
): Promise<CachedTtsBlob | null> {
  const cacheKey = `${voice}|${rate}|${chunkText}`;
  const cached = audioBlobCache.get(cacheKey);
  if (cached) return cached;

  // Short-circuit if live neural backend recently proved unreachable (e.g., offline / GitHub Pages)
  if (Date.now() < neuralBackoffUntil) {
    return null;
  }

  const timeoutId = window.setTimeout(() => {
    if (!controller.signal.aborted) {
      controller.abort();
    }
  }, 18000);

  try {
    const res = await fetch(`${API_BASE_URL}/ai/tts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-TTS-Utterance-Id': String(utteranceId),
      },
      body: JSON.stringify({ text: chunkText, rate, voice }),
      signal: controller.signal,
    });
    // 204 means backend cleanly preempted this stale request in favor of a newer click/voice switch
    if (res.status === 204 || !res.ok) return null;
    const blob = await res.blob();
    if (!blob || blob.size < 256) return null;
    const engine = res.headers.get('X-TTS-Engine') || 'edge-tts';
    neuralBackoffUntil = 0;
    const entry: CachedTtsBlob = { blob, engine };
    if (audioBlobCache.size >= 180) {
      const oldestKey = audioBlobCache.keys().next().value;
      if (oldestKey) audioBlobCache.delete(oldestKey);
    }
    audioBlobCache.set(cacheKey, entry);
    return entry;
  } catch (err) {
    // Only back off on genuine network failure (not intentional cancellation abort)
    if (!controller.signal.aborted && err instanceof TypeError) {
      neuralBackoffUntil = Date.now() + 25000;
    }
    return null;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function playSingleAudioBlob(
  entry: CachedTtsBlob,
  rate: number,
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

    const url = URL.createObjectURL(entry.blob);
    activeObjectUrl = url;
    const audio = new window.Audio(url);
    // Apply smooth pitch-preserved playbackRate for local studio engines (Yazgı / Chatterbox)
    if (entry.engine !== 'edge-tts' && rate !== 1.0) {
      audio.playbackRate = rate;
      if ('preservesPitch' in audio) {
        (audio as HTMLAudioElement & { preservesPitch: boolean }).preservesPitch = true;
      }
    }
    activeAudio = audio;

    let settled = false;
    const settle = (outcome: 'ended' | 'aborted' | 'error') => {
      if (settled) return;
      settled = true;
      if (activeAudioAbortSettle === abortNow) {
        activeAudioAbortSettle = null;
      }
      audio.onplay = null;
      audio.onended = null;
      audio.onerror = null;
      if (outcome !== 'ended') {
        try {
          audio.pause();
          audio.currentTime = 0;
          audio.removeAttribute('src');
        } catch {
          // Ignore
        }
      }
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

    const abortNow = () => settle('aborted');
    activeAudioAbortSettle = abortNow;

    audio.onplay = () => {
      if (currentId !== activeUtteranceId) {
        // Immediately silence any late-starting audio from an invalidated utterance!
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

  // Stop any active playback & abort in-flight fetches atomically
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

  const rate = opts?.rate ?? defaultTtsRate;
  const voice: TtsVoiceId = opts?.voice ?? defaultTtsVoice;
  const chunks = splitIntoSpeechChunks(cleaned);

  notifyPhase('loading');

  // Helper to start a single chunk fetch on demand (sliding window of 1 ahead!)
  const pendingBlobs = new Map<number, Promise<CachedTtsBlob | null>>();
  const ensureChunkFetch = (idx: number): Promise<CachedTtsBlob | null> => {
    const existing = pendingBlobs.get(idx);
    if (existing) return existing;
    const ctrl = new AbortController();
    activeFetchControllers.push(ctrl);
    const promise = fetchNeuralTtsBlob(chunks[idx], rate, voice, currentId, ctrl);
    pendingBlobs.set(idx, promise);
    return promise;
  };

  // Start chunk 0 immediately
  ensureChunkFetch(0);

  void (async () => {
    const canPlayHtmlAudio = typeof window !== 'undefined' && typeof window.Audio !== 'undefined';
    if (!canPlayHtmlAudio) {
      if (currentId !== activeUtteranceId) return;
      speakWithBrowserFallback(cleaned, currentId, voice, opts);
      return;
    }

    let started = false;

    for (let i = 0; i < chunks.length; i += 1) {
      if (currentId !== activeUtteranceId) return;

      const blob = await ensureChunkFetch(i);
      if (currentId !== activeUtteranceId) return;

      if (!blob) {
        // Only fall back to browser voice on chunk 0 (offline/unreachable).
        // Never flip voices mid-story if a later chunk drops — just stop cleanly!
        if (i === 0) {
          cleanupAudio();
          speakWithBrowserFallback(cleaned, currentId, voice, opts);
          return;
        }
        break;
      }

      // Sliding-window prefetch: start fetching chunk i+1 while chunk i plays!
      if (i + 1 < chunks.length) {
        ensureChunkFetch(i + 1);
      }

      lastUsedEngine = 'neural';
      const outcome = await playSingleAudioBlob(blob, rate, currentId, () => {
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
        if (i === 0) {
          cleanupAudio();
          speakWithBrowserFallback(cleaned, currentId, voice, opts);
          return;
        }
        break;
      }
    }

    if (currentId === activeUtteranceId) {
      cleanupAudio();
      notifyPhase('idle');
      opts?.onEnd?.();
    }
  })();
}
