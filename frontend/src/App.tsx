import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { Loader2, Trophy } from 'lucide-react';
import { ExploreCard } from './components/ExploreCard';
import type { OnboardingLaunchAction } from './components/OnboardingModal';
import { RegionPassport } from './components/RegionPassport';
import { StampToast } from './components/StampToast';
import { TopHud } from './components/TopHud';
import { TurkeyMap } from './components/TurkeyMap';

const AccessibilityMenu = lazy(() =>
  import('./components/AccessibilityMenu').then((m) => ({ default: m.AccessibilityMenu }))
);
const AiOpsDrawer = lazy(() =>
  import('./components/AiOpsDrawer').then((m) => ({ default: m.AiOpsDrawer }))
);
const CertificateModal = lazy(() =>
  import('./components/CertificateModal').then((m) => ({ default: m.CertificateModal }))
);
const MapHuntPanel = lazy(() =>
  import('./components/MapHuntPanel').then((m) => ({ default: m.MapHuntPanel }))
);
const OnboardingModal = lazy(() =>
  import('./components/OnboardingModal').then((m) => ({ default: m.OnboardingModal }))
);
const QuizPanel = lazy(() =>
  import('./components/QuizPanel').then((m) => ({ default: m.QuizPanel }))
);
const RoutePanel = lazy(() =>
  import('./components/RoutePanel').then((m) => ({ default: m.RoutePanel }))
);
const StudentBadgeModal = lazy(() =>
  import('./components/StudentBadgeModal').then((m) => ({ default: m.StudentBadgeModal }))
);
const TeamArenaPanel = lazy(() =>
  import('./components/TeamArenaPanel').then((m) => ({ default: m.TeamArenaPanel }))
);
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

  // Refs for concurrency guards, gated AI Ops refresh, mission tracking, and toast cleanup
  const aiOpsOpenRef = useRef(false);
  const missionStepRef = useRef(0);
  const modeEpochRef = useRef(0);
  const exploreReqRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    aiOpsOpenRef.current = aiOpsOpen;
  }, [aiOpsOpen]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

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
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMessage(msg);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToastMessage(null);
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

  const refreshAiOpsAll = useCallback(
    (force = false) => {
      if (!force && !aiOpsOpenRef.current) return;
      void refreshTelemetry();
      void refreshLLMOps();
      void refreshObservability();
    },
    [refreshTelemetry, refreshLLMOps, refreshObservability]
  );

  // Boot & probe FastAPI backend (skip eager AI Ops/observability calls until Teacher Drawer opens)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const status = await initializeBackend();
        if (!active) return;
        setConnectionStatus(status);
        const [provList, prof, phys] = await Promise.all([
          fetchProvinces(),
          fetchStudentProfile(),
          fetchPhysicalLayers(),
        ]);
        if (!active) return;
        setProvinces(provList);
        knownExploredPlatesRef.current = new Set(prof.explored_plates);
        setProfile(prof);
        if (prof.explored_plates.length > 0 || prof.answered_count > 0 || prof.stars > 0) {
          setOnboardingOpen(false);
        }
        setPhysicalLayers(phys);
        setConnectionStatus(getConnectionStatus());
      } catch {
        if (!active) return;
        setConnectionStatus(getConnectionStatus());
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const resetMissionTour = useCallback(() => {
    missionStepRef.current = 0;
    setMissionStep(0);
    setJustCompletedTour(false);
  }, []);

  const advanceMissionStep = useCallback(() => {
    const next = missionStepRef.current >= 5 ? 1 : missionStepRef.current + 1;
    missionStepRef.current = next;
    setMissionStep(next);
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
  }, [showToast]);

  const loadNextQuestion = useCallback(
    async (quizMode: QuizMode, plate?: number | null, regionOverride?: RegionId | 'all') => {
      const epoch = ++modeEpochRef.current;
      if (missionStepRef.current >= 5) {
        resetMissionTour();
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
        if (epoch !== modeEpochRef.current) return;
        setActiveQuestion(q);
        setSelectedPlate(q.plate);
        setConnectionStatus(getConnectionStatus());
        refreshAiOpsAll();
      } catch {
        if (epoch !== modeEpochRef.current) return;
        showToast('Bağlantı yenilendi, lütfen tekrar dene!');
      } finally {
        if (epoch === modeEpochRef.current) {
          setLoadingQuestion(false);
        }
      }
    },
    [selectedRegion, refreshAiOpsAll, resetMissionTour, showToast]
  );

  const handleStartNewMapHunt = useCallback(
    async (regionOverride?: RegionId | 'all') => {
      const epoch = ++modeEpochRef.current;
      if (missionStepRef.current >= 5) {
        resetMissionTour();
      }
      setLoadingMapHunt(true);
      try {
        const effectiveRegion = regionOverride ?? selectedRegion;
        const nextHunt = await startMapHunt(
          effectiveRegion === 'all' ? null : effectiveRegion
        );
        if (epoch !== modeEpochRef.current) return;
        setMapHuntState(nextHunt);
        setConnectionStatus(getConnectionStatus());
        refreshAiOpsAll();
      } catch {
        if (epoch !== modeEpochRef.current) return;
        showToast('Bağlantı yenilendi, lütfen tekrar dene!');
      } finally {
        if (epoch === modeEpochRef.current) {
          setLoadingMapHunt(false);
        }
      }
    },
    [selectedRegion, refreshAiOpsAll, resetMissionTour, showToast]
  );

  const handleStartNewRoute = useCallback(
    async (difficultyOverride?: RouteDifficulty) => {
      const epoch = ++modeEpochRef.current;
      const diff = difficultyOverride ?? routeDifficulty;
      setLoadingRoute(true);
      setRouteHint(null);
      try {
        const nextRoute = await startRoute(diff);
        if (epoch !== modeEpochRef.current) return;
        setRouteState(nextRoute);
        setSelectedPlate(nextRoute.start_plate);
        setConnectionStatus(getConnectionStatus());
        refreshAiOpsAll();
      } catch {
        if (epoch !== modeEpochRef.current) return;
        showToast('Bağlantı yenilendi, lütfen tekrar dene!');
      } finally {
        if (epoch === modeEpochRef.current) {
          setLoadingRoute(false);
        }
      }
    },
    [routeDifficulty, refreshAiOpsAll, showToast]
  );

  const handleChangeRouteDifficulty = (nextDiff: RouteDifficulty) => {
    sound.playPop();
    setRouteDifficulty(nextDiff);
    void handleStartNewRoute(nextDiff);
  };

  const clearPendingLoaders = useCallback(() => {
    setLoadingQuestion(false);
    setLoadingAnswer(false);
    setLoadingHint(false);
    setLoadingMapHunt(false);
    setLoadingMapHuntGuess(false);
    setLoadingRoute(false);
    setLoadingRouteStep(false);
    setLoadingRouteHint(false);
  }, []);

  const handleModeChange = useCallback(
    (nextMode: GameMode) => {
      modeEpochRef.current += 1;
      clearPendingLoaders();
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
    },
    [
      clearPendingLoaders,
      mapHuntState,
      routeState,
      routeDifficulty,
      handleStartNewMapHunt,
      handleStartNewRoute,
      loadNextQuestion,
    ]
  );

  const handleSelectRegion = useCallback(
    (region: RegionId | 'all') => {
      sound.playPop();
      stopSpeaking();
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
    },
    [mode, mapHuntState, handleStartNewMapHunt, loadNextQuestion]
  );

  const handleSelectOption = useCallback(
    async (optionId: OptionId) => {
      if (!activeQuestion || answerResult || loadingAnswer) return;
      const epoch = modeEpochRef.current;
      setLoadingAnswer(true);
      try {
        const res = await submitQuizAnswer(activeQuestion.question_id, optionId);
        if (epoch !== modeEpochRef.current) return;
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
      } catch {
        if (epoch !== modeEpochRef.current) return;
        showToast('Bağlantı yenilendi, lütfen tekrar dene!');
      } finally {
        if (epoch === modeEpochRef.current) {
          setLoadingAnswer(false);
        }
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

  const handleMapHuntProvinceClick = useCallback(
    async (plate: number) => {
      if (!mapHuntState || mapHuntState.completed || loadingMapHuntGuess) return;
      // Ignore clicking an already-guessed province
      if (mapHuntState.guesses.some((g) => g.plate === plate)) {
        sound.playPop();
        return;
      }
      const epoch = modeEpochRef.current;
      setLoadingMapHuntGuess(true);
      try {
        const res = await submitMapHuntGuess(mapHuntState.hunt_id, plate);
        if (epoch !== modeEpochRef.current) return;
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
            if (epoch !== modeEpochRef.current) return;
            applyProfileUpdate(refreshed);
          }
          if (res.newly_unlocked_badges.length > 0) {
            sound.playBadge();
            showToast(`Yeni Rozet Açıldı: ${res.newly_unlocked_badges.join(', ')}!`);
          }
        }
      } catch {
        if (epoch !== modeEpochRef.current) return;
        showToast('Bağlantı yenilendi, lütfen tekrar dene!');
      } finally {
        if (epoch === modeEpochRef.current) {
          setLoadingMapHuntGuess(false);
        }
      }
    },
    [
      mapHuntState,
      loadingMapHuntGuess,
      refreshAiOpsAll,
      advanceMissionStep,
      applyProfileUpdate,
      showToast,
    ]
  );

  const handlePracticeMistake = () => {
    const plates = profile.review_plates ?? [];
    if (plates.length === 0) return;
    sound.playPop();
    stopSpeaking();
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

  const handleRouteProvinceClick = useCallback(
    async (plate: number) => {
      if (!routeState || routeState.completed || loadingRouteStep) return;
      const epoch = modeEpochRef.current;
      setLoadingRouteStep(true);
      try {
        const updated = await stepRoute(routeState.route_id, plate);
        if (epoch !== modeEpochRef.current) return;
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
              if (epoch !== modeEpochRef.current) return;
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
      } catch {
        if (epoch !== modeEpochRef.current) return;
        showToast('Bağlantı yenilendi, lütfen tekrar dene!');
      } finally {
        if (epoch === modeEpochRef.current) {
          setLoadingRouteStep(false);
        }
      }
    },
    [routeState, loadingRouteStep, applyProfileUpdate, refreshAiOpsAll, showToast]
  );

  const handleRequestRouteHint = async () => {
    if (!routeState || routeState.completed || loadingRouteHint) return;
    const epoch = modeEpochRef.current;
    setLoadingRouteHint(true);
    try {
      const hint = await getRouteHint(routeState.route_id);
      if (epoch !== modeEpochRef.current) return;
      sound.playHint();
      setRouteHint(hint);
      refreshAiOpsAll();
    } catch {
      if (epoch !== modeEpochRef.current) return;
      showToast('Bağlantı yenilendi, lütfen tekrar dene!');
    } finally {
      if (epoch === modeEpochRef.current) {
        setLoadingRouteHint(false);
      }
    }
  };

  const exploreProvinceAndSelect = useCallback(
    async (plate: number) => {
      const reqId = ++exploreReqRef.current;
      const epoch = modeEpochRef.current;
      sound.playPop();
      setSelectedPlate(plate);
      try {
        const res = await exploreProvince(plate);
        if (reqId !== exploreReqRef.current || epoch !== modeEpochRef.current) return;
        applyProfileUpdate(res.profile);
        setLastExploreBonus(res.stars_earned);
        setConnectionStatus(getConnectionStatus());
        if (res.newly_unlocked_badges.length > 0) {
          sound.playBadge();
          showToast(`Yeni Rozet / Damga Açıldı: ${res.newly_unlocked_badges.join(', ')}!`);
          void confetti({ particleCount: 80, spread: 80, origin: { y: 0.6 } });
        }
      } catch {
        if (reqId !== exploreReqRef.current || epoch !== modeEpochRef.current) return;
        showToast('Bağlantı yenilendi, lütfen tekrar dene!');
      }
    },
    [applyProfileUpdate, showToast]
  );

  const handleSelectProvinceFromStamp = useCallback(
    async (plate: number) => {
      modeEpochRef.current += 1;
      clearPendingLoaders();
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
    [clearPendingLoaders, exploreProvinceAndSelect]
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
    modeEpochRef.current += 1;
    clearPendingLoaders();
    markOnboarded();
    setAvatarEmoji(chosenAvatar);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(AVATAR_STORAGE_KEY, chosenAvatar);
      } catch {
        // Ignore storage errors
      }
    }
    try {
      const updatedProfile = await saveStudentSession(chosenNickname, profile.classroom_code);
      setProfile(updatedProfile);
    } catch {
      showToast('Bağlantı yenilendi, lütfen tekrar dene!');
    }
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

  const handleProvinceClick = useCallback(
    async (plate: number) => {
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
    },
    [
      mode,
      activeQuestion,
      answerResult,
      provinceByPlate,
      handleRouteProvinceClick,
      handleMapHuntProvinceClick,
      exploreProvinceAndSelect,
      handleSelectOption,
      loadNextQuestion,
    ]
  );

  const handleMapProvinceClick = useCallback(
    (plate: number) => {
      void handleProvinceClick(plate);
    },
    [handleProvinceClick]
  );

  const handleRequestHint = async () => {
    if (!activeQuestion || answerResult || loadingHint) return;
    const nextTier = (hints.length + 1) as 1 | 2 | 3;
    if (nextTier > 3) return;
    const epoch = modeEpochRef.current;
    setLoadingHint(true);
    try {
      const hint = await requestSocraticHint(activeQuestion.question_id, nextTier);
      if (epoch !== modeEpochRef.current) return;
      sound.playHint();
      setHints((prev) => [...prev, hint]);
      refreshAiOpsAll();
    } catch {
      if (epoch !== modeEpochRef.current) return;
      showToast('Bağlantı yenilendi, lütfen tekrar dene!');
    } finally {
      if (epoch === modeEpochRef.current) {
        setLoadingHint(false);
      }
    }
  };

  const handleStartQuizForProvince = (plate: number) => {
    modeEpochRef.current += 1;
    sound.playPop();
    stopSpeaking();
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
    try {
      const updatedProfile = await saveStudentSession(nickname, classroomCode);
      setProfile(updatedProfile);
      sound.playPop();
      showToast(
        classroomCode
          ? `Hoş geldin ${updatedProfile.nickname}! (${classroomCode} sınıfına bağlandın)`
          : `Hoş geldin ${updatedProfile.nickname}!`
      );
    } catch {
      showToast('Bağlantı yenilendi, lütfen tekrar dene!');
    }
  };

  const handleToggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      sound.setEnabled(next);
      if (next) {
        sound.playPop();
      } else {
        stopSpeaking();
      }
      return next;
    });
  }, []);

  const handleChangeMapLayer = useCallback((nextLayer: MapLayerMode) => {
    sound.playPop();
    setMapLayer(nextLayer);
  }, []);

  const handleResetSession = async () => {
    modeEpochRef.current += 1;
    exploreReqRef.current += 1;
    clearPendingLoaders();
    stopSpeaking();
    try {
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
      resetMissionTour();
      setLastExploreBonus(0);
      setSelectedRegion('all');
      setMode('explore');
      if (aiOpsOpenRef.current) {
        await Promise.all([refreshTelemetry(), refreshLLMOps(), refreshObservability()]);
      }
    } catch {
      showToast('Bağlantı yenilendi, lütfen tekrar dene!');
    }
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

  const handleOpenA11yMenu = useCallback(() => {
    sound.playPop();
    setA11yMenuOpen(true);
  }, []);

  const handleOpenAiOps = useCallback(() => {
    aiOpsOpenRef.current = true;
    setAiOpsOpen(true);
    refreshAiOpsAll(true);
    void refreshQualityReport(false);
  }, [refreshAiOpsAll, refreshQualityReport]);

  const handleOpenBadgeModal = useCallback(() => {
    sound.playPop();
    setBadgeModalOpen(true);
  }, []);

  const handleOpenCertificate = useCallback(() => {
    sound.playPop();
    setCertificateOpen(true);
  }, []);

  const handleOpenOnboarding = useCallback(() => {
    sound.playPop();
    setOnboardingOpen(true);
  }, []);

  const handleStoryGenerated = useCallback(() => {
    refreshAiOpsAll();
  }, [refreshAiOpsAll]);

  const panelFallback = (
    <aside className="atlas-card rounded-3xl p-6 flex flex-col items-center justify-center text-center gap-3 min-h-[420px]">
      <Loader2 className="w-7 h-7 animate-spin text-amber-500" />
      <span className="text-sm font-extrabold text-slate-600">Panel hazırlanıyor...</span>
    </aside>
  );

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
        onOpenA11yMenu={handleOpenA11yMenu}
        onOpenAiOps={handleOpenAiOps}
        onOpenBadgeModal={handleOpenBadgeModal}
        onOpenCertificate={handleOpenCertificate}
        connectionStatus={connectionStatus}
        avatarEmoji={avatarEmoji}
        onOpenOnboarding={handleOpenOnboarding}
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
              onProvinceClick={handleMapProvinceClick}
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
                onSelectProvince={handleMapProvinceClick}
                onStartQuizForProvince={handleStartQuizForProvince}
                onRandomExplore={handleRandomExplore}
                onStoryGenerated={handleStoryGenerated}
              />
            ) : (
              <Suspense fallback={panelFallback}>
                {mode === 'map_hunt' ? (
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
                    onAiOpsRefresh={handleStoryGenerated}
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
              </Suspense>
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
          onOpenCertificate={handleOpenCertificate}
          onSelectProvinceFromStamp={handleSelectProvinceFromStamp}
        />
      </main>

      {/* v1.2.0: BBC Bitesize First-5-Seconds Onboarding Modal */}
      {onboardingOpen && (
        <Suspense fallback={null}>
          <OnboardingModal
            open={onboardingOpen}
            initialAvatar={avatarEmoji}
            initialNickname={profile.nickname}
            onComplete={handleOnboardingComplete}
            onSkip={handleOnboardingSkip}
          />
        </Suspense>
      )}

      {/* v1.1.0: Zero-PII Printable / Downloadable Explorer Certificate Modal */}
      {certificateOpen && (
        <Suspense fallback={null}>
          <CertificateModal
            open={certificateOpen}
            onClose={() => setCertificateOpen(false)}
            profile={profile}
          />
        </Suspense>
      )}

      {/* Faz 4: WCAG 2.1 AA+ Accessibility Quick-Menu Modal */}
      {a11yMenuOpen && (
        <Suspense fallback={null}>
          <AccessibilityMenu
            open={a11yMenuOpen}
            onClose={() => setA11yMenuOpen(false)}
            settings={a11y}
            onChange={setA11y}
          />
        </Suspense>
      )}

      {/* Anonymous Explorer Nickname & Classroom Code Modal */}
      {badgeModalOpen && (
        <Suspense fallback={null}>
          <StudentBadgeModal
            open={badgeModalOpen}
            onClose={() => setBadgeModalOpen(false)}
            currentNickname={profile.nickname}
            currentClassroomCode={profile.classroom_code}
            onSave={handleSaveStudentBadge}
          />
        </Suspense>
      )}

      {/* Teacher & Operational AI Telemetry Drawer */}
      {aiOpsOpen && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}
    </div>
  );
};

export default App;
