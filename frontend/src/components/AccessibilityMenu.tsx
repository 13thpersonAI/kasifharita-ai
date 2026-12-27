import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Eye,
  Keyboard,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { UniversalAccessibilityIcon } from './UniversalAccessibilityIcon';
import { OKABE_ITO_REGION_PALETTE } from '../services/a11y';
import {
  fetchTtsEngineStatus,
  getTtsPhase,
  isTtsSupported,
  setDefaultTtsRate,
  setDefaultTtsVoice,
  speakTurkish,
  stopSpeaking,
  subscribeTtsPhase,
  type TtsEngineStatus,
  type TtsPhase,
} from '../services/tts';
import { type AccessibilitySettings, REGIONS, type TtsVoiceId } from '../types/game';

const VOICE_OPTIONS: {
  id: TtsVoiceId;
  emoji: string;
  label: string;
  desc: string;
}[] = [
  { id: 'ahmet', emoji: '🎙️', label: 'Ahmet', desc: 'Doğal Erkek • Belgesel' },
  { id: 'emel', emoji: '👩‍🏫', label: 'Emel', desc: 'Doğal Kadın • Öğretmen' },
];

interface AccessibilityMenuProps {
  open: boolean;
  onClose: () => void;
  settings: AccessibilitySettings;
  onChange: (next: AccessibilitySettings) => void;
}

