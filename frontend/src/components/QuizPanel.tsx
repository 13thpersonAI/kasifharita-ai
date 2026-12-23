import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Brain,
  CheckCircle2,
  HelpCircle,
  Lightbulb,
  Loader2,
  RotateCcw,
  Shield,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
  Trophy,
  Volume2,
  Zap,
} from 'lucide-react';
import { getRegionPalette } from '../services/a11y';
import {
  buildQuizSpeechText,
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
  type AnswerResult,
  type HintResponse,
  type OptionId,
  type QuestionItem,
  type QuizMode,
  REGION_MAP,
} from '../types/game';
import { MascotOwl, type OwlMood } from './MascotOwl';
import { MissionProgressBar } from './MissionProgressBar';

interface QuizPanelProps {
  mode: QuizMode;
  question: QuestionItem | null;
  answerResult: AnswerResult | null;
  hints: HintResponse[];
  loadingQuestion: boolean;
  loadingAnswer: boolean;
  loadingHint: boolean;
  missionStep: number;
  justCompletedTour: boolean;
  reviewPlates: number[];
  a11y: AccessibilitySettings;
  onSelectOption: (optionId: OptionId) => void;
  onRequestHint: () => void;
  onNextAdaptiveQuestion: () => void;
  onPracticeMistake: () => void;
}

const OPTION_BADGE_COLORS: Record<OptionId, string> = {
  A: 'bg-sky-500 text-white',
  B: 'bg-emerald-500 text-white',
  C: 'bg-amber-500 text-white',
  D: 'bg-violet-500 text-white',
};

const MODE_LABELS: Record<QuestionItem['mode'], { title: string; badge: string; color: string }> = {
  identify_province: {
    title: 'Bu İlin Adı Ne?',
    badge: 'bg-amber-100 text-amber-800 border-amber-200',
    color: '#F59E0B',
  },
  select_true_feature: {
    title: 'Doğru Özelliği Bul',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    color: '#10B981',
  },
  select_false_feature: {
    title: 'Farklı Olanı Bul',
    badge: 'bg-violet-100 text-violet-800 border-violet-200',
    color: '#8B5CF6',
  },
};

const TIER_LABELS: Record<number, { label: string; stars: string }> = {
  1: { label: 'Temel ZPD', stars: '★' },
  2: { label: 'Orta ZPD', stars: '★★' },
  3: { label: 'Usta ZPD', stars: '★★★' },
};

const HINT_TIER_LABELS: Record<number, string> = {
  1: '1. Kademe İpucu • Bölge & Konum',
  2: '2. Kademe İpucu • Somut Özellik',
  3: '3. Kademe İpucu • Güçlü Odaklama',
};

