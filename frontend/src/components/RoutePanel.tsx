import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Compass,
  Flag,
  Footprints,
  Lightbulb,
  Loader2,
  MapPin,
  RefreshCw,
  Route as RouteIcon,
  Sparkles,
  Square,
  Star,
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
  type RouteDifficulty,
  type RouteHint,
  type RouteState,
} from '../types/game';
import { MascotOwl, type OwlMood } from './MascotOwl';

interface RoutePanelProps {
  routeState: RouteState | null;
  difficulty: RouteDifficulty;
  routeHint: RouteHint | null;
  loadingRoute: boolean;
  loadingStep: boolean;
  loadingHint: boolean;
  a11y: AccessibilitySettings;
  onChangeDifficulty: (difficulty: RouteDifficulty) => void;
  onStartNewRoute: (difficulty?: RouteDifficulty) => void;
  onRequestHint: () => void;
}

const DIFFICULTY_PILLS: { id: RouteDifficulty; label: string; sub: string }[] = [
  { id: 'easy', label: 'Kolay', sub: '2-3 adım' },
  { id: 'medium', label: 'Orta', sub: '3-4 adım' },
  { id: 'hard', label: 'Usta', sub: '4-5 adım' },
];

export const RoutePanel: React.FC<RoutePanelProps> = ({
  routeState,
  difficulty,
  routeHint,
  loadingRoute,
  loadingStep,
  loadingHint,
  a11y,
  onChangeDifficulty,
  onStartNewRoute,
  onRequestHint,
}) => {
  const [speakingMission, setSpeakingMission] = useState(false);
  const [ttsPhase, setTtsPhase] = useState<TtsPhase>(() => getTtsPhase());
  const ttsAvailable = isTtsSupported();

  useEffect(() => {
    const unsub = subscribeTtsPhase((phase) => {
      setTtsPhase(phase);
      if (phase === 'idle') setSpeakingMission(false);
    });
    return () => {
      unsub();
      stopSpeaking();
    };
  }, []);

  const handleToggleSpeakMission = () => {
    if (!routeState || !ttsAvailable) return;
    if (speakingMission && isCurrentlySpeaking()) {
      stopSpeaking();
      setSpeakingMission(false);
      return;
    }
    const parts: string[] = [
      `Komşu il rotası görevi. Başlangıç ili ${routeState.start_name}, hedef il ${routeState.target_name}.`,
      `En kısa yol ${routeState.optimal_steps} adım.`,
      routeState.completed
        ? `Tebrikler, ${routeState.target_name} hedefine ulaştın!`
        : `Şu an ${routeState.current_name} ilindesin.`,
    ];
    if (routeState.feedback_message) {
      parts.push(routeState.feedback_message);
    }
    if (routeHint && !routeState.completed) {
      parts.push(`Rota ipucu: ${routeHint.hint_text}`);
    }

    setSpeakingMission(true);
    speakTurkish(parts.join(' '), {
      rate: a11y.ttsRate,
      voice: a11y.ttsVoice,
      onEnd: () => setSpeakingMission(false),
    });
  };
  if (loadingRoute && !routeState) {
    return (
      <aside className="atlas-card rounded-3xl p-6 flex flex-col items-center justify-center text-center gap-4 min-h-[420px]">
        <MascotOwl mood="thinking" size={76} />
        <div className="flex items-center gap-2 text-slate-700 font-extrabold">
          <Loader2 className="w-5 h-5 animate-spin text-indigo-500" />
          <span>Kaşif Baykuş yeni komşu il rotası hazırlıyor...</span>
        </div>
      </aside>
    );
  }

  if (!routeState) {
    return (
      <aside className="atlas-card rounded-3xl p-6 flex flex-col items-center justify-center text-center gap-4 min-h-[420px]">
        <MascotOwl mood="happy" size={82} />
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-100 text-indigo-800 text-xs font-black">
          <RouteIcon className="w-3.5 h-3.5" />
          Komşu İl Rotası
        </span>
        <h2 className="text-xl font-black text-slate-800">Haritada Rota Kurmaya Hazır mısın?</h2>
        <p className="text-sm font-bold text-slate-600 max-w-sm">
          Başlangıç ilinden sadece sınır komşularına tıklayarak hedef ile ulaş!
        </p>
        <button
          type="button"
          onClick={() => onStartNewRoute(difficulty)}
          className="py-3.5 px-6 rounded-2xl bg-gradient-to-r from-indigo-500 to-emerald-500 hover:from-indigo-600 hover:to-emerald-600 text-white font-black text-sm sm:text-base shadow-md transition-all cursor-pointer flex items-center gap-2"
        >
          <Compass className="w-5 h-5" />
          <span>İlk Rotanı Başlat!</span>
        </button>
      </aside>
    );
  }

  const owlMood: OwlMood = routeState.completed
    ? 'celebrating'
    : routeState.last_step_valid === false
      ? 'encouraging'
      : routeHint
        ? 'thinking'
        : 'happy';

  const formatPlate = (p: number) => String(p).padStart(2, '0');

  return (
    <aside
      key={routeState.route_id}
      className="atlas-card rounded-3xl p-4 sm:p-5 flex flex-col gap-3.5 h-full animate-pop-in"
    >
      {/* Top Meta Row: Mode Badge + TTS Listen Button + Komşu Sınırlar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-black bg-indigo-100 text-indigo-800 border border-indigo-200">
          <RouteIcon className="w-3.5 h-3.5" />
          Komşu İl Rotası
        </span>
        <div className="flex items-center gap-1.5">
          {ttsAvailable && (
            <button
              type="button"
              onClick={handleToggleSpeakMission}
              className={`min-h-[40px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-black border transition-colors cursor-pointer ${
                speakingMission
                  ? ttsPhase === 'loading'
                    ? 'bg-amber-100 border-amber-400 text-amber-950'
                    : 'bg-rose-500 border-rose-600 text-white'
                  : 'bg-sky-50 hover:bg-sky-100 border-sky-300 text-sky-900'
              }`}
            >
              {speakingMission ? (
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
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-extrabold text-emerald-800">
            <BookOpen className="w-3 h-3 text-emerald-600" />
            Komşu Sınırlar
          </span>
        </div>
      </div>

      {/* Difficulty Selector Pills */}
      <div className="grid grid-cols-3 gap-1.5 bg-slate-100/80 p-1 rounded-2xl border border-slate-200/70">
        {DIFFICULTY_PILLS.map((pill) => {
          const active = difficulty === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              disabled={loadingRoute}
              onClick={() => onChangeDifficulty(pill.id)}
              className={`py-1.5 px-2 rounded-xl text-xs font-black transition-all cursor-pointer flex flex-col items-center leading-tight ${
                active
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-white/80 hover:text-slate-900'
              }`}
            >
              <span>{pill.label}</span>
              <span
                className={`text-[10px] font-bold ${active ? 'text-indigo-100' : 'text-slate-400'}`}
              >
                {pill.sub}
              </span>
            </button>
          );
        })}
      </div>

      {/* Start -> Target Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-emerald-50 via-white to-amber-50 border-2 border-indigo-200/80 p-3.5 flex items-center justify-between gap-2 shadow-xs">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-emerald-500 text-white font-black text-xs flex items-center justify-center shrink-0 shadow-xs">
            {formatPlate(routeState.start_plate)}
          </span>
          <div className="min-w-0">
            <div className="text-[10px] font-black text-emerald-700 uppercase flex items-center gap-0.5">
              <MapPin className="w-3 h-3" />
              Başlangıç
            </div>
            <div className="text-sm sm:text-base font-black text-slate-800 truncate">
              {routeState.start_name}
            </div>
          </div>
        </div>

        <div className="shrink-0 flex flex-col items-center text-indigo-500">
          <ArrowRight className="w-5 h-5" />
          <span className="text-[10px] font-black text-indigo-600">
            {routeState.optimal_steps} adım
          </span>
        </div>

        <div className="flex items-center gap-2 min-w-0 justify-end text-right">
          <div className="min-w-0">
            <div className="text-[10px] font-black text-amber-700 uppercase flex items-center justify-end gap-0.5">
              <span>Hedef</span>
              <Flag className="w-3 h-3" />
            </div>
            <div className="text-sm sm:text-base font-black text-slate-800 truncate">
              {routeState.target_name}
            </div>
          </div>
          <span className="w-9 h-9 rounded-xl bg-amber-500 text-white font-black text-xs flex items-center justify-center shrink-0 shadow-xs">
            {formatPlate(routeState.target_plate)}
          </span>
        </div>
      </div>

      {/* Step Counter Bar */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl bg-sky-50 border border-sky-200 px-3 py-2 flex items-center justify-between">
          <span className="text-xs font-extrabold text-sky-800 flex items-center gap-1.5">
            <Footprints className="w-3.5 h-3.5 text-sky-600" />
            Adım Sayısı
          </span>
          <span className="text-base font-black text-sky-950">{routeState.steps_taken}</span>
        </div>
        <div className="rounded-2xl bg-violet-50 border border-violet-200 px-3 py-2 flex items-center justify-between">
          <span className="text-xs font-extrabold text-violet-800 flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5 text-violet-600" />
            En Kısa Yol
          </span>
          <span className="text-base font-black text-violet-950">{routeState.optimal_steps}</span>
        </div>
      </div>

      {/* Visited Breadcrumb Trail */}
      <div className="rounded-2xl bg-white border-2 border-[#ECE5D5] p-3 space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-black text-slate-500 uppercase tracking-wide">
          <span>İzlediğin Rota</span>
          <span className="text-emerald-700 normal-case font-extrabold">
            Şu an: {routeState.current_name}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {routeState.visited_names.map((name, idx) => {
            const isCurrent = idx === routeState.visited_names.length - 1;
            const isTarget = routeState.visited_plates[idx] === routeState.target_plate;
            return (
              <React.Fragment key={`${routeState.visited_plates[idx]}-${idx}`}>
                {idx > 0 && <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                <span
                  className={`px-2.5 py-1 rounded-xl text-xs font-black border ${
                    isTarget
                      ? 'bg-amber-100 border-amber-400 text-amber-900'
                      : isCurrent
                        ? 'bg-emerald-500 border-emerald-600 text-white shadow-xs'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  }`}
                >
                  {idx + 1}. {name}
                </span>
              </React.Fragment>
            );
          })}
          {!routeState.completed && (
            <>
              <ArrowRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
              <span className="px-2.5 py-1 rounded-xl text-xs font-extrabold border border-dashed border-amber-400 text-amber-700 bg-amber-50/50">
                🎯 {routeState.target_name}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Kaşif Baykuş Warm Feedback Bubble */}
      <div
        className={`rounded-2xl p-3.5 border-2 flex items-start gap-3 transition-colors ${
          routeState.completed
            ? 'bg-emerald-50 border-emerald-300'
            : routeState.last_step_valid === false
              ? 'bg-amber-50 border-amber-300 animate-soft-wiggle'
              : 'bg-gradient-to-br from-indigo-50/80 to-white border-indigo-200/80'
        }`}
      >
        <div className="shrink-0">
          <MascotOwl mood={owlMood} size={48} />
        </div>
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`text-[11px] font-black uppercase tracking-wide ${
                routeState.completed
                  ? 'text-emerald-800'
                  : routeState.last_step_valid === false
                    ? 'text-amber-800'
                    : 'text-indigo-700'
              }`}
            >
              {routeState.completed ? 'Rota Tamamlandı!' : 'Kaşif Baykuş Rehberi'}
            </span>
            {routeState.completed && routeState.stars_earned > 0 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-900 text-xs font-black">
                <Star className="w-3.5 h-3.5 fill-white text-white" />+{routeState.stars_earned}{' '}
                Yıldız
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm font-extrabold text-slate-800 leading-snug">
            {loadingStep ? 'Adımın kontrol ediliyor...' : routeState.feedback_message}
          </p>

          {routeState.newly_unlocked_badges && routeState.newly_unlocked_badges.length > 0 && (
            <div className="mt-1.5 rounded-xl bg-white/90 border border-amber-300 px-3 py-1.5 flex items-center gap-2 text-xs font-black text-amber-800">
              <Trophy className="w-4 h-4 text-amber-500 shrink-0" />
              <span>Yeni Rozet: {routeState.newly_unlocked_badges.join(', ')}!</span>
            </div>
          )}
        </div>
      </div>

      {/* Active Route Hint Card */}
      {routeHint && !routeState.completed && (
        <div className="rounded-2xl bg-amber-50 border-2 border-amber-300 px-3.5 py-2.5 animate-pop-in space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-black text-amber-800 flex items-center gap-1">
              <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
              Rota İpucu • Haritada Sarı Parlayan İl
            </span>
            <span className="text-[10px] font-extrabold text-amber-700">
              Kalan: {routeHint.remaining_steps} adım
            </span>
          </div>
          <p className="text-xs sm:text-sm font-bold text-slate-700 leading-snug">
            {routeHint.hint_text}
          </p>
        </div>
      )}

      {/* Action Buttons */}
      <div className="mt-auto pt-1 flex flex-wrap items-center gap-2">
        {!routeState.completed && (
          <button
            type="button"
            disabled={loadingHint || loadingStep}
            onClick={onRequestHint}
            className="min-h-[44px] flex-1 py-2.5 px-3.5 rounded-2xl bg-amber-100 hover:bg-amber-200 border-2 border-amber-300 text-amber-950 font-black text-xs sm:text-sm transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-60"
          >
            {loadingHint ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Lightbulb className="w-4 h-4 text-amber-600" />
            )}
            <span>Rota İpucu Al</span>
          </button>
        )}

        <button
          type="button"
          disabled={loadingRoute}
          onClick={() => onStartNewRoute(difficulty)}
          className={`min-h-[44px] flex-1 py-2.5 px-4 rounded-2xl font-black text-xs sm:text-sm shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-[0.98] disabled:opacity-60 ${
            routeState.completed
              ? 'bg-gradient-to-r from-indigo-500 to-emerald-500 hover:from-indigo-600 hover:to-emerald-600 text-white'
              : 'bg-slate-800 hover:bg-slate-900 text-white'
          }`}
        >
          {loadingRoute ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : routeState.completed ? (
            <>
              <Sparkles className="w-4 h-4" />
              <span>Yeni Rota Başlat</span>
            </>
          ) : (
            <>
              <RefreshCw className="w-4 h-4" />
              <span>Yeni Rota</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
};
