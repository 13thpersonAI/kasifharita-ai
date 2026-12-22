import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Compass,
  Crosshair,
  Flame,
  Loader2,
  MapPin,
  RefreshCw,
  Snowflake,
  Sparkles,
  Square,
  Star,
  Sun,
  Target,
  Trophy,
  Volume2,
} from 'lucide-react';
import {
  getTtsPhase,
  isCurrentlySpeaking,
  isTtsSupported,
  speakTurkish,
  stopSpeaking,
  subscribeTtsPhase,
  type TtsPhase,
} from '../services/tts';
import {
  type AccessibilitySettings,
  type MapHuntState,
  type MapHuntWarmth,
  REGION_MAP,
} from '../types/game';
import { MascotOwl, type OwlMood } from './MascotOwl';
import { MissionProgressBar } from './MissionProgressBar';

interface MapHuntPanelProps {
  huntState: MapHuntState | null;
  loadingHunt: boolean;
  loadingGuess: boolean;
  missionStep: number;
  justCompletedTour: boolean;
  a11y: AccessibilitySettings;
  onStartNewHunt: () => void;
}

const WARMTH_UI: Record<
  MapHuntWarmth,
  {
    title: string;
    bg: string;
    border: string;
    badgeBg: string;
    text: string;
    emoji: string;
  }
> = {
  exact: {
    title: '🎯 TAM İSABET!',
    bg: 'bg-gradient-to-br from-emerald-50 via-teal-50 to-amber-50',
    border: 'border-emerald-400',
    badgeBg: 'bg-emerald-600 text-white',
    text: 'text-emerald-950',
    emoji: '🎯',
  },
  very_hot: {
    title: '🔥 ÇOK SICAK!',
    bg: 'bg-gradient-to-br from-orange-50 via-rose-50 to-amber-50',
    border: 'border-orange-400',
    badgeBg: 'bg-orange-500 text-white',
    text: 'text-orange-950',
    emoji: '🔥',
  },
  warm: {
    title: '🌤️ ILIK!',
    bg: 'bg-gradient-to-br from-amber-50 via-yellow-50 to-white',
    border: 'border-amber-400',
    badgeBg: 'bg-amber-500 text-white',
    text: 'text-amber-950',
    emoji: '🌤️',
  },
  cool: {
    title: '❄️ SOĞUK!',
    bg: 'bg-gradient-to-br from-sky-50 via-cyan-50 to-white',
    border: 'border-sky-400',
    badgeBg: 'bg-sky-600 text-white',
    text: 'text-sky-950',
    emoji: '❄️',
  },
};

