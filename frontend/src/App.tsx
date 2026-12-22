import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { Trophy } from 'lucide-react';
import { AccessibilityMenu } from './components/AccessibilityMenu';
import { AiOpsDrawer } from './components/AiOpsDrawer';
import { CertificateModal } from './components/CertificateModal';
import { ExploreCard } from './components/ExploreCard';
import { MapHuntPanel } from './components/MapHuntPanel';
import {
  OnboardingModal,
  type OnboardingLaunchAction,
} from './components/OnboardingModal';
import { QuizPanel } from './components/QuizPanel';
import { RegionPassport } from './components/RegionPassport';
import { RoutePanel } from './components/RoutePanel';
import { StampToast } from './components/StampToast';
import { StudentBadgeModal } from './components/StudentBadgeModal';
import { TeamArenaPanel } from './components/TeamArenaPanel';
import { TopHud } from './components/TopHud';
import { TurkeyMap } from './components/TurkeyMap';
import { getStampByPlate, type SouvenirStamp } from './data/stamps';
import {
  applyA11yToDocument,
  loadA11ySettings,
  saveA11ySettings,
} from './services/a11y';
import {
  exploreProvince,
  fetchAiOpsTelemetry,
  fetchLLMOpsStatus,
  fetchObservabilityStatus,
  fetchPhysicalLayers,
  fetchProvinces,
  fetchQualityReport,
  fetchStudentProfile,
  getConnectionStatus,
  getLocalPhysicalLayers,
  getRouteHint,
  getStoredIdentity,
  initializeBackend,
  requestNextQuestion,
  requestSocraticHint,
  resetStudentSession,
  saveStudentSession,
  startMapHunt,
  startRoute,
  stepRoute,
  submitMapHuntGuess,
  submitQuizAnswer,
} from './services/api';
import { localEngine } from './services/localEngine';
import { sound } from './services/sound';
import { setDefaultTtsVoice, stopSpeaking } from './services/tts';
import {
  type AccessibilitySettings,
  type AnswerResult,
  type ConnectionStatus,
  type GameMode,
  type HintResponse,
  type LLMOpsStatus,
  type MapHuntState,
  type MapLayerMode,
  type ObservabilityStatus,
  type OptionId,
  type PhysicalLayersData,
  type ProvinceRecord,
  type QualityReport,
  type QuestionItem,
  type QuizMode,
  type RegionId,
  REGIONS,
  type RouteDifficulty,
  type RouteHint,
  type RouteState,
  type StudentProfile,
  type TelemetrySnapshot,
} from './types/game';

const ONBOARDED_STORAGE_KEY = 'kasifharita_onboarded_v12';
const AVATAR_STORAGE_KEY = 'kasifharita_avatar_v12';

function loadStoredAvatar(): string {
  if (typeof window === 'undefined') return '🦊';
  try {
    const saved = window.localStorage.getItem(AVATAR_STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // Ignore storage errors
  }
  return '🦊';
}

function shouldShowInitialOnboarding(initialProfile: StudentProfile): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.localStorage.getItem(ONBOARDED_STORAGE_KEY) === '1') return false;
  } catch {
    return false;
  }
  return (
    initialProfile.explored_plates.length === 0 &&
    initialProfile.answered_count === 0 &&
    initialProfile.stars === 0
  );
}

const INITIAL_TELEMETRY: TelemetrySnapshot = {
  total_ai_calls: 0,
  llm_calls: 0,
  fallback_calls: 0,
  guardrail_pass_rate: 1,
  guardrail_violations: 0,
  avg_latency_ms: 0,
  active_provider: 'deterministic',
  prompt_version: 'v1',
  recent_events: [],
};

