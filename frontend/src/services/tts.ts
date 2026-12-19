// Web Speech API (TTS) wrapper tailored for Turkish (tr-TR) primary-school learners.
// Gracefully degrades in environments without window.speechSynthesis (e.g., headless tests).

export interface SpeakOptions {
  rate?: number;
  pitch?: number;
  onStart?: () => void;
  onEnd?: () => void;
}

type TtsListener = (speaking: boolean) => void;

let activeSpeaking = false;
let activeUtteranceId = 0;
let cachedTurkishVoice: SpeechSynthesisVoice | null = null;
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

export function isTtsSupported(): boolean {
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

function pickBestTurkishVoice(): SpeechSynthesisVoice | null {
  if (!isTtsSupported()) return null;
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
    // Safe fallback to lang='tr-TR'
  }
  return null;
}

if (isTtsSupported()) {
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
  if (!isTtsSupported()) return false;
  try {
    return activeSpeaking || Boolean(window.speechSynthesis.speaking);
  } catch {
    return activeSpeaking;
  }
}

export function stopSpeaking(): void {
  activeUtteranceId += 1;
  if (isTtsSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore cancellation errors in headless environments
    }
  }
  if (activeSpeaking) {
    notifyListeners(false);
  }
}

export function speakTurkish(text: string, opts?: SpeakOptions): void {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    opts?.onEnd?.();
    return;
  }

  if (!isTtsSupported()) {
    opts?.onEnd?.();
    return;
  }

  try {
    // Cancel any previous speech cleanly before starting the new utterance
    window.speechSynthesis.cancel();
    const currentId = ++activeUtteranceId;

    const utterance = new window.SpeechSynthesisUtterance(cleaned);
    utterance.lang = 'tr-TR';
    utterance.rate = opts?.rate ?? 1.0;
    utterance.pitch = opts?.pitch ?? 1.02;

    const voice = pickBestTurkishVoice();
    if (voice) {
      utterance.voice = voice;
    }

    let ended = false;
    const finish = () => {
      if (ended) return;
      ended = true;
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

    notifyListeners(true);
    window.speechSynthesis.speak(utterance);
  } catch {
    notifyListeners(false);
    opts?.onEnd?.();
  }
}