export const MapHuntPanel: React.FC<MapHuntPanelProps> = ({
  huntState,
  loadingHunt,
  loadingGuess,
  missionStep,
  justCompletedTour,
  a11y,
  onStartNewHunt,
}) => {
  const [speaking, setSpeaking] = useState(false);
  const [ttsPhase, setTtsPhase] = useState<TtsPhase>(() => getTtsPhase());
  const ttsAvailable = isTtsSupported();

  useEffect(() => {
    const unsub = subscribeTtsPhase((phase) => {
      setTtsPhase(phase);
      if (phase === 'idle') setSpeaking(false);
    });
    return () => {
      unsub();
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    setSpeaking(false);
    stopSpeaking();
    if (huntState && huntState.guesses.length === 0 && a11y.ttsAutoRead && ttsAvailable) {
      setSpeaking(true);
      speakTurkish(
        `Haritada ${huntState.target_name} ilini bul ve tıkla! İpucu: ${huntState.clue}`,
        {
          rate: a11y.ttsRate,
          voice: a11y.ttsVoice,
          onEnd: () => setSpeaking(false),
        }
      );
    }
  }, [huntState?.hunt_id]);

  const handleToggleSpeak = () => {
    if (!huntState || !ttsAvailable) return;
    if (speaking && isCurrentlySpeaking()) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    const latest = huntState.guesses[huntState.guesses.length - 1];
    const parts = [
      `Haritada ${huntState.target_name} ilini bul ve tıkla!`,
      `İpucu: ${huntState.clue}`,
    ];
    if (latest) {
      parts.push(latest.feedback);
    }
    setSpeaking(true);
    speakTurkish(parts.join(' '), {
      rate: a11y.ttsRate,
      voice: a11y.ttsVoice,
      onEnd: () => setSpeaking(false),
    });
  };

  if (loadingHunt && !huntState) {
    return (
      <aside className="atlas-card rounded-3xl p-6 flex flex-col items-center justify-center text-center gap-4 min-h-[420px]">
        <MascotOwl mood="thinking" size={76} />
        <div className="flex items-center gap-2 text-slate-700 font-extrabold">
          <Loader2 className="w-5 h-5 animate-spin text-pink-500" />
          <span>Kaşif Baykuş yeni il avı hedefini seçiyor...</span>
        </div>
      </aside>
    );
  }

  if (!huntState) {
    return (
      <aside className="atlas-card rounded-3xl p-6 flex flex-col items-center justify-center text-center gap-4 min-h-[420px]">
        <MascotOwl mood="happy" size={82} />
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-pink-100 text-pink-800 text-xs font-black">
          <Target className="w-3.5 h-3.5" />
          Haritada Bul (İl Avı)
        </span>
        <h2 className="text-xl font-black text-slate-800">Haritada İl Avına Hazır mısın?</h2>
        <p className="text-sm font-bold text-slate-600 max-w-sm">
          Sana bir ilin adını söyleyeceğiz — haritada tıklayarak sıcak-soğuk radar ve pusula
          yardımıyla 4 hakta tam isabet bul!
        </p>
        <button
          type="button"
          onClick={onStartNewHunt}
          className="btn-3d py-3.5 px-6 rounded-2xl bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-600 hover:to-rose-600 border-pink-700 text-white font-black text-sm sm:text-base shadow-md cursor-pointer flex items-center gap-2"
        >
          <Crosshair className="w-5 h-5" />
          <span>İlk İl Avını Başlat!</span>
        </button>
      </aside>
    );
  }

  const latestGuess =
    huntState.guesses.length > 0 ? huntState.guesses[huntState.guesses.length - 1] : null;
  const remainingAttempts = Math.max(0, huntState.max_attempts - huntState.attempts_used);
  const regionMeta = REGION_MAP[huntState.region_id];

  const owlMood: OwlMood = huntState.found
    ? 'celebrating'
    : huntState.completed
      ? 'encouraging'
      : latestGuess
        ? latestGuess.warmth === 'very_hot'
          ? 'happy'
          : 'thinking'
        : 'happy';

  return (
    <aside
      key={huntState.hunt_id}
      className="atlas-card rounded-3xl p-4 sm:p-5 flex flex-col gap-3.5 h-full animate-pop-in"
    >
      {/* 5-Step Chunked Mission Progress Bar */}
      <MissionProgressBar step={missionStep} justCompletedTour={justCompletedTour} />

      {/* Top Meta Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-black bg-pink-100 text-pink-800 border border-pink-200">
          <Target className="w-3.5 h-3.5" />
          🎯 Haritada Bul (İl Avı)
        </span>

        <div className="flex items-center gap-1.5">
          {ttsAvailable && (
            <button
              type="button"
              onClick={handleToggleSpeak}
              className={`btn-3d-sm inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-black border cursor-pointer ${
                speaking
                  ? ttsPhase === 'loading'
                    ? 'bg-amber-100 border-amber-400 text-amber-950'
                    : 'bg-rose-500 border-rose-700 text-white'
                  : 'bg-sky-50 hover:bg-sky-100 border-sky-300 text-sky-900'
              }`}
            >
              {speaking ? (
                ttsPhase === 'loading' ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Hazırlanıyor...</span>
                  </>
                ) : (
                  <>
                    <Square className="w-2.5 h-2.5 fill-white" />
                    <span>⏹️ Durdur</span>
                  </>
                )
              ) : (
                <>
                  <Volume2 className="w-3.5 h-3.5 text-sky-600" />
                  <span>🔊 Görevi Dinle</span>
                </>
              )}
            </button>
          )}
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-extrabold text-slate-600">
            <BookOpen className="w-3 h-3 text-pink-500" />
            {huntState.meb_outcome.replace('MEB-2018-', '').replace('TYMM-2024-', 'TYMM ')}
          </span>
        </div>
      </div>

      {/* Target Province Mission Card */}
      <div className="rounded-2xl bg-gradient-to-br from-pink-50/90 via-rose-50/60 to-amber-50/70 border-2 border-pink-200/90 p-3.5 flex items-start gap-3">
        <div className="shrink-0">
          <MascotOwl mood={owlMood} size={52} />
        </div>
        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="text-[11px] font-black text-pink-700 uppercase tracking-wide flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5" />
              Seterra + Radar Görevi
            </span>
            {huntState.completed && (
              <span className="px-2 py-0.5 rounded-full bg-white/90 border border-pink-200 text-[11px] font-black text-slate-700">
                {regionMeta.emoji} {regionMeta.shortName}
              </span>
            )}
          </div>

          <h2 className="text-base sm:text-lg font-black text-slate-900 leading-snug">
            📍 Haritada <span className="text-pink-600 underline decoration-pink-300 decoration-2 underline-offset-2">{huntState.target_name}</span> ilini bul ve tıkla!
          </h2>

          <p className="text-xs sm:text-sm font-bold text-slate-700 leading-snug bg-white/80 rounded-xl px-2.5 py-2 border border-pink-200/60">
            💡 <span className="text-slate-600">{huntState.clue}</span>
          </p>
        </div>
      </div>

      {/* Attempts Meter (4 Hak) */}
      <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] px-3.5 py-2.5 flex items-center justify-between gap-2">
        <span className="text-xs font-black text-slate-700 flex items-center gap-1.5">
          <Crosshair className="w-4 h-4 text-pink-500" />
          Kalan Hak: <strong className="text-pink-600">{remainingAttempts} / {huntState.max_attempts}</strong>
        </span>
        <div className="flex items-center gap-1.5" aria-label={`Kalan hak ${remainingAttempts}`}>
          {Array.from({ length: huntState.max_attempts }).map((_, idx) => {
            const guess = huntState.guesses[idx];
            if (guess) {
              const color =
                guess.warmth === 'exact'
                  ? 'bg-emerald-500 border-emerald-600 text-white'
                  : guess.warmth === 'very_hot'
                    ? 'bg-orange-500 border-orange-600 text-white'
                    : guess.warmth === 'warm'
                      ? 'bg-amber-400 border-amber-500 text-slate-900'
                      : 'bg-sky-400 border-sky-500 text-white';
              return (
                <span
                  key={idx}
                  title={`${guess.province_name}: ${guess.direction}`}
                  className={`w-7 h-7 rounded-xl border-2 flex items-center justify-center text-xs font-black shadow-xs ${color}`}
                >
                  {WARMTH_UI[guess.warmth].emoji}
                </span>
              );
            }
            return (
              <span
                key={idx}
                className="w-7 h-7 rounded-xl border-2 border-dashed border-pink-300 bg-pink-50/70 flex items-center justify-center text-[11px] font-black text-pink-400"
              >
                {idx + 1}
              </span>
            );
          })}
        </div>
      </div>

      {/* Big Tactile Hot/Cold Radar Card */}
      {latestGuess ? (
        <div
          key={`${latestGuess.plate}-${huntState.guesses.length}`}
          className={`rounded-2xl p-3.5 border-2 animate-pop-in space-y-2.5 ${
            WARMTH_UI[latestGuess.warmth].bg
          } ${WARMTH_UI[latestGuess.warmth].border}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-black shadow-xs ${
                  WARMTH_UI[latestGuess.warmth].badgeBg
                }`}
              >
                {latestGuess.warmth === 'very_hot' ? (
                  <Flame className="w-3.5 h-3.5" />
                ) : latestGuess.warmth === 'warm' ? (
                  <Sun className="w-3.5 h-3.5" />
                ) : latestGuess.warmth === 'cool' ? (
                  <Snowflake className="w-3.5 h-3.5" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>
                  {latestGuess.warmth === 'exact'
                    ? `🎯 TAM İSABET! +${huntState.stars_earned} Yıldız`
                    : WARMTH_UI[latestGuess.warmth].title}
                </span>
              </span>
            </div>

            {/* Compass Direction Pill */}
            {latestGuess.warmth !== 'exact' ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-900 text-white text-xs font-black shadow-xs">
                <Compass className="w-3.5 h-3.5 text-amber-400" />
                <span>
                  🧭 {latestGuess.direction} {latestGuess.direction_emoji}
                </span>
              </span>
            ) : (
              huntState.stars_earned > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400 text-slate-950 text-xs font-black shadow-xs animate-celebrate-bounce">
                  <Star className="w-3.5 h-3.5 fill-white text-white" />
                  +{huntState.stars_earned} Yıldız
                </span>
              )
            )}
          </div>

          <p className={`text-xs sm:text-sm font-extrabold leading-snug ${WARMTH_UI[latestGuess.warmth].text}`}>
            {loadingGuess
              ? 'Radar ölçülüyor...'
              : huntState.completed
                ? huntState.feedback_message
                : latestGuess.feedback}
          </p>

          {huntState.completed && !huntState.found && (
            <div className="rounded-xl bg-white/90 border border-amber-300 px-3 py-2 text-xs font-black text-amber-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
              <span>
                {huntState.target_name} ({String(huntState.target_plate).padStart(2, '0')}) —{' '}
                {regionMeta.emoji} {huntState.region_name} bölgesinde parlıyor!
              </span>
            </div>
          )}

          {huntState.newly_unlocked_badges && huntState.newly_unlocked_badges.length > 0 && (
            <div className="rounded-xl bg-white/90 border border-amber-300 px-3 py-2 flex items-center gap-2 text-xs font-black text-amber-800">
              <Trophy className="w-4 h-4 text-amber-500 shrink-0" />
              <span>Yeni Rozet: {huntState.newly_unlocked_badges.join(', ')}!</span>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl bg-sky-50/75 border-2 border-dashed border-sky-300 p-3.5 text-center space-y-1">
          <div className="text-xs font-black text-sky-900">
            🗺️ Haritada {huntState.target_name} ilini tahmin edip tıkla!
          </div>
          <p className="text-[11px] font-bold text-sky-700">
            Her tıklamadan sonra Sıcak-Soğuk Radar ve Pusula sana yön gösterecek. Küçük iller için
            bölge butonlarına tıklayıp yakınlaşabilirsin!
          </p>
        </div>
      )}

      {/* Previous Guesses History Chips */}
      {huntState.guesses.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-black text-slate-500 uppercase tracking-wide">
            Tahmin Geçmişin ({huntState.guesses.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {huntState.guesses.map((g, idx) => {
              const chipStyle =
                g.warmth === 'exact'
                  ? 'bg-emerald-100 border-emerald-400 text-emerald-900'
                  : g.warmth === 'very_hot'
                    ? 'bg-orange-100 border-orange-400 text-orange-950'
                    : g.warmth === 'warm'
                      ? 'bg-amber-100 border-amber-400 text-amber-950'
                      : 'bg-sky-100 border-sky-400 text-sky-950';
              return (
                <span
                  key={`${g.plate}-${idx}`}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border text-xs font-black ${chipStyle}`}
                >
                  <span>{idx + 1}.</span>
                  <span>{g.province_name}</span>
                  <span aria-hidden="true">{WARMTH_UI[g.warmth].emoji}</span>
                  {g.warmth !== 'exact' && (
                    <span className="text-[10px] font-extrabold opacity-85">
                      {g.direction_emoji} {g.direction}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Bottom Action CTA */}
      <div className="mt-auto pt-1 flex items-center gap-2">
        <button
          type="button"
          disabled={loadingHunt}
          onClick={onStartNewHunt}
          className={`btn-3d w-full py-3 px-4 rounded-2xl font-black text-xs sm:text-sm shadow-sm cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60 ${
            huntState.completed
              ? 'bg-gradient-to-r from-pink-500 via-rose-500 to-orange-500 hover:from-pink-600 hover:to-orange-600 border-rose-700 text-white'
              : 'bg-slate-800 hover:bg-slate-900 border-slate-950 text-white'
          }`}
        >
          {loadingHunt ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : huntState.completed ? (
            <>
              <Sparkles className="w-4 h-4" />
              <span>🎯 Yeni İl Avı Başlat</span>
            </>
          ) : (
            <>
              <RefreshCw className="w-4 h-4" />
              <span>Farklı Bir İl Avla</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
};