export const QuizPanel: React.FC<QuizPanelProps> = ({
  mode,
  question,
  answerResult,
  hints,
  loadingQuestion,
  loadingAnswer,
  loadingHint,
  missionStep,
  justCompletedTour,
  reviewPlates,
  a11y,
  onSelectOption,
  onRequestHint,
  onNextAdaptiveQuestion,
  onPracticeMistake,
}) => {
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [ttsPhase, setTtsPhase] = useState<TtsPhase>(() => getTtsPhase());
  const ttsAvailable = isTtsSupported();

  useEffect(() => {
    const unsub = subscribeTtsPhase((phase) => {
      setTtsPhase(phase);
      if (phase === 'idle') {
        setSpeakingKey(null);
      }
    });
    return () => {
      unsub();
      stopSpeaking();
    };
  }, []);

  // Auto-read newly loaded question prompt AND all 4 options (A, B, C, D) when ttsAutoRead is enabled
  useEffect(() => {
    setSpeakingKey(null);
    stopSpeaking();
    if (question && a11y.ttsAutoRead && ttsAvailable) {
      const fullQuizSpeech = buildQuizSpeechText(question.prompt, question.options);
      setSpeakingKey('question');
      speakTurkish(fullQuizSpeech, {
        rate: a11y.ttsRate,
        voice: a11y.ttsVoice,
        onEnd: () => setSpeakingKey((prev) => (prev === 'question' ? null : prev)),
      });
    }
  }, [question?.question_id]);

  const toggleSpeak = (key: string, text: string) => {
    if (!ttsAvailable) return;
    if (speakingKey === key && isCurrentlySpeaking()) {
      stopSpeaking();
      setSpeakingKey(null);
      return;
    }
    setSpeakingKey(key);
    speakTurkish(text, {
      rate: a11y.ttsRate,
      voice: a11y.ttsVoice,
      onEnd: () => setSpeakingKey((prev) => (prev === key ? null : prev)),
    });
  };
  if (loadingQuestion && !question) {
    return (
      <aside className="atlas-card rounded-3xl p-6 flex flex-col items-center justify-center text-center gap-4 min-h-[420px]">
        <MascotOwl mood="thinking" size={76} />
        <div className="flex items-center gap-2 text-slate-700 font-extrabold">
          <Loader2 className="w-5 h-5 animate-spin text-amber-500" />
          <span>Kaşif Baykuş senin seviyene uygun soruyu hazırlıyor...</span>
        </div>
      </aside>
    );
  }

  if (!question) {
    return (
      <aside className="atlas-card rounded-3xl p-6 flex flex-col items-center justify-center text-center gap-4 min-h-[420px]">
        <MascotOwl mood="happy" size={80} />
        <h2 className="text-xl font-black text-slate-800">Maceraya Hazır mısın?</h2>
        <p className="text-sm font-bold text-slate-600 max-w-sm">
          Haritadan istediğin bir ile tıkla ya da yapay zekânın sana özel seçtiği ille hemen başla!
        </p>
        <button
          type="button"
          onClick={onNextAdaptiveQuestion}
          className="btn-3d py-3.5 px-6 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 border-amber-700 text-white font-black text-sm sm:text-base shadow-md cursor-pointer flex items-center gap-2"
        >
          <Brain className="w-5 h-5" />
          <span>YZ Sırada Hangi İli Öneriyor?</span>
        </button>
      </aside>
    );
  }

  const modeMeta = MODE_LABELS[question.mode];
  const tierMeta = TIER_LABELS[question.difficulty_tier] ?? TIER_LABELS[1];
  const region = REGION_MAP[question.region_id];
  const palette = getRegionPalette(question.region_id, a11y.colorblindMode);
  const nextHintTier = hints.length + 1;
  const canAskHint = !answerResult && nextHintTier <= 3;

  const questionSpeechText = buildQuizSpeechText(question.prompt, question.options);

  const owlMood: OwlMood = answerResult
    ? answerResult.correct
      ? 'celebrating'
      : 'encouraging'
    : hints.length > 0
      ? 'thinking'
      : 'happy';

  return (
    <aside
      key={question.question_id}
      className="atlas-card rounded-3xl p-4 sm:p-5 flex flex-col gap-3.5 h-full animate-pop-in"
    >
      {/* 5-Step Khan Academy Kids Chunked Mission Progress Bar */}
      <MissionProgressBar step={missionStep} justCompletedTour={justCompletedTour} />

      {/* Duolingo-Style Mistakes Review Pill */}
      {reviewPlates.length > 0 && (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={loadingQuestion}
            onClick={onPracticeMistake}
            className="btn-3d-sm w-full py-2 px-3 rounded-2xl bg-amber-50 hover:bg-amber-100 border-2 border-amber-300 text-amber-950 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
            <span>🔄 Hatalarımı Tekrar Et ({reviewPlates.length} il)</span>
          </button>
        </div>
      )}

      {/* Top Meta Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`px-2.5 py-1 rounded-full text-xs font-black border ${modeMeta.badge}`}>
            {modeMeta.title}
          </span>
          <span className="px-2.5 py-1 rounded-full text-xs font-extrabold bg-slate-100 text-slate-700 border border-slate-200">
            {tierMeta.stars} {tierMeta.label}
          </span>
          {mode === 'adaptive_mix' && (
            <span className="px-2.5 py-1 rounded-full text-xs font-extrabold bg-orange-100 text-orange-800 border border-orange-200 flex items-center gap-1">
              <Brain className="w-3 h-3" />
              YZ Karma
            </span>
          )}
        </div>

        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-extrabold text-slate-600">
          <BookOpen className="w-3 h-3 text-sky-500" />
          {question.meb_outcome.replace('MEB-2018-', '').replace('TYMM-2024-', 'TYMM ')}
        </span>
      </div>

      {/* Province Context Pill (HIDDEN in identify_province before answer!) */}
      {question.mode !== 'identify_province' && question.province_name && (
        <div
          style={{
            backgroundColor: palette.badgeBg,
            borderColor: `${palette.color}66`,
            color: palette.badgeText,
          }}
          className="rounded-2xl px-3.5 py-2 border-2 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <span
              style={{ backgroundColor: palette.color, color: palette.contrastText }}
              className="px-2 py-0.5 rounded-lg text-xs font-black"
            >
              {String(question.plate).padStart(2, '0')}
            </span>
            <span className="text-sm sm:text-base font-black text-slate-800">
              {question.province_name}
            </span>
          </div>
          <span className="text-xs font-extrabold">
            {region.emoji} {region.shortName}
          </span>
        </div>
      )}

      {/* Question Prompt Bubble with Kaşif Baykuş + TTS Listen Button */}
      <div className="rounded-2xl bg-gradient-to-br from-amber-50/90 to-white border-2 border-amber-200/80 p-3.5 flex items-start gap-3">
        <div className="shrink-0">
          <MascotOwl mood={owlMood} size={50} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
            <div className="text-[11px] font-black text-amber-700 uppercase tracking-wide">
              Kaşif Baykuş Soruyor
            </div>
            {ttsAvailable && (
              <button
                type="button"
                onClick={() => toggleSpeak('question', questionSpeechText)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-black border transition-colors cursor-pointer ${
                  speakingKey === 'question'
                    ? ttsPhase === 'loading'
                      ? 'bg-amber-100 border-amber-400 text-amber-950'
                      : 'bg-rose-500 border-rose-600 text-white'
                    : 'bg-white hover:bg-sky-50 border-sky-300 text-sky-900'
                }`}
              >
                {speakingKey === 'question' ? (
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
                    <Volume2 className="w-3 h-3 text-sky-600" />
                    <span>🔊 Soruyu Dinle</span>
                  </>
                )}
              </button>
            )}
          </div>
          <p className="text-sm sm:text-base font-extrabold text-slate-800 leading-snug">
            {question.prompt}
          </p>
        </div>
      </div>

      {/* 4 Multiple-Choice Options */}
      <div className="flex flex-col gap-2">
        {question.options.map((opt) => {
          const isAnswered = Boolean(answerResult);
          const isCorrectOption = answerResult?.correct_option_id === opt.id;
          const isSelectedWrong =
            answerResult && !answerResult.correct && answerResult.selected_option_id === opt.id;

          let cardClass =
            'btn-3d bg-white border-[#DED5C0] hover:border-amber-400 hover:bg-amber-50/40 text-slate-800 hover:-translate-y-0.5 hover:shadow-sm';
          if (isAnswered) {
            if (isCorrectOption) {
              cardClass =
                'bg-emerald-50 border-emerald-500 text-emerald-950 shadow-sm ring-2 ring-emerald-200';
            } else if (isSelectedWrong) {
              cardClass = 'bg-amber-50 border-amber-400 text-amber-950 animate-soft-wiggle';
            } else {
              cardClass = 'bg-slate-50/70 border-slate-200 text-slate-400 opacity-75';
            }
          }

          return (
            <button
              key={opt.id}
              type="button"
              disabled={isAnswered || loadingAnswer}
              onClick={() => onSelectOption(opt.id)}
              className={`w-full text-left rounded-2xl p-3 border-2 transition-all flex items-center gap-3 ${
                !isAnswered ? 'cursor-pointer' : 'cursor-default'
              } ${cardClass}`}
            >
              <span
                className={`w-8 h-8 rounded-xl font-black text-sm flex items-center justify-center shrink-0 shadow-xs ${
                  isAnswered && isCorrectOption
                    ? 'bg-emerald-500 text-white'
                    : isAnswered && isSelectedWrong
                      ? 'bg-amber-500 text-white'
                      : OPTION_BADGE_COLORS[opt.id]
                }`}
              >
                {opt.id}
              </span>
              <span className="flex-1 text-xs sm:text-sm font-extrabold leading-snug">
                {opt.text}
              </span>
              {isAnswered && isCorrectOption && (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              )}
            </button>
          );
        })}
      </div>

      {/* Progressive 3-Tier Socratic Hints Area */}
      {hints.length > 0 && (
        <div className="space-y-2">
          {hints.map((h) => (
            <div
              key={h.hint_level}
              className="rounded-2xl bg-sky-50 border-2 border-sky-200 px-3.5 py-2.5 animate-pop-in"
            >
              <div className="flex items-center justify-between gap-2 mb-0.5">
                <span className="text-[11px] font-black text-sky-800 flex items-center gap-1">
                  <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
                  {HINT_TIER_LABELS[h.hint_level] ?? `${h.hint_level}. Kademe İpucu`}
                </span>
                <div className="flex items-center gap-1.5">
                  {ttsAvailable && (
                    <button
                      type="button"
                      onClick={() => toggleSpeak(`hint-${h.hint_level}`, h.hint_text)}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black border transition-colors cursor-pointer ${
                        speakingKey === `hint-${h.hint_level}`
                          ? ttsPhase === 'loading'
                            ? 'bg-amber-100 border-amber-400 text-amber-950'
                            : 'bg-rose-500 border-rose-600 text-white'
                          : 'bg-white hover:bg-sky-100 border-sky-300 text-sky-900'
                      }`}
                    >
                      {speakingKey === `hint-${h.hint_level}` ? (
                        ttsPhase === 'loading' ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>Hazırlanıyor...</span>
                          </>
                        ) : (
                          '⏹️ Durdur'
                        )
                      ) : (
                        '🔊 Dinle'
                      )}
                    </button>
                  )}
                  <span className="text-[10px] font-bold text-sky-600">Kaşif Baykuş</span>
                </div>
              </div>
              <p className="text-xs sm:text-sm font-bold text-slate-700 leading-snug">
                {h.hint_text}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Feedback Card after answering */}
      {answerResult && (
        <div
          className={`rounded-2xl p-3.5 border-2 animate-pop-in space-y-2 ${
            answerResult.correct
              ? 'bg-emerald-50 border-emerald-300'
              : 'bg-amber-50 border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`text-sm font-black flex items-center gap-1.5 ${
                answerResult.correct ? 'text-emerald-800' : 'text-amber-900'
              }`}
            >
              {answerResult.correct ? (
                <>
                  <Sparkles className="w-4 h-4 text-emerald-600" />
                  Harika Keşif!
                </>
              ) : (
                <>
                  <HelpCircle className="w-4 h-4 text-amber-600" />
                  Birlikte Öğrendik!
                </>
              )}
            </span>

            <div className="flex items-center gap-1.5">
              {ttsAvailable && !answerResult.socratic_explanation && (
                <button
                  type="button"
                  onClick={() =>
                    toggleSpeak(
                      'feedback',
                      `${answerResult.encouragement} ${answerResult.explanation}`
                    )
                  }
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border transition-colors cursor-pointer ${
                    speakingKey === 'feedback'
                      ? ttsPhase === 'loading'
                        ? 'bg-amber-100 border-amber-400 text-amber-950'
                        : 'bg-rose-500 border-rose-600 text-white'
                      : 'bg-white hover:bg-sky-50 border-sky-300 text-sky-900'
                  }`}
                >
                  {speakingKey === 'feedback' ? (
                    ttsPhase === 'loading' ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>Hazırlanıyor...</span>
                      </>
                    ) : (
                      '⏹️ Durdur'
                    )
                  ) : (
                    '🔊 Dinle'
                  )}
                </button>
              )}
              {answerResult.stars_earned > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-900 text-xs font-black">
                  <Star className="w-3.5 h-3.5 fill-white text-white" />
                  +{answerResult.stars_earned} Yıldız
                </span>
              )}
            </div>
          </div>

          <p className="text-xs sm:text-sm font-extrabold text-slate-800 leading-snug">
            {answerResult.encouragement}
          </p>
          <p className="text-xs sm:text-sm font-semibold text-slate-700 leading-snug">
            {answerResult.explanation}
          </p>

          {/* Streak Shield Protected Celebration Badge */}
          {answerResult.shield_used && (
            <div className="rounded-xl bg-gradient-to-r from-violet-100 via-sky-100 to-violet-100 border-2 border-violet-300 px-3 py-2 flex items-center gap-2 text-xs font-black text-violet-950 animate-celebrate-bounce">
              <Shield className="w-4 h-4 fill-violet-300 text-violet-700 shrink-0" />
              <span>🛡️ Seri Kalkanın Seni Korudu! Serin Devam Ediyor!</span>
            </div>
          )}

          {/* Faz 3: Contextual Socratic Feedback Callout (especially helpful on wrong answers) */}
          {answerResult.socratic_explanation && (
            <div className="rounded-2xl bg-gradient-to-br from-[#FFFDF2] to-[#FEF3C7]/70 border-2 border-amber-300/90 p-3 flex items-start gap-2.5 animate-pop-in">
              <div className="shrink-0 rounded-xl bg-white/90 p-0.5 border border-amber-200">
                <MascotOwl
                  mood={answerResult.correct ? 'celebrating' : 'encouraging'}
                  size={36}
                />
              </div>
              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-[11px] font-black text-amber-900">
                    🦉 Kaşif Baykuş'un Sokratik Açıklaması
                  </span>
                  <div className="flex items-center gap-1.5">
                    {ttsAvailable && (
                      <button
                        type="button"
                        onClick={() =>
                          toggleSpeak(
                            'socratic',
                            `${answerResult.encouragement} ${answerResult.explanation} ${answerResult.socratic_explanation ?? ''}`
                          )
                        }
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border transition-colors cursor-pointer ${
                          speakingKey === 'socratic'
                            ? ttsPhase === 'loading'
                              ? 'bg-amber-100 border-amber-400 text-amber-950'
                              : 'bg-rose-500 border-rose-600 text-white'
                            : 'bg-white hover:bg-sky-50 border-sky-300 text-sky-900'
                        }`}
                      >
                        {speakingKey === 'socratic' ? (
                          ttsPhase === 'loading' ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>Hazırlanıyor...</span>
                            </>
                          ) : (
                            '⏹️ Durdur'
                          )
                        ) : (
                          '🔊 Dinle'
                        )}
                      </button>
                    )}
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-800 text-[10px] font-black">
                      <ShieldCheck className="w-3 h-3 text-emerald-600" />
                      %{Math.round((answerResult.grounding_score ?? 1) * 100)} MEB Kaynaklı
                    </span>
                  </div>
                </div>
                <p className="text-xs sm:text-sm font-bold text-slate-700 leading-snug">
                  {answerResult.socratic_explanation}
                </p>
              </div>
            </div>
          )}

          {answerResult.newly_unlocked_badges.length > 0 && (
            <div className="rounded-xl bg-white/90 border border-amber-300 px-3 py-2 flex items-center gap-2 text-xs font-black text-amber-800">
              <Trophy className="w-4 h-4 text-amber-500 shrink-0" />
              <span>
                Yeni Pasaport Damgası Açıldı: {answerResult.newly_unlocked_badges.join(', ')}!
              </span>
            </div>
          )}
        </div>
      )}

      {/* Bottom Controls: Socratic Hint Button & Next ZPD Question Button */}
      <div className="mt-auto pt-1 flex flex-wrap items-center gap-2">
        {canAskHint && (
          <button
            type="button"
            disabled={loadingHint}
            onClick={onRequestHint}
            className="btn-3d flex-1 py-2.5 px-3.5 rounded-2xl bg-sky-100 hover:bg-sky-200 border-2 border-sky-300 text-sky-900 font-black text-xs sm:text-sm cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-60"
          >
            {loadingHint ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Lightbulb className="w-4 h-4 text-amber-500" />
            )}
            <span>İpucu Al ({nextHintTier}/3)</span>
          </button>
        )}

        <button
          type="button"
          disabled={loadingQuestion}
          onClick={onNextAdaptiveQuestion}
          className={`btn-3d flex-1 py-2.5 px-4 rounded-2xl font-black text-xs sm:text-sm shadow-sm cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-60 ${
            answerResult
              ? 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 border-amber-700 text-white'
              : 'bg-slate-800 hover:bg-slate-900 border-slate-950 text-white'
          }`}
        >
          {loadingQuestion ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : answerResult ? (
            <>
              <span>Sonraki Soru (YZ)</span>
              <ArrowRight className="w-4 h-4" />
            </>
          ) : (
            <>
              <Brain className="w-4 h-4 text-amber-300" />
              <span>YZ Sırada Hangi İli Öneriyor?</span>
            </>
          )}
        </button>
      </div>

      {/* Subtle PromptOps / Cache Meta Strip for Teachers & Evaluators */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-[#F1ECE1] text-[10px] font-bold text-slate-400">
        <div className="flex flex-wrap items-center gap-1.5">
          {question.prompt_version && (
            <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 font-extrabold">
              Prompt {question.prompt_version}
            </span>
          )}
          {question.cache_hit && (
            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-amber-100 border border-amber-200 text-amber-800 font-black">
              <Zap className="w-2.5 h-2.5 fill-amber-500 text-amber-600" />
              Cache
            </span>
          )}
          {question.grounding_score !== undefined && (
            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-extrabold">
              <ShieldCheck className="w-2.5 h-2.5" />
              %{Math.round(question.grounding_score * 100)} MEB
            </span>
          )}
        </div>
        <span className="text-[10px] font-bold text-slate-400 truncate">
          {question.provider === 'gemini' ? 'Gemini Live' : 'Pedagojik Motor'}
        </span>
      </div>
    </aside>
  );
};