export const App: React.FC = () => {
  const [provinces, setProvinces] = useState<ProvinceRecord[]>(() => localEngine.getProvinces());
  const [profile, setProfile] = useState<StudentProfile>(() =>
    localEngine.getProfile(getStoredIdentity().student_id)
  );
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(INITIAL_TELEMETRY);
  const [llmops, setLlmops] = useState<LLMOpsStatus>(() => localEngine.getLLMOpsStatus());
  const [observability, setObservability] = useState<ObservabilityStatus>(() =>
    localEngine.getObservabilityStatus()
  );
  const [qualityReport, setQualityReport] = useState<QualityReport | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(() =>
    getConnectionStatus()
  );

  const [mode, setMode] = useState<GameMode>('explore');
  const [selectedRegion, setSelectedRegion] = useState<RegionId | 'all'>('all');
  const [selectedPlate, setSelectedPlate] = useState<number | null>(null);
  const [lastExploreBonus, setLastExploreBonus] = useState<number>(0);

  // Quiz state
  const [activeQuestion, setActiveQuestion] = useState<QuestionItem | null>(null);
  const [answerResult, setAnswerResult] = useState<AnswerResult | null>(null);
  const [hints, setHints] = useState<HintResponse[]>([]);

  const [loadingQuestion, setLoadingQuestion] = useState(false);
  const [loadingAnswer, setLoadingAnswer] = useState(false);
  const [loadingHint, setLoadingHint] = useState(false);

  // Faz 2: Neighbor Route state
  const [routeDifficulty, setRouteDifficulty] = useState<RouteDifficulty>('easy');
  const [routeState, setRouteState] = useState<RouteState | null>(null);
  const [routeHint, setRouteHint] = useState<RouteHint | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [loadingRouteStep, setLoadingRouteStep] = useState(false);
  const [loadingRouteHint, setLoadingRouteHint] = useState(false);

  // v1.1.0: Haritada Bul (Map Hunt), 5-Step Mission Bar & Certificate Modal
  const [mapHuntState, setMapHuntState] = useState<MapHuntState | null>(null);
  const [loadingMapHunt, setLoadingMapHunt] = useState(false);
  const [loadingMapHuntGuess, setLoadingMapHuntGuess] = useState(false);
  const [missionStep, setMissionStep] = useState(0);
  const [justCompletedTour, setJustCompletedTour] = useState(false);
  const [certificateOpen, setCertificateOpen] = useState(false);

  // v1.2.0: First-5-Seconds Onboarding, Avatar, Souvenir Stamp Toast & 2-Team Smartboard Arena
  const [avatarEmoji, setAvatarEmoji] = useState<string>(() => loadStoredAvatar());
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() =>
    shouldShowInitialOnboarding(localEngine.getProfile(getStoredIdentity().student_id))
  );
  const [activeStampToast, setActiveStampToast] = useState<SouvenirStamp | null>(null);
  const [arenaHighlight, setArenaHighlight] = useState<{
    plate: number;
    mode: QuestionItem['mode'];
    question: QuestionItem | null;
    answered: boolean;
  } | null>(null);
  const knownExploredPlatesRef = useRef<Set<number>>(new Set(profile.explored_plates));

  // UI chrome & Faz 4 multimodal / accessibility state
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [aiOpsOpen, setAiOpsOpen] = useState(false);
  const [badgeModalOpen, setBadgeModalOpen] = useState(false);
  const [a11yMenuOpen, setA11yMenuOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [a11y, setA11y] = useState<AccessibilitySettings>(() => loadA11ySettings());
  const [mapLayer, setMapLayer] = useState<MapLayerMode>('political');
  const [physicalLayers, setPhysicalLayers] = useState<PhysicalLayersData>(() =>
    getLocalPhysicalLayers()
  );

  // Sync Dyslexia / Colorblind attributes to <html>, persist settings, and keep TTS voice synced
  useEffect(() => {
    applyA11yToDocument(a11y);
    saveA11ySettings(a11y);
    setDefaultTtsVoice(a11y.ttsVoice);
  }, [a11y]);

  const provinceByPlate = useMemo(
    () => new Map(provinces.map((p) => [p.plate, p])),
    [provinces]
  );

  const exploredByRegion = useMemo(() => {
    const counts = REGIONS.reduce(
      (acc, r) => {
        acc[r.id] = 0;
        return acc;
      },
      {} as Record<RegionId, number>
    );
    for (const plate of profile.explored_plates) {
      const prov = provinceByPlate.get(plate);
      if (prov) {
        counts[prov.region_id] = (counts[prov.region_id] ?? 0) + 1;
      }
    }
    return counts;
  }, [profile.explored_plates, provinceByPlate]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3600);
  }, []);

  const detectAndCelebrateNewStamps = useCallback((nextExploredPlates: number[]) => {
    const known = knownExploredPlatesRef.current;
    let unlockedStamp: SouvenirStamp | null = null;
    for (const plate of nextExploredPlates) {
      if (!known.has(plate)) {
        known.add(plate);
        const stamp = getStampByPlate(plate);
        if (stamp) {
          unlockedStamp = stamp;
        }
      }
    }
    if (unlockedStamp) {
      setActiveStampToast(unlockedStamp);
      sound.playBadge();
    }
  }, []);

  const applyProfileUpdate = useCallback(
    (nextProfile: StudentProfile) => {
      setProfile(nextProfile);
      detectAndCelebrateNewStamps(nextProfile.explored_plates);
    },
    [detectAndCelebrateNewStamps]
  );

  const refreshTelemetry = useCallback(async () => {
    const snap = await fetchAiOpsTelemetry();
    setTelemetry(snap);
    setConnectionStatus(getConnectionStatus());
  }, []);

  const refreshLLMOps = useCallback(async () => {
    const status = await fetchLLMOpsStatus();
    setLlmops(status);
  }, []);

  const refreshObservability = useCallback(async () => {
    const obs = await fetchObservabilityStatus();
    setObservability(obs);
  }, []);

  const refreshQualityReport = useCallback(async (refresh = false) => {
    const report = await fetchQualityReport(refresh);
    setQualityReport(report);
  }, []);

  const refreshAiOpsAll = useCallback(() => {
    void refreshTelemetry();
    void refreshLLMOps();
    void refreshObservability();
  }, [refreshTelemetry, refreshLLMOps, refreshObservability]);

  // Boot & probe FastAPI backend
  useEffect(() => {
    let active = true;
    (async () => {
      const status = await initializeBackend();
      if (!active) return;
      setConnectionStatus(status);
      const [provList, prof, tele, llm, obs, phys] = await Promise.all([
        fetchProvinces(),
        fetchStudentProfile(),
        fetchAiOpsTelemetry(),
        fetchLLMOpsStatus(),
        fetchObservabilityStatus(),
        fetchPhysicalLayers(),
      ]);
      if (!active) return;
      setProvinces(provList);
      knownExploredPlatesRef.current = new Set(prof.explored_plates);
      setProfile(prof);
      if (prof.explored_plates.length > 0 || prof.answered_count > 0 || prof.stars > 0) {
        setOnboardingOpen(false);
      }
      setTelemetry(tele);
      setLlmops(llm);
      setObservability(obs);
      setPhysicalLayers(phys);
      setConnectionStatus(getConnectionStatus());
    })();
    return () => {
      active = false;
    };
  }, []);

  const advanceMissionStep = useCallback(() => {
    setMissionStep((prev) => {
      const next = prev >= 5 ? 1 : prev + 1;
      if (next === 5) {
        setJustCompletedTour(true);
        sound.playBadge();
        showToast("🏆 5'li Kaşif Turu Tamamlandı! Süpersin Kaşif!");
        void confetti({
          particleCount: 110,
          spread: 100,
          origin: { y: 0.55 },
          colors: ['#F59E0B', '#10B981', '#EC4899', '#0EA5E9', '#8B5CF6'],
        });
      } else {
        setJustCompletedTour(false);
      }
      return next;
    });
  }, [showToast]);

  const loadNextQuestion = useCallback(
    async (quizMode: QuizMode, plate?: number | null, regionOverride?: RegionId | 'all') => {
      if (missionStep >= 5) {
        setMissionStep(0);
        setJustCompletedTour(false);
      }
      setLoadingQuestion(true);
      setAnswerResult(null);
      setHints([]);
      try {
        const effectiveRegion = regionOverride ?? selectedRegion;
        const q = await requestNextQuestion({
          mode: quizMode,
          plate: plate ?? null,
          regionId: plate ? null : effectiveRegion === 'all' ? null : effectiveRegion,
        });
        setActiveQuestion(q);
        setSelectedPlate(q.plate);
        setConnectionStatus(getConnectionStatus());
        refreshAiOpsAll();
      } finally {
        setLoadingQuestion(false);
      }
    },
    [missionStep, selectedRegion, refreshAiOpsAll]
  );

  const handleStartNewMapHunt = useCallback(
    async (regionOverride?: RegionId | 'all') => {
      if (missionStep >= 5) {
        setMissionStep(0);
        setJustCompletedTour(false);
      }
      setLoadingMapHunt(true);
      try {
        const effectiveRegion = regionOverride ?? selectedRegion;
        const nextHunt = await startMapHunt(
          effectiveRegion === 'all' ? null : effectiveRegion
        );
        setMapHuntState(nextHunt);
        setConnectionStatus(getConnectionStatus());
        refreshAiOpsAll();
      } finally {
        setLoadingMapHunt(false);
      }
    },
    [missionStep, selectedRegion, refreshAiOpsAll]
  );

  const handleStartNewRoute = useCallback(
    async (difficultyOverride?: RouteDifficulty) => {
      const diff = difficultyOverride ?? routeDifficulty;
      setLoadingRoute(true);
      setRouteHint(null);
      try {
        const nextRoute = await startRoute(diff);
        setRouteState(nextRoute);
        setSelectedPlate(nextRoute.start_plate);
        setConnectionStatus(getConnectionStatus());
        refreshAiOpsAll();
      } finally {
        setLoadingRoute(false);
      }
    },
    [routeDifficulty, refreshAiOpsAll]
  );

  const handleChangeRouteDifficulty = (nextDiff: RouteDifficulty) => {
    sound.playPop();
    setRouteDifficulty(nextDiff);
    void handleStartNewRoute(nextDiff);
  };

  const handleModeChange = (nextMode: GameMode) => {
    sound.playPop();
    stopSpeaking();
    setMode(nextMode);
    setLastExploreBonus(0);
    setArenaHighlight(null);

    if (nextMode === 'explore') {
      setActiveQuestion(null);
      setAnswerResult(null);
      setHints([]);
      return;
    }

    if (nextMode === 'map_hunt') {
      setActiveQuestion(null);
      setAnswerResult(null);
      setHints([]);
      if (!mapHuntState || mapHuntState.completed) {
        void handleStartNewMapHunt();
      }
      return;
    }

    if (nextMode === 'neighbor_route') {
      setActiveQuestion(null);
      setAnswerResult(null);
      setHints([]);
      if (!routeState || routeState.completed) {
        void handleStartNewRoute(routeDifficulty);
      }
      return;
    }

    if (nextMode === 'team_arena') {
      setActiveQuestion(null);
      setAnswerResult(null);
      setHints([]);
      return;
    }

    void loadNextQuestion(nextMode);
  };

  const handleSelectRegion = (region: RegionId | 'all') => {
    sound.playPop();
    setSelectedRegion(region);
    if (mode === 'map_hunt') {
      // If current hunt is already finished (or none started), launch a fresh hunt in this region;
      // otherwise keep the active hunt alive so Region Auto-Focus helps zoom into tiny provinces!
      if (!mapHuntState || mapHuntState.completed) {
        void handleStartNewMapHunt(region);
      }
      return;
    }
    if (mode !== 'explore' && mode !== 'neighbor_route' && mode !== 'team_arena') {
      void loadNextQuestion(mode, null, region);
    }
  };

  const handleSelectOption = useCallback(
    async (optionId: OptionId) => {
      if (!activeQuestion || answerResult || loadingAnswer) return;
      setLoadingAnswer(true);
      try {
        const res = await submitQuizAnswer(activeQuestion.question_id, optionId);
        setAnswerResult(res);
        applyProfileUpdate(res.profile);
        setConnectionStatus(getConnectionStatus());
        refreshAiOpsAll();

        if (res.correct) {
          sound.playCorrect();
          void confetti({
            particleCount: 55,
            spread: 68,
            origin: { y: 0.65 },
            colors: ['#F59E0B', '#10B981', '#0EA5E9', '#8B5CF6', '#F97316'],
          });
        } else {
          sound.playEncouragingRetry();
        }

        advanceMissionStep();

        if (res.newly_unlocked_badges.length > 0) {
          sound.playBadge();
          showToast(`Yeni Rozet / Damga Açıldı: ${res.newly_unlocked_badges.join(', ')}!`);
          void confetti({
            particleCount: 95,
            spread: 95,
            origin: { y: 0.55 },
          });
        }
      } finally {
        setLoadingAnswer(false);
      }
    },
    [
      activeQuestion,
      answerResult,
      loadingAnswer,
      advanceMissionStep,
      applyProfileUpdate,
      refreshAiOpsAll,
      showToast,
    ]
  );

  const handleMapHuntProvinceClick = async (plate: number) => {
    if (!mapHuntState || mapHuntState.completed || loadingMapHuntGuess) return;
    // Ignore clicking an already-guessed province
    if (mapHuntState.guesses.some((g) => g.plate === plate)) {
      sound.playPop();
      return;
    }
    setLoadingMapHuntGuess(true);
    try {
      const res = await submitMapHuntGuess(mapHuntState.hunt_id, plate);
      setMapHuntState(res.hunt);
      setConnectionStatus(getConnectionStatus());
      refreshAiOpsAll();

      if (res.found) {
        sound.playCorrect();
        void confetti({
          particleCount: 80,
          spread: 85,
          origin: { y: 0.6 },
          colors: ['#EC4899', '#10B981', '#F59E0B', '#0EA5E9'],
        });
      } else if (res.guess.warmth === 'very_hot') {
        sound.playHint();
      } else {
        sound.playEncouragingRetry();
      }

      if (res.completed) {
        advanceMissionStep();
        if (res.profile) {
          applyProfileUpdate(res.profile);
        } else {
          const refreshed = await fetchStudentProfile();
          applyProfileUpdate(refreshed);
        }
        if (res.newly_unlocked_badges.length > 0) {
          sound.playBadge();
          showToast(`Yeni Rozet Açıldı: ${res.newly_unlocked_badges.join(', ')}!`);
        }
      }
    } finally {
      setLoadingMapHuntGuess(false);
    }
  };

  const handlePracticeMistake = () => {
    const plates = profile.review_plates ?? [];
    if (plates.length === 0) return;
    sound.playPop();
    const chosenPlate = plates[Math.floor(Math.random() * plates.length)];
    const quizMode: QuizMode =
      mode === 'identify_province' ||
      mode === 'select_true_feature' ||
      mode === 'select_false_feature' ||
      mode === 'adaptive_mix'
        ? mode
        : 'select_true_feature';
    void loadNextQuestion(quizMode, chosenPlate);
  };

  const handleRouteProvinceClick = async (plate: number) => {
    if (!routeState || routeState.completed || loadingRouteStep) return;
    setLoadingRouteStep(true);
    try {
      const updated = await stepRoute(routeState.route_id, plate);
      setRouteState(updated);
      setConnectionStatus(getConnectionStatus());

      if (updated.last_step_valid === false) {
        sound.playEncouragingRetry();
      } else {
        setRouteHint(null);
        if (updated.completed) {
          sound.playCorrect();
          void confetti({
            particleCount: 85,
            spread: 85,
            origin: { y: 0.6 },
            colors: ['#6366F1', '#10B981', '#F59E0B', '#0EA5E9'],
          });
          if (updated.profile) {
            applyProfileUpdate(updated.profile);
          } else {
            const refreshed = await fetchStudentProfile();
            applyProfileUpdate(refreshed);
          }
          refreshAiOpsAll();
          if (updated.newly_unlocked_badges && updated.newly_unlocked_badges.length > 0) {
            sound.playBadge();
            showToast(`Yeni Rozet Açıldı: ${updated.newly_unlocked_badges.join(', ')}!`);
          }
        } else {
          sound.playPop();
        }
      }
    } finally {
      setLoadingRouteStep(false);
    }
  };

  const handleRequestRouteHint = async () => {
    if (!routeState || routeState.completed || loadingRouteHint) return;
    setLoadingRouteHint(true);
    try {
      const hint = await getRouteHint(routeState.route_id);
      sound.playHint();
      setRouteHint(hint);
      refreshAiOpsAll();
    } finally {
      setLoadingRouteHint(false);
    }
  };

  const exploreProvinceAndSelect = useCallback(
    async (plate: number) => {
      sound.playPop();
      setSelectedPlate(plate);
      const res = await exploreProvince(plate);
      applyProfileUpdate(res.profile);
      setLastExploreBonus(res.stars_earned);
      setConnectionStatus(getConnectionStatus());
      if (res.newly_unlocked_badges.length > 0) {
        sound.playBadge();
        showToast(`Yeni Rozet / Damga Açıldı: ${res.newly_unlocked_badges.join(', ')}!`);
        void confetti({ particleCount: 80, spread: 80, origin: { y: 0.6 } });
      }
    },
    [applyProfileUpdate, showToast]
  );

  const handleSelectProvinceFromStamp = useCallback(
    async (plate: number) => {
      stopSpeaking();
      setMode('explore');
      setSelectedRegion('all');
      setActiveQuestion(null);
      setAnswerResult(null);
      setHints([]);
      setArenaHighlight(null);
      await exploreProvinceAndSelect(plate);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [exploreProvinceAndSelect]
  );

  const handleHighlightArenaProvince = useCallback(
    (
      plate: number | null,
      questionMode?: QuestionItem['mode'] | null,
      question?: QuestionItem | null,
      answered?: boolean
    ) => {
      if (plate === null) {
        setArenaHighlight(null);
        return;
      }
      setSelectedPlate(plate);
      setArenaHighlight({
        plate,
        mode: questionMode ?? question?.mode ?? 'select_true_feature',
        question: question ?? null,
        answered: Boolean(answered),
      });
    },
    []
  );

  const markOnboarded = () => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(ONBOARDED_STORAGE_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  };

  const handleOnboardingSkip = () => {
    markOnboarded();
    setOnboardingOpen(false);
  };

  const handleOnboardingComplete = async ({
    avatarEmoji: chosenAvatar,
    nickname: chosenNickname,
    action,
  }: {
    avatarEmoji: string;
    nickname: string;
    action: OnboardingLaunchAction;
  }) => {
    markOnboarded();
    setAvatarEmoji(chosenAvatar);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(AVATAR_STORAGE_KEY, chosenAvatar);
      } catch {
        // Ignore storage errors
      }
    }
    const updatedProfile = await saveStudentSession(chosenNickname, profile.classroom_code);
    setProfile(updatedProfile);
    setOnboardingOpen(false);

    stopSpeaking();
    setActiveQuestion(null);
    setAnswerResult(null);
    setHints([]);
    setArenaHighlight(null);
    setSelectedRegion('all');

    if (action === 'ankara') {
      setMode('explore');
      await exploreProvinceAndSelect(6);
    } else {
      setMode('map_hunt');
      await handleStartNewMapHunt('all');
    }
  };

  const handleProvinceClick = async (plate: number) => {
    if (mode === 'team_arena') {
      sound.playPop();
      return;
    }

    if (mode === 'neighbor_route') {
      await handleRouteProvinceClick(plate);
      return;
    }

    if (mode === 'map_hunt') {
      await handleMapHuntProvinceClick(plate);
      return;
    }

    if (mode === 'explore') {
      await exploreProvinceAndSelect(plate);
      return;
    }

    // During unanswered identify_province: clicking a province that matches one of the 4 options answers it!
    if (activeQuestion?.mode === 'identify_province' && !answerResult) {
      const clickedProv = provinceByPlate.get(plate);
      if (clickedProv) {
        const matchedOpt = activeQuestion.options.find(
          (opt) => opt.text.trim().toLowerCase() === clickedProv.name.trim().toLowerCase()
        );
        if (matchedOpt) {
          await handleSelectOption(matchedOpt.id);
          return;
        }
      }
      sound.playPop();
      return;
    }

    // In select_true_feature, select_false_feature, or adaptive_mix: clicking ANY province generates a tailored question ABOUT THAT PROVINCE!
    sound.playPop();
    await loadNextQuestion(mode, plate);
  };

  const handleRequestHint = async () => {
    if (!activeQuestion || answerResult || loadingHint) return;
    const nextTier = (hints.length + 1) as 1 | 2 | 3;
    if (nextTier > 3) return;
    setLoadingHint(true);
    try {
      const hint = await requestSocraticHint(activeQuestion.question_id, nextTier);
      sound.playHint();
      setHints((prev) => [...prev, hint]);
      refreshAiOpsAll();
    } finally {
      setLoadingHint(false);
    }
  };

  const handleStartQuizForProvince = (plate: number) => {
    sound.playPop();
    setMode('select_true_feature');
    setLastExploreBonus(0);
    void loadNextQuestion('select_true_feature', plate);
  };

  const handleRandomExplore = () => {
    const unexplored = provinces.filter((p) => !profile.explored_plates.includes(p.plate));
    const pool = unexplored.length > 0 ? unexplored : provinces;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    if (chosen) {
      void handleProvinceClick(chosen.plate);
    }
  };

  const handleSaveStudentBadge = async (nickname: string, classroomCode: string | null) => {
    const updatedProfile = await saveStudentSession(nickname, classroomCode);
    setProfile(updatedProfile);
    sound.playPop();
    showToast(
      classroomCode
        ? `Hoş geldin ${updatedProfile.nickname}! (${classroomCode} sınıfına bağlandın)`
        : `Hoş geldin ${updatedProfile.nickname}!`
    );
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    sound.setEnabled(next);
    if (next) sound.playPop();
  };

  const handleChangeMapLayer = (nextLayer: MapLayerMode) => {
    sound.playPop();
    setMapLayer(nextLayer);
  };

  const handleResetSession = async () => {
    stopSpeaking();
    const freshProfile = await resetStudentSession();
    knownExploredPlatesRef.current = new Set(freshProfile.explored_plates);
    setProfile(freshProfile);
    setSelectedPlate(null);
    setActiveQuestion(null);
    setAnswerResult(null);
    setHints([]);
    setRouteState(null);
    setRouteHint(null);
    setMapHuntState(null);
    setArenaHighlight(null);
    setActiveStampToast(null);
    setMissionStep(0);
    setJustCompletedTour(false);
    setLastExploreBonus(0);
    setSelectedRegion('all');
    setMode('explore');
    await Promise.all([refreshTelemetry(), refreshLLMOps(), refreshObservability()]);
  };

  const selectedProvince = selectedPlate ? (provinceByPlate.get(selectedPlate) ?? null) : null;
  const targetPlate =
    mode === 'team_arena'
      ? (arenaHighlight?.plate ?? null)
      : mode === 'explore' || mode === 'neighbor_route' || mode === 'map_hunt'
        ? null
        : (activeQuestion?.plate ?? null);
  const mapActiveQuestion =
    mode === 'team_arena' ? (arenaHighlight?.question ?? null) : activeQuestion;
  const mapQuestionAnswered =
    mode === 'team_arena' ? Boolean(arenaHighlight?.answered) : Boolean(answerResult);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top HUD */}
      <TopHud
        mode={mode}
        onModeChange={handleModeChange}
        profile={profile}
        soundEnabled={soundEnabled}
        onToggleSound={handleToggleSound}
        a11y={a11y}
        onOpenA11yMenu={() => {
          sound.playPop();
          setA11yMenuOpen(true);
        }}
        onOpenAiOps={() => {
          refreshAiOpsAll();
          void refreshQualityReport(false);
          setAiOpsOpen(true);
        }}
        onOpenBadgeModal={() => {
          sound.playPop();
          setBadgeModalOpen(true);
        }}
        onOpenCertificate={() => {
          sound.playPop();
          setCertificateOpen(true);
        }}
        connectionStatus={connectionStatus}
        avatarEmoji={avatarEmoji}
        onOpenOnboarding={() => {
          sound.playPop();
          setOnboardingOpen(true);
        }}
      />

      {/* Badge / Celebration Toast */}
      {toastMessage && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 animate-pop-in print:hidden">
          <div className="flex items-center gap-2.5 px-5 py-3 rounded-2xl bg-slate-900 text-white border-2 border-amber-400 shadow-2xl font-black text-sm">
            <Trophy className="w-5 h-5 text-amber-400 shrink-0" />
            <span>{toastMessage}</span>
          </div>
        </div>
      )}

      {/* v1.2.0: Floating Souvenir Stamp Celebration Toast */}
      <StampToast stamp={activeStampToast} onDismiss={() => setActiveStampToast(null)} />

      {/* Main Responsive Interactive Workspace */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-5 py-4 sm:py-5 flex flex-col gap-4 sm:gap-5 print:hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
          {/* Left (~60%): Interactive 81-Province Turkey SVG Map */}
          <div className="lg:col-span-7 xl:col-span-7 flex flex-col">
            <TurkeyMap
              mode={mode}
              selectedRegion={selectedRegion}
              onSelectRegion={handleSelectRegion}
              selectedPlate={selectedPlate}
              targetPlate={targetPlate}
              activeQuestion={mapActiveQuestion}
              questionAnswered={mapQuestionAnswered}
              exploredPlates={profile.explored_plates}
              routeState={mode === 'neighbor_route' ? routeState : null}
              routeHintPlate={mode === 'neighbor_route' ? (routeHint?.hint_plate ?? null) : null}
              mapHuntState={mode === 'map_hunt' ? mapHuntState : null}
              mapLayer={mapLayer}
              onChangeMapLayer={handleChangeMapLayer}
              physicalLayers={physicalLayers}
              a11y={a11y}
              onProvinceClick={(plate) => void handleProvinceClick(plate)}
            />
          </div>

          {/* Right (~40%): Dynamic Explorer Card, Map Hunt, Route, 2-Team Arena, or Quiz Panel */}
          <div className="lg:col-span-5 xl:col-span-5 flex flex-col">
            {mode === 'explore' ? (
              <ExploreCard
                province={selectedProvince}
                lastExploreBonus={lastExploreBonus}
                exploredCount={profile.explored_plates.length}
                a11y={a11y}
                onSelectProvince={(plate) => void handleProvinceClick(plate)}
                onStartQuizForProvince={handleStartQuizForProvince}
                onRandomExplore={handleRandomExplore}
                onStoryGenerated={refreshAiOpsAll}
              />
            ) : mode === 'map_hunt' ? (
              <MapHuntPanel
                huntState={mapHuntState}
                loadingHunt={loadingMapHunt}
                loadingGuess={loadingMapHuntGuess}
                missionStep={missionStep}
                justCompletedTour={justCompletedTour}
                a11y={a11y}
                onStartNewHunt={() => void handleStartNewMapHunt()}
              />
            ) : mode === 'neighbor_route' ? (
              <RoutePanel
                routeState={routeState}
                difficulty={routeDifficulty}
                routeHint={routeHint}
                loadingRoute={loadingRoute}
                loadingStep={loadingRouteStep}
                loadingHint={loadingRouteHint}
                a11y={a11y}
                onChangeDifficulty={handleChangeRouteDifficulty}
                onStartNewRoute={(diff) => void handleStartNewRoute(diff)}
                onRequestHint={() => void handleRequestRouteHint()}
              />
            ) : mode === 'team_arena' ? (
              <TeamArenaPanel
                a11y={a11y}
                selectedRegion={selectedRegion}
                onHighlightProvince={handleHighlightArenaProvince}
                onProfileUpdated={applyProfileUpdate}
                onAiOpsRefresh={refreshAiOpsAll}
              />
            ) : (
              <QuizPanel
                mode={mode}
                question={activeQuestion}
                answerResult={answerResult}
                hints={hints}
                loadingQuestion={loadingQuestion}
                loadingAnswer={loadingAnswer}
                loadingHint={loadingHint}
                missionStep={missionStep}
                justCompletedTour={justCompletedTour}
                reviewPlates={profile.review_plates ?? []}
                a11y={a11y}
                onSelectOption={(optId) => void handleSelectOption(optId)}
                onRequestHint={() => void handleRequestHint()}
                onNextAdaptiveQuestion={() => void loadNextQuestion(mode)}
                onPracticeMistake={handlePracticeMistake}
              />
            )}
          </div>
        </div>

        {/* Bottom Strip: 7 Bölge Pasaportu + Tematik Rozetler + Hatıra Pulları + Günlük Görevler */}
        <RegionPassport
          profile={profile}
          selectedRegion={selectedRegion}
          onSelectRegion={handleSelectRegion}
          exploredByRegion={exploredByRegion}
          colorblindMode={a11y.colorblindMode}
          onOpenCertificate={() => {
            sound.playPop();
            setCertificateOpen(true);
          }}
          onSelectProvinceFromStamp={(plate) => void handleSelectProvinceFromStamp(plate)}
        />
      </main>

      {/* v1.2.0: BBC Bitesize First-5-Seconds Onboarding Modal */}
      <OnboardingModal
        open={onboardingOpen}
        initialAvatar={avatarEmoji}
        initialNickname={profile.nickname}
        onComplete={handleOnboardingComplete}
        onSkip={handleOnboardingSkip}
      />

      {/* v1.1.0: Zero-PII Printable / Downloadable Explorer Certificate Modal */}
      <CertificateModal
        open={certificateOpen}
        onClose={() => setCertificateOpen(false)}
        profile={profile}
      />

      {/* Faz 4: WCAG 2.1 AA+ Accessibility Quick-Menu Modal */}
      <AccessibilityMenu
        open={a11yMenuOpen}
        onClose={() => setA11yMenuOpen(false)}
        settings={a11y}
        onChange={setA11y}
      />

      {/* Anonymous Explorer Nickname & Classroom Code Modal */}
      <StudentBadgeModal
        open={badgeModalOpen}
        onClose={() => setBadgeModalOpen(false)}
        currentNickname={profile.nickname}
        currentClassroomCode={profile.classroom_code}
        onSave={handleSaveStudentBadge}
      />

      {/* Teacher & Operational AI Telemetry Drawer */}
      <AiOpsDrawer
        open={aiOpsOpen}
        onClose={() => setAiOpsOpen(false)}
        connectionStatus={connectionStatus}
        profile={profile}
        telemetry={telemetry}
        llmops={llmops}
        observability={observability}
        qualityReport={qualityReport}
        onLLMOpsChange={setLlmops}
        onResetSession={handleResetSession}
        onRefreshTelemetry={refreshTelemetry}
        onRefreshLLMOps={refreshLLMOps}
        onRefreshObservability={refreshObservability}
        onRefreshQualityReport={refreshQualityReport}
      />
    </div>
  );
};

export default App;