export const AccessibilityMenu: React.FC<AccessibilityMenuProps> = ({
  open,
  onClose,
  settings,
  onChange,
}) => {
  const [ttsPhase, setTtsPhase] = useState<TtsPhase>(() => getTtsPhase());
  const [engineStatus, setEngineStatus] = useState<TtsEngineStatus | null>(null);
  const speaking = ttsPhase !== 'idle';
  const ttsAvailable = isTtsSupported();

  useEffect(() => {
    const unsub = subscribeTtsPhase(setTtsPhase);
    return unsub;
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetchTtsEngineStatus().then((st) => {
      if (active && st) setEngineStatus(st);
    });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const toggleSetting = (key: 'dyslexiaMode' | 'colorblindMode' | 'ttsAutoRead') => {
    onChange({
      ...settings,
      [key]: !settings[key],
    });
  };

  const handleSetRate = (rate: 0.85 | 1.0) => {
    const wasSpeaking = speaking;
    stopSpeaking();
    setDefaultTtsRate(rate);
    onChange({
      ...settings,
      ttsRate: rate,
    });
    if (wasSpeaking && ttsAvailable) {
      speakTurkish(
        'Burası Türkiye haritası! Merhaba minik kaşif, yeni konuşma hızımla anlatmaya hazırım.',
        { rate, voice: settings.ttsVoice }
      );
    }
  };

  const handleSetVoice = (voice: TtsVoiceId) => {
    stopSpeaking();
    setDefaultTtsVoice(voice);
    onChange({
      ...settings,
      ttsVoice: voice,
    });
    // Always play the pre-cached crisp greeting so voice switches feel instant & unmistakable!
    if (ttsAvailable) {
      const greeting =
        voice === 'emel'
          ? 'Merhaba minik kaşif, ben Emel!'
          : 'Merhaba minik kaşif, ben Ahmet!';
      speakTurkish(greeting, { rate: settings.ttsRate, voice });
    }
  };

  const handleTestVoice = () => {
    if (speaking) {
      stopSpeaking();
      return;
    }
    speakTurkish(
      'Burası Türkiye haritası! Merhaba minik kaşif, ben Kaşif Baykuş. İllerimizin doğal güzelliklerini, tarihî eserlerini ve yöresel lezzetlerini birlikte keşfetmeye hazır mısın?',
      { rate: settings.ttsRate, voice: settings.ttsVoice }
    );
  };

  const activeCount =
    Number(settings.dyslexiaMode) +
    Number(settings.colorblindMode) +
    Number(settings.ttsAutoRead);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-xs animate-pop-in print:hidden"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="a11y-menu-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto custom-scroll rounded-3xl bg-[#FFFDF7] border-2 border-sky-200 shadow-2xl p-5 sm:p-6 space-y-4"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-sky-100 border-2 border-sky-200 flex items-center justify-center text-sky-700 shrink-0">
              <UniversalAccessibilityIcon className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2
                  id="a11y-menu-title"
                  className="text-lg sm:text-xl font-black text-slate-800 leading-tight"
                >
                  Görünüm & Erişilebilirlik
                </h2>
                {activeCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-sky-600 text-white text-[11px] font-black">
                    {activeCount} aktif
                  </span>
                )}
              </div>
              <p className="text-xs font-bold text-slate-500 mt-0.5">
                Herkes için kolay okuma, net renkler ve sesli anlatım
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Erişilebilirlik menüsünü kapat"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl bg-white border-2 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 1. Dyslexia-Friendly Mode */}
        <div
          className={`rounded-2xl p-4 border-2 transition-colors ${
            settings.dyslexiaMode
              ? 'bg-[#FAF6EB] border-amber-400 shadow-xs'
              : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
                <BookOpen className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm sm:text-base font-black text-slate-800">
                  Disleksi Dostu Mod
                </div>
                <p className="text-xs font-bold text-slate-600 mt-0.5 leading-relaxed">
                  <strong>Lexend</strong> yazı tipi, geniş harf/satır aralığı ve göz yormayan sıcak
                  krem zemin ile okumayı kolaylaştırır.
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.dyslexiaMode}
              aria-label="Disleksi Dostu Mod"
              onClick={() => toggleSetting('dyslexiaMode')}
              className="inline-flex min-h-[44px] min-w-[52px] shrink-0 items-center justify-center rounded-full cursor-pointer"
            >
              <span
                className={`relative inline-flex h-7 w-12 items-center rounded-full border-2 transition-colors ${
                  settings.dyslexiaMode
                    ? 'bg-amber-500 border-amber-600'
                    : 'bg-slate-200 border-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    settings.dyslexiaMode ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
          </div>
        </div>

        {/* 2. Okabe-Ito Colorblind-Safe Palette */}
        <div
          className={`rounded-2xl p-4 border-2 transition-colors space-y-3 ${
            settings.colorblindMode
              ? 'bg-sky-50/70 border-sky-400 shadow-xs'
              : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-800 flex items-center justify-center shrink-0 mt-0.5">
                <Eye className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm sm:text-base font-black text-slate-800">
                  Renk Körlüğü Dostu Palet (Okabe-Ito)
                </div>
                <p className="text-xs font-bold text-slate-600 mt-0.5 leading-relaxed">
                  Harita, bölge rozetleri ve 7 Bölge Pasaportu yüksek kontrastlı bilimsel Okabe-Ito
                  renklerine geçer.
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.colorblindMode}
              aria-label="Renk Körlüğü Dostu Palet"
              onClick={() => toggleSetting('colorblindMode')}
              className="inline-flex min-h-[44px] min-w-[52px] shrink-0 items-center justify-center rounded-full cursor-pointer"
            >
              <span
                className={`relative inline-flex h-7 w-12 items-center rounded-full border-2 transition-colors ${
                  settings.colorblindMode
                    ? 'bg-sky-600 border-sky-700'
                    : 'bg-slate-200 border-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    settings.colorblindMode ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
          </div>

          {/* 7-Region Okabe-Ito Preview Strip */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {REGIONS.map((r) => {
              const p = OKABE_ITO_REGION_PALETTE[r.id];
              return (
                <span
                  key={r.id}
                  style={{ backgroundColor: p.color, color: p.contrastText }}
                  className="px-2 py-0.5 rounded-full text-[10px] font-black shadow-2xs"
                >
                  {r.shortName}
                </span>
              );
            })}
          </div>
        </div>

        {/* 3. Turkish Text-to-Speech (TTS) */}
        <div
          className={`rounded-2xl p-4 border-2 transition-colors space-y-3 ${
            settings.ttsAutoRead
              ? 'bg-emerald-50/70 border-emerald-400 shadow-xs'
              : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 mt-0.5">
              <Volume2 className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm sm:text-base font-black text-slate-800">
                Türkçe Sesli Anlatım (TTS)
              </div>
              <p className="text-xs font-bold text-slate-600 mt-0.5 leading-relaxed">
                İl bilgilerini, soruları, ipuçlarını ve hikâyeleri Türkçe sesli dinle.
              </p>
              {!ttsAvailable && (
                <p className="text-[11px] font-extrabold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1 mt-2">
                  Bu tarayıcıda sesli okuma (Web Speech API) desteklenmiyor.
                </p>
              )}
            </div>
          </div>

          {/* Voice Selector */}
          <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-200/80 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black text-slate-700">Anlatıcı Sesi</span>
              <span className="text-[11px] font-bold text-emerald-700">
                {engineStatus?.engine === 'yazgi-cuda'
                  ? `⚡ Yazgı-TTS RTX GPU • ${engineStatus.cached_clips} klip hazır`
                  : engineStatus?.engine === 'yazgi-cpu'
                    ? `⚡ Yazgı-TTS Stüdyo • ${engineStatus.cached_clips} klip hazır`
                    : engineStatus?.gpu_available
                      ? `⚡ RTX GPU Stüdyo • Opus • ${engineStatus.cached_clips} klip hazır`
                      : 'Doğal Türkçe Neural Ses'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {VOICE_OPTIONS.map((v) => {
                const active = settings.ttsVoice === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => handleSetVoice(v.id)}
                    className={`min-h-[48px] px-3 py-2 rounded-xl text-left border-2 transition-all cursor-pointer ${
                      active
                        ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300'
                    }`}
                  >
                    <div className="text-xs font-black flex items-center gap-1">
                      <span aria-hidden="true">{v.emoji}</span>
                      <span>{v.label}</span>
                    </div>
                    <div
                      className={`text-[10px] font-bold mt-0.5 ${
                        active ? 'text-emerald-100' : 'text-slate-500'
                      }`}
                    >
                      {v.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Speed Selector */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 rounded-xl p-2.5 border border-slate-200/80">
            <span className="text-xs font-black text-slate-700">Konuşma Hızı</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleSetRate(0.85)}
                className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-black border-2 transition-all cursor-pointer ${
                  settings.ttsRate === 0.85
                    ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300'
                }`}
              >
                🐢 Yavaş 0.85x
              </button>
              <button
                type="button"
                onClick={() => handleSetRate(1.0)}
                className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-black border-2 transition-all cursor-pointer ${
                  settings.ttsRate === 1.0
                    ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300'
                }`}
              >
                🦉 Normal 1.0x
              </button>
            </div>
          </div>

          {/* Auto-Read Toggle */}
          <div className="flex items-center justify-between gap-3 bg-slate-50 rounded-xl p-2.5 border border-slate-200/80">
            <div>
              <div className="text-xs sm:text-sm font-black text-slate-800">
                Otomatik Sesli Okuma
              </div>
              <div className="text-[11px] font-bold text-slate-500">
                Yeni açılan il kartlarını ve soruları kendiliğinden seslendirir.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.ttsAutoRead}
              aria-label="Otomatik Sesli Okuma"
              onClick={() => toggleSetting('ttsAutoRead')}
              className="inline-flex min-h-[44px] min-w-[52px] shrink-0 items-center justify-center rounded-full cursor-pointer"
            >
              <span
                className={`relative inline-flex h-7 w-12 items-center rounded-full border-2 transition-colors ${
                  settings.ttsAutoRead
                    ? 'bg-emerald-600 border-emerald-700'
                    : 'bg-slate-200 border-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    settings.ttsAutoRead ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
          </div>

          {/* Test / Stop Voice Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!ttsAvailable}
              onClick={handleTestVoice}
              className={`flex-1 min-h-[44px] py-2.5 px-4 rounded-xl font-black text-xs sm:text-sm border-2 transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed ${
                speaking
                  ? 'bg-rose-500 hover:bg-rose-600 text-white border-rose-600'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700'
              }`}
            >
              {speaking ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-white" />
                  <span>{ttsPhase === 'loading' ? 'Ses hazırlanıyor...' : 'Sustur (Konuşuyor...)'}</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-4 h-4" />
                  <span>Sesi Test Et</span>
                </>
              )}
            </button>

            {speaking && (
              <button
                type="button"
                onClick={stopSpeaking}
                className="min-h-[44px] py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 border-2 border-slate-300 text-slate-800 font-black text-xs sm:text-sm cursor-pointer"
              >
                Durdur
              </button>
            )}
          </div>
        </div>

        {/* 4. Keyboard Shortcuts Summary */}
        <div className="rounded-2xl bg-slate-50 border-2 border-slate-200 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-slate-800">
            <Keyboard className="w-4 h-4 text-indigo-600" />
            <span>Klavye Kısayolları Özeti</span>
          </div>
          <ul className="space-y-1.5 text-xs font-bold text-slate-600">
            <li className="flex items-center justify-between gap-2">
              <span>Haritada 81 ili sırayla gez ve seç</span>
              <span className="shrink-0 flex items-center gap-1">
                <kbd className="px-1.5 py-0.5 rounded-md bg-white border border-slate-300 text-[11px] font-black text-slate-800">
                  Tab
                </kbd>
                <span>+</span>
                <kbd className="px-1.5 py-0.5 rounded-md bg-white border border-slate-300 text-[11px] font-black text-slate-800">
                  Enter
                </kbd>
              </span>
            </li>
            <li className="flex items-center justify-between gap-2">
              <span>Hızlı il arama çubuğuna odaklan</span>
              <kbd className="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-[11px] font-black text-slate-800">
                /
              </kbd>
            </li>
            <li className="flex items-center justify-between gap-2">
              <span>Açık pencereyi kapat</span>
              <kbd className="px-1.5 py-0.5 rounded-md bg-white border border-slate-300 text-[11px] font-black text-slate-800">
                Esc
              </kbd>
            </li>
          </ul>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-900 text-white font-black text-sm cursor-pointer transition-colors"
          >
            Tamam, Haritaya Dön
          </button>
        </div>
      </div>
    </div>
  );
};
