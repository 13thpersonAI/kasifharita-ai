import React, { useCallback, useEffect, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  HelpCircle,
  Lightbulb,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Trophy,
  Users,
  Volume2,
} from 'lucide-react';
import { getRegionPalette } from '../services/a11y';
import { requestNextQuestion, requestSocraticHint, submitQuizAnswer } from '../services/api';
import { sound } from '../services/sound';
import {
  buildQuizSpeechText,
  getTtsPhase,
  isCurrentlySpeaking,
  isTtsSupported,
  prefetchTurkish,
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
  type RegionId,
  REGION_MAP,
  type StudentProfile,
} from '../types/game';
import { MascotOwl, type OwlMood } from './MascotOwl';

interface TeamArenaPanelProps {
  a11y: AccessibilitySettings;
  selectedRegion: RegionId | 'all';
  onHighlightProvince: (
    plate: number | null,
    questionMode?: QuestionItem['mode'] | null,
    question?: QuestionItem | null,
    answered?: boolean
  ) => void;
  onProfileUpdated?: (profile: StudentProfile) => void;
  onAiOpsRefresh?: () => void;
}

type ArenaPhase = 'setup' | 'playing' | 'finished';
type RoundCount = 6 | 10;
type ActiveTeamIndex = 0 | 1;

const ROTATING_MODES: QuestionItem['mode'][] = [
  'identify_province',
  'select_true_feature',
  'select_false_feature',
];

const OPTION_BADGE_COLORS: Record<OptionId, string> = {
  A: 'bg-sky-500 text-white',
  B: 'bg-emerald-500 text-white',
  C: 'bg-amber-500 text-white',
  D: 'bg-violet-500 text-white',
};

const MODE_LABELS: Record<QuestionItem['mode'], { title: string; badge: string }> = {
  identify_province: {
    title: 'Bu İlin Adı Ne?',
    badge: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  select_true_feature: {
    title: 'Doğru Özelliği Bul',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  select_false_feature: {
    title: 'Farklı Olanı Bul',
    badge: 'bg-violet-100 text-violet-800 border-violet-200',
  },
};

export const TeamArenaPanel: React.FC<TeamArenaPanelProps> = ({
  a11y,
  selectedRegion,
  onHighlightProvince,
  onProfileUpdated,
  onAiOpsRefresh,
}) => {
  const [phase, setPhase] = useState<ArenaPhase>('setup');
  const [teamNames, setTeamNames] = useState<[string, string]>([
    'Tilki Takımı',
    'Baykuş Takımı',
  ]);
  const [totalRounds, setTotalRounds] = useState<RoundCount>(6);

  // Active match state
  const [scores, setScores] = useState<[number, number]>([0, 0]);
  const [correctCounts, setCorrectCounts] = useState<[number, number]>([0, 0]);
  const [currentRound, setCurrentRound] = useState<number>(1);
  const [activeTeam, setActiveTeam] = useState<ActiveTeamIndex>(0);

  const [question, setQuestion] = useState<QuestionItem | null>(null);
  const [answerResult, setAnswerResult] = useState<AnswerResult | null>(null);
  const [hints, setHints] = useState<HintResponse[]>([]);

  const [loadingQuestion, setLoadingQuestion] = useState(false);
  const [loadingAnswer, setLoadingAnswer] = useState(false);
  const [loadingHint, setLoadingHint] = useState(false);

  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [ttsPhase, setTtsPhase] = useState<TtsPhase>(() => getTtsPhase());
  const [arenaError, setArenaError] = useState<string | null>(null);
  const ttsAvailable = isTtsSupported();
  const lastPlateRef = useRef<number | null>(null);
  const arenaEpochRef = useRef(0);
  const confettiTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const unsub = subscribeTtsPhase((phase) => {
      setTtsPhase(phase);
      if (phase === 'idle') setSpeakingKey(null);
    });
    return () => {
      arenaEpochRef.current += 1;
      if (confettiTimerRef.current !== null) {
        window.clearTimeout(confettiTimerRef.current);
        confettiTimerRef.current = null;
      }
      unsub();
      stopSpeaking();
      onHighlightProvince(null, null, null, false);
    };
  }, [onHighlightProvince]);

  // Auto-read question AND all 4 options (A, B, C, D) when TTS auto-read is enabled;
  // otherwise speculatively prefetch prompt so clicking "Soruyu Dinle" plays immediately
  useEffect(() => {
    setSpeakingKey(null);
    stopSpeaking();
    if (phase === 'playing' && question && ttsAvailable) {
      if (a11y.ttsAutoRead) {
        const fullQuizSpeech = buildQuizSpeechText(question.prompt, question.options);
        setSpeakingKey('question');
        speakTurkish(fullQuizSpeech, {
          rate: a11y.ttsRate,
          voice: a11y.ttsVoice,
          onEnd: () => setSpeakingKey((prev) => (prev === 'question' ? null : prev)),
        });
      } else {
        prefetchTurkish([question.prompt], a11y.ttsVoice);
      }
    }
  }, [phase, question?.question_id]);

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

  const loadArenaQuestion = useCallback(
    async (roundNumber: number) => {
      const epoch = ++arenaEpochRef.current;
      setLoadingQuestion(true);
      setArenaError(null);
      setAnswerResult(null);
      setHints([]);
      try {
        const nextMode = ROTATING_MODES[(roundNumber - 1) % ROTATING_MODES.length];
        const regionArg = selectedRegion === 'all' ? null : selectedRegion;
        let q = await requestNextQuestion({
          mode: nextMode,
          plate: null,
          regionId: regionArg,
        });
        if (epoch !== arenaEpochRef.current) return;
        // Avoid repeating the exact same province back-to-back
        if (lastPlateRef.current !== null && q.plate === lastPlateRef.current) {
          q = await requestNextQuestion({
            mode: nextMode,
            plate: null,
            regionId: regionArg,
          });
          if (epoch !== arenaEpochRef.current) return;
        }
        lastPlateRef.current = q.plate;
        setQuestion(q);
        onHighlightProvince(q.plate, q.mode, q, false);
        onAiOpsRefresh?.();
      } catch {
        if (epoch !== arenaEpochRef.current) return;
        setArenaError('Bağlantı yenilendi, lütfen soruyu tekrar yükle!');
      } finally {
        if (epoch === arenaEpochRef.current) {
          setLoadingQuestion(false);
        }
      }
    },
    [selectedRegion, onHighlightProvince, onAiOpsRefresh]
  );

  const safeTeam1 = teamNames[0].trim() || 'Tilki Takımı';
  const safeTeam2 = teamNames[1].trim() || 'Baykuş Takımı';
  const displayTeams: [string, string] = [safeTeam1, safeTeam2];
  const teamEmojis: [string, string] = ['🦊', '🦉'];

  const handleStartMatch = async () => {
    sound.playPop();
    stopSpeaking();
    lastPlateRef.current = null;
    setScores([0, 0]);
    setCorrectCounts([0, 0]);
    setCurrentRound(1);
    setActiveTeam(0);
    setQuestion(null);
    setAnswerResult(null);
    setHints([]);
    setPhase('playing');
    await loadArenaQuestion(1);
  };

  const handleSelectOption = async (optionId: OptionId) => {
    if (!question || answerResult || loadingAnswer) return;
    const epoch = arenaEpochRef.current;
    const currentTeam = activeTeam;
    setLoadingAnswer(true);
    setArenaError(null);
    try {
      const res = await submitQuizAnswer(question.question_id, optionId);
      if (epoch !== arenaEpochRef.current) return;
      setAnswerResult(res);
      onHighlightProvince(question.plate, question.mode, question, true);
      onProfileUpdated?.(res.profile);
      onAiOpsRefresh?.();

      if (res.correct) {
        sound.playCorrect();
        setScores((prev) => {
          const next: [number, number] = [prev[0], prev[1]];
          next[currentTeam] += 10;
          return next;
        });
        setCorrectCounts((prev) => {
          const next: [number, number] = [prev[0], prev[1]];
          next[currentTeam] += 1;
          return next;
        });
        void confetti({
          particleCount: 65,
          spread: 75,
          origin: { y: 0.62 },
          colors:
            currentTeam === 0
              ? ['#EC4899', '#F97316', '#F59E0B', '#FDE047']
              : ['#0EA5E9', '#6366F1', '#10B981', '#A855F7'],
        });
      } else {
        sound.playEncouragingRetry();
      }
    } catch {
      if (epoch !== arenaEpochRef.current) return;
      setArenaError('Bağlantı yenilendi, lütfen cevabı tekrar dene!');
    } finally {
      if (epoch === arenaEpochRef.current) {
        setLoadingAnswer(false);
      }
    }
  };

  const handleRequestHint = async () => {
    if (!question || answerResult || loadingHint) return;
    const nextTier = (hints.length + 1) as 1 | 2 | 3;
    if (nextTier > 3) return;
    const epoch = arenaEpochRef.current;
    setLoadingHint(true);
    try {
      const hint = await requestSocraticHint(question.question_id, nextTier);
      if (epoch !== arenaEpochRef.current) return;
      sound.playHint();
      setHints((prev) => [...prev, hint]);
      onAiOpsRefresh?.();
    } catch {
      // Gracefully recover without unhandled rejection
    } finally {
      if (epoch === arenaEpochRef.current) {
        setLoadingHint(false);
      }
    }
  };

  const handleAdvanceTurn = async () => {
    if (loadingQuestion) return;
    sound.playPop();
    stopSpeaking();
    if (currentRound >= totalRounds) {
      arenaEpochRef.current += 1;
      setPhase('finished');
      setQuestion(null);
      setAnswerResult(null);
      setHints([]);
      setArenaError(null);
      onHighlightProvince(null, null, null, false);
      sound.playBadge();
      void confetti({
        particleCount: 110,
        spread: 95,
        origin: { y: 0.55 },
        colors: ['#EC4899', '#F59E0B', '#10B981', '#0EA5E9', '#8B5CF6'],
      });
      if (confettiTimerRef.current !== null) {
        window.clearTimeout(confettiTimerRef.current);
      }
      confettiTimerRef.current = window.setTimeout(() => {
        confettiTimerRef.current = null;
        void confetti({
          particleCount: 75,
          spread: 110,
          origin: { y: 0.45 },
          colors: ['#F59E0B', '#EC4899', '#6366F1', '#10B981'],
        });
      }, 320);
      return;
    }

    const nextRound = currentRound + 1;
    const nextTeam: ActiveTeamIndex = activeTeam === 0 ? 1 : 0;
    setCurrentRound(nextRound);
    setActiveTeam(nextTeam);
    await loadArenaQuestion(nextRound);
  };

  const handleBackToSetup = () => {
    arenaEpochRef.current += 1;
    if (confettiTimerRef.current !== null) {
      window.clearTimeout(confettiTimerRef.current);
      confettiTimerRef.current = null;
    }
    sound.playPop();
    stopSpeaking();
    setLoadingQuestion(false);
    setLoadingAnswer(false);
    setLoadingHint(false);
    setArenaError(null);
    setPhase('setup');
    setQuestion(null);
    setAnswerResult(null);
    setHints([]);
    onHighlightProvince(null, null, null, false);
  };

  // ==================== PHASE 1: SETUP SCREEN ====================
  if (phase === 'setup') {
    const regionLabel =
      selectedRegion === 'all' ? 'Tüm Türkiye (81 İl)' : REGION_MAP[selectedRegion].name;

    return (
      <aside className="atlas-card rounded-3xl p-4 sm:p-5 flex flex-col gap-4 h-full animate-pop-in">
        {/* Header */}
        <div className="rounded-2xl bg-gradient-to-r from-pink-500 via-rose-500 to-orange-500 p-4 text-white flex items-center gap-3.5 shadow-sm">
          <div className="bg-white/90 rounded-2xl p-1 shrink-0 shadow-xs">
            <MascotOwl mood="celebrating" size={50} />
          </div>
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/25 text-white text-[11px] font-black mb-1">
              <Users className="w-3 h-3" />
              <span>Akıllı Tahta &amp; Aile Modu</span>
            </div>
            <h2 className="text-lg sm:text-xl font-black leading-tight">
              2 Takım Dostça Yarışma!
            </h2>
            <p className="text-xs font-bold text-pink-100 mt-0.5">
              Sırayla soruları yanıtlayın, birlikte Türkiye&apos;yi keşfedin!
            </p>
          </div>
        </div>

        {/* Team Names Setup */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Team 1 */}
          <div className="rounded-2xl bg-gradient-to-br from-orange-50 to-pink-50/70 border-2 border-pink-300 p-3.5 space-y-2">
            <label
              htmlFor="arena-team-1"
              className="flex items-center gap-2 text-xs font-black text-pink-900 uppercase tracking-wide"
            >
              <span className="text-xl" aria-hidden="true">
                🦊
              </span>
              <span>1. Takım Adı</span>
            </label>
            <input
              id="arena-team-1"
              type="text"
              maxLength={22}
              value={teamNames[0]}
              onChange={(e) => setTeamNames([e.target.value, teamNames[1]])}
              placeholder="Tilki Takımı"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border-2 border-pink-200 focus:border-pink-500 focus:outline-none text-sm font-black text-slate-800"
            />
          </div>

          {/* Team 2 */}
          <div className="rounded-2xl bg-gradient-to-br from-sky-50 to-indigo-50/70 border-2 border-indigo-300 p-3.5 space-y-2">
            <label
              htmlFor="arena-team-2"
              className="flex items-center gap-2 text-xs font-black text-indigo-900 uppercase tracking-wide"
            >
              <span className="text-xl" aria-hidden="true">
                🦉
              </span>
              <span>2. Takım Adı</span>
            </label>
            <input
              id="arena-team-2"
              type="text"
              maxLength={22}
              value={teamNames[1]}
              onChange={(e) => setTeamNames([teamNames[0], e.target.value])}
              placeholder="Baykuş Takımı"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border-2 border-indigo-200 focus:border-indigo-500 focus:outline-none text-sm font-black text-slate-800"
            />
          </div>
        </div>

        {/* Round Selector */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-black text-slate-700">
            <span>Tur Uzunluğunu Seç</span>
            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-extrabold">
              🗺️ {regionLabel}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setTotalRounds(6);
              }}
              aria-pressed={totalRounds === 6}
              className={`btn-3d rounded-2xl p-3 border-2 text-left cursor-pointer ${
                totalRounds === 6
                  ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-200 text-amber-950'
                  : 'bg-white border-[#E5DEC9] text-slate-700 hover:border-amber-300'
              }`}
            >
              <div className="text-sm sm:text-base font-black">⚡ 6 Soru (Hızlı)</div>
              <div className="text-[11px] font-bold text-slate-500 mt-0.5">
                Her takıma 3 soru • 3 dk
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                sound.playPop();
                setTotalRounds(10);
              }}
              aria-pressed={totalRounds === 10}
              className={`btn-3d rounded-2xl p-3 border-2 text-left cursor-pointer ${
                totalRounds === 10
                  ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-200 text-emerald-950'
                  : 'bg-white border-[#E5DEC9] text-slate-700 hover:border-emerald-300'
              }`}
            >
              <div className="text-sm sm:text-base font-black">🏆 10 Soru (Büyük Tur)</div>
              <div className="text-[11px] font-bold text-slate-500 mt-0.5">
                Her takıma 5 soru • 5 dk
              </div>
            </button>
          </div>
        </div>

        {/* Friendly Rules / Zero-PII Pill */}
        <div className="rounded-2xl bg-emerald-50/80 border border-emerald-200 px-3.5 py-2.5 flex items-start gap-2.5 text-xs font-bold text-emerald-900">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>
            Her doğru cevap <strong>+10 puan</strong>! Sorular Türkiye&apos;nin 81 ili ve bölgelerinden
            gelir ve haritada canlı parlar.
          </span>
        </div>

        {/* Launch CTA */}
        <button
          type="button"
          onClick={() => void handleStartMatch()}
          className="btn-3d mt-auto w-full py-4 px-5 rounded-2xl bg-gradient-to-r from-pink-500 via-rose-500 to-orange-500 hover:from-pink-600 hover:to-orange-600 border-rose-700 text-white font-black text-base sm:text-lg shadow-md cursor-pointer flex items-center justify-center gap-2"
        >
          <span>🏁 Dostça Yarışmayı Başlat!</span>
          <ArrowRight className="w-5 h-5" />
        </button>
      </aside>
    );
  }

  // ==================== PHASE 3: FINISHED CELEBRATION SCREEN ====================
  if (phase === 'finished') {
    const isTie = scores[0] === scores[1];
    const winnerIndex: ActiveTeamIndex | null = isTie ? null : scores[0] > scores[1] ? 0 : 1;

    return (
      <aside className="atlas-card rounded-3xl p-5 sm:p-6 flex flex-col items-center text-center gap-4 h-full justify-center animate-pop-in">
        <div className="relative">
          <MascotOwl mood="celebrating" size={84} />
          <span
            className="absolute -top-2 -right-3 text-3xl animate-celebrate-bounce"
            aria-hidden="true"
          >
            🏆
          </span>
        </div>

        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-xs font-black">
            <Trophy className="w-3.5 h-3.5 text-amber-600" />
            <span>
              {isTie
                ? '🤝 Dostluk Beraberliği! İkiniz de Şampiyonsunuz!'
                : `🥇 Günün Şampiyonu: ${teamEmojis[winnerIndex!]} ${displayTeams[winnerIndex!]}!`}
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-800 leading-tight">
            🏆 Harika Takım Oyunu!
          </h2>
          <p className="text-sm font-extrabold text-slate-600 max-w-md mx-auto">
            İki takım da Türkiye&apos;yi çok iyi tanıyor! Alkışlar her iki kaşif takıma! 👏
          </p>
        </div>

        {/* Both Teams Score Cards (Non-Punitive Celebration) */}
        <div className="grid grid-cols-2 gap-3 w-full">
          {([0, 1] as ActiveTeamIndex[]).map((idx) => {
            const isTop = isTie || winnerIndex === idx;
            const isTeam1 = idx === 0;
            return (
              <div
                key={idx}
                className={`rounded-2xl p-4 border-2 flex flex-col items-center gap-1.5 ${
                  isTop
                    ? 'bg-gradient-to-br from-amber-50 via-yellow-50/70 to-white border-amber-400 shadow-md ring-2 ring-amber-200/70'
                    : isTeam1
                      ? 'bg-pink-50/60 border-pink-200'
                      : 'bg-indigo-50/60 border-indigo-200'
                }`}
              >
                <span className="text-3xl" aria-hidden="true">
                  {teamEmojis[idx]}
                </span>
                <div className="text-sm sm:text-base font-black text-slate-800 truncate max-w-full">
                  {displayTeams[idx]}
                </div>
                <div className="text-2xl sm:text-3xl font-black text-amber-600 leading-none my-0.5">
                  {scores[idx]} <span className="text-xs font-extrabold text-slate-500">puan</span>
                </div>
                <div className="text-[11px] font-extrabold text-slate-500">
                  {correctCounts[idx]} / {totalRounds / 2} doğru keşif
                </div>
                <span
                  className={`mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                    isTop
                      ? 'bg-amber-400 text-slate-900'
                      : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                  }`}
                >
                  {isTie
                    ? '🏆 Ortak Şampiyon'
                    : isTop
                      ? '🏆 Kupa Kazananı'
                      : '🌟 Süper Kaşif Takım'}
                </span>
              </div>
            );
          })}
        </div>

        {/* Action Buttons */}
        <div className="w-full flex flex-col sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => void handleStartMatch()}
            className="btn-3d flex-1 py-3.5 px-5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 border-emerald-700 text-white font-black text-sm sm:text-base shadow-md cursor-pointer flex items-center justify-center gap-2"
          >
            <RotateCcw className="w-4 h-4" />
            <span>🔄 Yeni Yarışma Başlat</span>
          </button>
          <button
            type="button"
            onClick={handleBackToSetup}
            className="btn-3d-sm py-3.5 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700 font-black text-xs sm:text-sm cursor-pointer"
          >
            Takımları Değiştir
          </button>
        </div>
      </aside>
    );
  }

  // ==================== PHASE 2: PLAYING STATE ====================
  const activeTeamName = displayTeams[activeTeam];
  const activeTeamEmoji = teamEmojis[activeTeam];
  const nextTeamIndex: ActiveTeamIndex = activeTeam === 0 ? 1 : 0;
  const isFinalQuestion = currentRound >= totalRounds;
  const modeMeta = question ? MODE_LABELS[question.mode] : null;
  const region = question ? REGION_MAP[question.region_id] : null;
  const palette = question ? getRegionPalette(question.region_id, a11y.colorblindMode) : null;
  const nextHintTier = hints.length + 1;
  const canAskHint = Boolean(question) && !answerResult && nextHintTier <= 3;

  const owlMood: OwlMood = answerResult
    ? answerResult.correct
      ? 'celebrating'
      : 'encouraging'
    : hints.length > 0
      ? 'thinking'
      : 'happy';

  const questionSpeechText = question
    ? buildQuizSpeechText(question.prompt, question.options)
    : '';

  return (
    <aside className="atlas-card rounded-3xl p-4 sm:p-5 flex flex-col gap-3.5 h-full animate-pop-in">
      {/* Prominent 2-Team Scoreboard Header */}
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2.5">
          {([0, 1] as ActiveTeamIndex[]).map((idx) => {
            const isTurn = activeTeam === idx;
            const isTeam1 = idx === 0;
            return (
              <div
                key={idx}
                className={`rounded-2xl px-3 py-2.5 border-2 transition-all flex items-center justify-between gap-2 ${
                  isTurn
                    ? isTeam1
                      ? 'bg-gradient-to-r from-pink-500 to-orange-500 border-pink-700 text-white shadow-md scale-[1.02]'
                      : 'bg-gradient-to-r from-sky-500 to-indigo-500 border-indigo-700 text-white shadow-md scale-[1.02]'
                    : 'bg-slate-50 border-slate-200 text-slate-600 opacity-85'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xl shrink-0" aria-hidden="true">
                    {teamEmojis[idx]}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-black truncate leading-tight">
                      {displayTeams[idx]}
                    </div>
                    {isTurn && (
                      <div className="text-[10px] font-extrabold text-white/90 leading-tight">
                        ✨ Sizin Sıranız!
                      </div>
                    )}
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-xl text-sm font-black shrink-0 ${
                    isTurn ? 'bg-white text-slate-900 shadow-xs' : 'bg-white text-slate-700 border border-slate-200'
                  }`}
                >
                  {scores[idx]}
                </span>
              </div>
            );
          })}
        </div>

        {/* Turn Progress Strip */}
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-black text-amber-950">
          <span className="truncate">
            Sıra: {activeTeamEmoji} {activeTeamName} • Soru {currentRound} / {totalRounds}
          </span>
          <button
            type="button"
            onClick={handleBackToSetup}
            title="Yarışma ayarlarına dön"
            className="text-[11px] font-extrabold text-slate-500 hover:text-slate-800 underline cursor-pointer shrink-0"
          >
            Bitir
          </button>
        </div>
      </div>

      {/* Loading / Retry State */}
      {loadingQuestion ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 py-10">
          <MascotOwl mood="thinking" size={70} />
          <div className="flex items-center gap-2 text-slate-700 font-extrabold text-sm">
            <Loader2 className="w-5 h-5 animate-spin text-pink-500" />
            <span>
              {activeTeamEmoji} {activeTeamName} için Türkiye sorusu hazırlanıyor...
            </span>
          </div>
        </div>
      ) : !question ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 py-10">
          <MascotOwl mood="encouraging" size={70} />
          <p className="text-sm font-extrabold text-slate-700">
            {arenaError || 'Soru yüklenirken bağlantı yenilendi.'}
          </p>
          <button
            type="button"
            onClick={() => void loadArenaQuestion(currentRound)}
            className="btn-3d py-2.5 px-5 rounded-2xl bg-pink-500 hover:bg-pink-600 border-pink-700 text-white font-black text-xs sm:text-sm cursor-pointer"
          >
            Soruyu Tekrar Yükle
          </button>
        </div>
      ) : (
        <div key={question.question_id} className="flex-1 flex flex-col gap-3 animate-pop-in">
          {/* Mode + Question Tag Meta Row */}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            {modeMeta && (
              <span className={`px-2.5 py-1 rounded-full text-xs font-black border ${modeMeta.badge}`}>
                {modeMeta.title}
              </span>
            )}
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-extrabold text-slate-600">
              <BookOpen className="w-3 h-3 text-sky-500" />
              Türkiye Sorusu
            </span>
          </div>

          {/* Province Context Pill (STRICT ANTI-SPOILER: hidden in identify_province before answer!) */}
          {question.mode !== 'identify_province' && question.province_name && region && palette && (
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

          {/* Question Prompt Bubble + TTS Listen */}
          <div className="rounded-2xl bg-gradient-to-br from-amber-50/90 to-white border-2 border-amber-200/80 p-3.5 flex items-start gap-3">
            <div className="shrink-0">
              <MascotOwl mood={owlMood} size={48} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                <span className="text-[11px] font-black text-amber-700 uppercase tracking-wide">
                  Kaşif Baykuş Soruyor
                </span>
                {ttsAvailable && (
                  <button
                    type="button"
                    onClick={() => toggleSpeak('question', questionSpeechText)}
                    className={`min-h-[40px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-black border transition-colors cursor-pointer ${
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

          {/* 4 Smartboard-Sized 3D Options */}
          <div className="flex flex-col gap-2">
            {question.options.map((opt) => {
              const isAnswered = Boolean(answerResult);
              const isCorrectOption = answerResult?.correct_option_id === opt.id;
              const isSelectedWrong =
                answerResult && !answerResult.correct && answerResult.selected_option_id === opt.id;

              let cardClass =
                'btn-3d bg-white border-[#DED5C0] hover:border-pink-400 hover:bg-pink-50/30 text-slate-800 hover:-translate-y-0.5 hover:shadow-sm';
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
                  onClick={() => void handleSelectOption(opt.id)}
                  className={`min-h-[44px] w-full text-left rounded-2xl p-3 sm:p-3.5 border-2 transition-all flex items-center gap-3 ${
                    !isAnswered ? 'cursor-pointer' : 'cursor-default'
                  } ${cardClass}`}
                >
                  <span
                    className={`w-9 h-9 rounded-xl font-black text-sm flex items-center justify-center shrink-0 shadow-xs ${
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

          {/* Progressive Socratic Hints */}
          {hints.length > 0 && (
            <div className="space-y-1.5">
              {hints.map((h) => (
                <div
                  key={h.hint_level}
                  className="rounded-2xl bg-sky-50 border-2 border-sky-200 px-3.5 py-2 animate-pop-in"
                >
                  <div className="text-[11px] font-black text-sky-800 flex items-center gap-1 mb-0.5">
                    <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
                    <span>{h.hint_level}. Kademe İpucu</span>
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-slate-700 leading-snug">
                    {h.hint_text}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Warm Growth-Mindset Feedback */}
          {answerResult && (
            <div
              className={`rounded-2xl p-3.5 border-2 animate-pop-in space-y-1.5 ${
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
                      <span>Harika {activeTeamName}!</span>
                    </>
                  ) : (
                    <>
                      <HelpCircle className="w-4 h-4 text-amber-600" />
                      <span>Birlikte Öğrendik!</span>
                    </>
                  )}
                </span>
                {answerResult.correct && (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-900 text-xs font-black">
                    +10 Takım Puanı!
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm font-extrabold text-slate-800 leading-snug">
                {answerResult.encouragement}
              </p>
              <p className="text-xs font-semibold text-slate-700 leading-snug">
                {answerResult.explanation}
              </p>
            </div>
          )}

          {arenaError && (
            <div className="rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 text-xs font-extrabold text-amber-900">
              {arenaError}
            </div>
          )}

          {/* Bottom Controls */}
          <div className="mt-auto pt-1 flex flex-wrap items-center gap-2">
            {canAskHint && (
              <button
                type="button"
                disabled={loadingHint}
                onClick={() => void handleRequestHint()}
                className="btn-3d min-h-[44px] flex-1 py-3 px-4 rounded-2xl bg-sky-100 hover:bg-sky-200 border-2 border-sky-300 text-sky-900 font-black text-xs sm:text-sm cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                {loadingHint ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Lightbulb className="w-4 h-4 text-amber-500" />
                )}
                <span>💡 İpucu Al ({nextHintTier}/3)</span>
              </button>
            )}

            {answerResult && (
              <button
                type="button"
                disabled={loadingQuestion}
                onClick={() => void handleAdvanceTurn()}
                className="btn-3d min-h-[44px] flex-1 py-3.5 px-5 rounded-2xl bg-gradient-to-r from-pink-500 via-rose-500 to-orange-500 hover:from-pink-600 hover:to-orange-600 border-rose-700 text-white font-black text-sm sm:text-base shadow-md cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {isFinalQuestion ? (
                  <>
                    <Trophy className="w-4 h-4" />
                    <span>🏆 Sonuçları Gör!</span>
                  </>
                ) : (
                  <>
                    <span>
                      ➡️ Sıradaki Takıma Geç ({teamEmojis[nextTeamIndex]}{' '}
                      {displayTeams[nextTeamIndex]})
                    </span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
