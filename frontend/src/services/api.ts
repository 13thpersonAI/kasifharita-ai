import rawPhysicalLayers from '../../../data/turkey_physical_layers.json';
import {
  type AnswerResult,
  type AskOwlResponse,
  type AskOwlTopic,
  type ClassroomAnalytics,
  type ClassroomRegionHeatmapItem,
  type ClimateZoneFeature,
  type ConnectionStatus,
  type DailyQuestProgress,
  type ElevationPaletteEntry,
  type ExploreResult,
  type HardestProvinceItem,
  type HintResponse,
  type LakeFeature,
  type LLMOpsStatus,
  type MapHuntGuess,
  type MapHuntGuessResponse,
  type MapHuntState,
  type MapHuntWarmth,
  type MicroStoryResponse,
  type MountainFeature,
  type ObservabilityStatus,
  type OptionId,
  type PhysicalLayersData,
  type PromptABMode,
  type PromptVariantStats,
  type ProvinceRecord,
  type QualityReport,
  type QuestionItem,
  type QuizMode,
  type RegionBadgeStatus,
  type RegionId,
  REGION_MAP,
  REGIONS,
  type RiverFeature,
  type RouteDifficulty,
  type RouteHint,
  type RouteState,
  type SLOAlertItem,
  type StudentProfile,
  type TelemetrySnapshot,
  type ThematicBadgeProgress,
  type ThematicBadgeSummaryItem,
  type TopExplorerItem,
  normalizeRegionId,
} from '../types/game';
import { localEngine } from './localEngine';

function resolveApiBaseUrl(): string {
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

const API_BASE_URL = resolveApiBaseUrl();

const IDENTITY_STORAGE_KEY = 'kasifharita_identity_v2';

export interface StoredIdentity {
  student_id: string;
  nickname: string;
  classroom_code: string | null;
}

function generateAnonymousId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const rand = Math.random().toString(16).slice(2, 10);
  const ts = Date.now().toString(16);
  return `kasif-${ts}-${rand}`;
}

function loadIdentity(): StoredIdentity {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(IDENTITY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredIdentity>;
        if (typeof parsed.student_id === 'string' && parsed.student_id.trim()) {
          return {
            student_id: parsed.student_id.trim(),
            nickname:
              typeof parsed.nickname === 'string' && parsed.nickname.trim()
                ? parsed.nickname.trim()
                : 'Minik Kaşif',
            classroom_code:
              typeof parsed.classroom_code === 'string' && parsed.classroom_code.trim()
                ? parsed.classroom_code.trim().toUpperCase()
                : null,
          };
        }
      }
    } catch {
      // Fallback to new anonymous identity
    }
  }
  const created: StoredIdentity = {
    student_id: generateAnonymousId(),
    nickname: 'Minik Kaşif',
    classroom_code: null,
  };
  persistIdentity(created);
  return created;
}

function persistIdentity(identity: StoredIdentity): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(IDENTITY_STORAGE_KEY, JSON.stringify(identity));
  } catch {
    // Ignore storage errors
  }
}

let currentIdentity: StoredIdentity = loadIdentity();
// Keep offline engine synced with stored nickname/classroom on load
localEngine.saveSession(
  currentIdentity.nickname,
  currentIdentity.classroom_code,
  currentIdentity.student_id
);

export function getStoredIdentity(): StoredIdentity {
  return { ...currentIdentity };
}

let connectionState: ConnectionStatus = {
  mode: 'offline',
  provider: 'deterministic',
  prompt_version: 'v1',
  backend_url: API_BASE_URL,
};

async function fetchJson<T>(path: string, init?: RequestInit, timeoutMs = 4500): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

function normalizeProvince(raw: Record<string, unknown>): ProvinceRecord {
  const regionId = normalizeRegionId(String(raw.region_id ?? 'ic-anadolu'));
  const regionMeta = REGION_MAP[regionId];
  const plate = Number(raw.plate ?? 1);
  const features = (raw.features as Record<string, unknown> | undefined) ?? {};
  return {
    plate,
    plate_code: String(raw.plate_code || String(plate).padStart(2, '0')),
    name: String(raw.name ?? ''),
    region_id: regionId,
    region_name: String(raw.region_name || regionMeta.name),
    difficulty_tier: (Number(raw.difficulty_tier) === 2 || Number(raw.difficulty_tier) === 3
      ? Number(raw.difficulty_tier)
      : 1) as 1 | 2 | 3,
    short_intro: String(raw.short_intro ?? raw.summary ?? ''),
    geographical: (raw.geographical as string[]) ?? (features.geographical as string[]) ?? [],
    historical: (raw.historical as string[]) ?? (features.historical as string[]) ?? [],
    regional: (raw.regional as string[]) ?? (features.regional as string[]) ?? [],
    fun_fact: String(raw.fun_fact ?? ''),
    hints: (raw.hints as string[]) ?? [],
    meb_outcomes: (raw.meb_outcomes as string[]) ?? ['MEB-2018-SB.4.3.1'],
  };
}

function normalizeRegionMastery(raw?: Record<string, number>): Record<RegionId, number> {
  const result = REGIONS.reduce(
    (acc, r) => {
      acc[r.id] = 0.25;
      return acc;
    },
    {} as Record<RegionId, number>
  );
  if (!raw) return result;
  for (const [k, v] of Object.entries(raw)) {
    result[normalizeRegionId(k)] = Number(v);
  }
  return result;
}

const BADGE_ICON_TO_EMOJI: Record<string, string> = {
  landmark: '🏛️',
  utensils: '🍽️',
  mountain: '🏔️',
  compass: '🧭',
  'milli-mucadele': '🏛️',
  'lezzet-kasifi': '🍽️',
  'dogal-miras': '🏔️',
  'rota-ustasi': '🧭',
};

function resolveBadgeEmoji(rawEmoji: unknown, rawIcon: unknown, badgeId: string): string {
  const candidate = String(rawEmoji ?? rawIcon ?? '').trim();
  const key = candidate.toLowerCase();
  if (key && BADGE_ICON_TO_EMOJI[key]) return BADGE_ICON_TO_EMOJI[key];
  if (candidate && !/^[a-z0-9_-]+$/i.test(candidate)) return candidate;
  return BADGE_ICON_TO_EMOJI[badgeId.toLowerCase()] ?? '🏅';
}

function normalizeThematicBadges(raw?: unknown): ThematicBadgeProgress[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return localEngine.getProfile(currentIdentity.student_id).thematic_badges;
  }
  return raw.map((item) => {
    const b = item as Record<string, unknown>;
    const id = String(b.id ?? b.badge_id ?? '');
    const current = Number(b.current ?? b.progress ?? 0);
    const target = Math.max(1, Number(b.target ?? b.required ?? 4));
    return {
      id,
      title: String(b.title ?? b.name ?? ''),
      description: String(b.description ?? ''),
      emoji: resolveBadgeEmoji(b.emoji, b.icon, id),
      current,
      target,
      unlocked: Boolean(b.unlocked ?? current >= target),
      required_plates: Array.isArray(b.required_plates)
        ? (b.required_plates as number[]).map(Number)
        : undefined,
      completed_plates: Array.isArray(b.completed_plates)
        ? (b.completed_plates as number[]).map(Number)
        : undefined,
    };
  });
}

const DAILY_QUEST_UI_FALLBACKS: Record<string, { emoji: string; description: string }> = {
  explore: {
    emoji: '🗺️',
    description: 'Bugün haritada yeni iller keşfederek bilgi kartlarını incele!',
  },
  quiz: {
    emoji: '⭐',
    description: 'Bugün test modlarında soruları doğru yanıtlayarak yıldız topla!',
  },
  route: {
    emoji: '🧭',
    description: 'Komşu İl Rotası modunda başlangıçtan hedef ile ulaş!',
  },
};

function inferDailyQuestMeta(id: string, title: string): { emoji: string; description: string } {
  const hay = `${id} ${title}`.toLowerCase();
  if (hay.includes('rota') || hay.includes('route')) return DAILY_QUEST_UI_FALLBACKS.route;
  if (hay.includes('soru') || hay.includes('quiz') || hay.includes('cevap')) {
    return DAILY_QUEST_UI_FALLBACKS.quiz;
  }
  return DAILY_QUEST_UI_FALLBACKS.explore;
}

function normalizeDailyQuests(raw?: unknown): DailyQuestProgress[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return localEngine.getProfile(currentIdentity.student_id).daily_quests;
  }
  return raw.map((item) => {
    const q = item as Record<string, unknown>;
    const id = String(q.id ?? q.quest_id ?? '');
    const title = String(q.title ?? q.name ?? '');
    const fallback = inferDailyQuestMeta(id, title);
    const current = Number(q.current ?? q.progress ?? 0);
    const target = Math.max(1, Number(q.target ?? 1));
    return {
      id,
      title,
      description: q.description ? String(q.description) : fallback.description,
      emoji: q.emoji ? String(q.emoji) : fallback.emoji,
      current,
      target,
      completed: Boolean(q.completed ?? current >= target),
      reward_stars: Number(q.reward_stars ?? q.stars_reward ?? 15),
      quest_date: q.quest_date ? String(q.quest_date) : undefined,
    };
  });
}

function normalizeProfile(raw: Record<string, unknown>): StudentProfile {
  const regionMastery = normalizeRegionMastery(raw.region_mastery as Record<string, number>);
  const rawBadges = (raw.badges as Record<string, unknown>[] | undefined) ?? [];
  const badges: RegionBadgeStatus[] = rawBadges.map((b) => {
    const rid = normalizeRegionId(String(b.region_id));
    return {
      region_id: rid,
      region_name: String(b.region_name || REGION_MAP[rid].name),
      badge_name: String(b.badge_name || REGION_MAP[rid].badgeTitle),
      unlocked: Boolean(b.unlocked),
      mastery: Number(b.mastery ?? regionMastery[rid] ?? 0.25),
      correct_count: Number(b.correct_count ?? 0),
      explored_count: Number(b.explored_count ?? 0),
      total_provinces: Number(b.total_provinces ?? REGION_MAP[rid].provinceCount),
    };
  });

  const recRegion = normalizeRegionId(String(raw.recommended_region ?? 'marmara'));
  const nickname =
    typeof raw.nickname === 'string' && raw.nickname.trim()
      ? raw.nickname.trim()
      : currentIdentity.nickname;
  const classroomCode =
    typeof raw.classroom_code === 'string' && raw.classroom_code.trim()
      ? raw.classroom_code.trim().toUpperCase()
      : raw.classroom_code === null
        ? null
        : currentIdentity.classroom_code;

  return {
    student_id: String(raw.student_id ?? currentIdentity.student_id),
    nickname,
    classroom_code: classroomCode,
    stars: Number(raw.stars ?? 0),
    streak: Number(raw.streak ?? 0),
    best_streak: Number(raw.best_streak ?? 0),
    streak_shields:
      raw.streak_shields !== undefined && raw.streak_shields !== null
        ? Number(raw.streak_shields)
        : 1,
    review_plates: Array.isArray(raw.review_plates)
      ? (raw.review_plates as unknown[]).map(Number)
      : [],
    explorer_rank: String(raw.explorer_rank ?? raw.rank ?? 'Minik Gezgin'),
    explored_plates: ((raw.explored_plates as number[]) ?? []).map(Number),
    answered_count: Number(raw.answered_count ?? raw.total_answered ?? 0),
    correct_count: Number(raw.correct_count ?? raw.total_correct ?? 0),
    routes_completed: Number(raw.routes_completed ?? 0),
    region_mastery: regionMastery,
    badges,
    unlocked_badges:
      (raw.unlocked_badges as string[]) ?? badges.filter((b) => b.unlocked).map((b) => b.badge_name),
    thematic_badges: normalizeThematicBadges(raw.thematic_badges),
    daily_quests: normalizeDailyQuests(raw.daily_quests),
    recommended_region: recRegion,
    recommended_region_name: String(raw.recommended_region_name || REGION_MAP[recRegion].name),
  };
}

function normalizeRouteState(raw: Record<string, unknown>, fallbackDifficulty: RouteDifficulty): RouteState {
  const startPlate = Number(raw.start_plate ?? 6);
  const targetPlate = Number(raw.target_plate ?? 7);
  const currentPlate = Number(raw.current_plate ?? startPlate);
  const visitedPlates = Array.isArray(raw.visited_plates)
    ? (raw.visited_plates as number[]).map(Number)
    : [startPlate];
  const visitedNames = Array.isArray(raw.visited_names)
    ? (raw.visited_names as string[]).map(String)
    : visitedPlates.map((p) => localEngine.getProvince(p)?.name ?? String(p));

  const diffRaw = String(raw.difficulty ?? fallbackDifficulty).toLowerCase();
  const difficulty: RouteDifficulty =
    diffRaw === 'hard' || diffRaw === 'medium' || diffRaw === 'easy' ? diffRaw : fallbackDifficulty;

  return {
    route_id: String(raw.route_id ?? ''),
    student_id: raw.student_id ? String(raw.student_id) : currentIdentity.student_id,
    difficulty,
    start_plate: startPlate,
    start_name: String(raw.start_name ?? localEngine.getProvince(startPlate)?.name ?? ''),
    target_plate: targetPlate,
    target_name: String(raw.target_name ?? localEngine.getProvince(targetPlate)?.name ?? ''),
    current_plate: currentPlate,
    current_name: String(raw.current_name ?? localEngine.getProvince(currentPlate)?.name ?? ''),
    visited_plates: visitedPlates,
    visited_names: visitedNames,
    optimal_steps: Number(raw.optimal_hops ?? raw.optimal_steps ?? raw.shortest_path_length ?? 2),
    steps_taken: Number(raw.steps_taken ?? Math.max(0, visitedPlates.length - 1)),
    valid_neighbors: Array.isArray(raw.valid_neighbors)
      ? (raw.valid_neighbors as number[]).map(Number)
      : localEngine.getNeighbors(currentPlate),
    completed: Boolean(raw.completed ?? raw.is_completed ?? currentPlate === targetPlate),
    stars_earned: Number(raw.points_earned ?? raw.stars_earned ?? 0),
    feedback_message: String(raw.feedback_message ?? raw.message ?? ''),
    last_step_valid:
      raw.is_valid_step !== undefined && raw.is_valid_step !== null
        ? Boolean(raw.is_valid_step)
        : raw.last_step_valid !== undefined && raw.last_step_valid !== null
          ? Boolean(raw.last_step_valid)
          : raw.valid_move !== undefined && raw.valid_move !== null
            ? Boolean(raw.valid_move)
            : null,
    newly_unlocked_badges: Array.isArray(raw.newly_unlocked_badges)
      ? (raw.newly_unlocked_badges as string[]).map(String)
      : [],
    profile: raw.profile ? normalizeProfile(raw.profile as Record<string, unknown>) : undefined,
    meb_outcome: String(raw.meb_outcome ?? 'SB.4.3.1'),
  };
}

function normalizeClassroomAnalytics(raw: Record<string, unknown>, fallbackCode: string): ClassroomAnalytics {
  const rawHeatmap = (raw.region_heatmap as Record<string, unknown>[] | undefined) ?? [];
  const regionHeatmap: ClassroomRegionHeatmapItem[] =
    rawHeatmap.length > 0
      ? rawHeatmap.map((item) => {
          const rid = normalizeRegionId(String(item.region_id));
          return {
            region_id: rid,
            region_name: String(item.region_name || REGION_MAP[rid].name),
            avg_mastery: Number(item.avg_mastery ?? item.mastery ?? 0),
            attempts: Number(item.total_attempts ?? item.attempts ?? 0),
            correct: Number(item.total_correct ?? item.correct ?? item.correct_count ?? 0),
            accuracy: Number(item.accuracy ?? 0),
          };
        })
      : REGIONS.map((r) => ({
          region_id: r.id,
          region_name: r.name,
          avg_mastery: 0,
          attempts: 0,
          correct: 0,
          accuracy: 0,
        }));

  const rawHardest = (raw.hardest_provinces as Record<string, unknown>[] | undefined) ?? [];
  const hardestProvinces: HardestProvinceItem[] = rawHardest.map((item) => {
    const plate = Number(item.plate ?? 1);
    const prov = localEngine.getProvince(plate);
    const rid = normalizeRegionId(String(item.region_id ?? prov?.region_id ?? 'ic-anadolu'));
    const attempts = Number(item.attempts ?? item.total_attempts ?? 0);
    const correct =
      item.correct !== undefined ? Number(item.correct) : undefined;
    const wrong =
      item.wrong_count !== undefined
        ? Number(item.wrong_count)
        : item.incorrect_count !== undefined
          ? Number(item.incorrect_count)
          : correct !== undefined
            ? Math.max(0, attempts - correct)
            : 0;
    const accuracyVal =
      item.accuracy !== undefined
        ? Number(item.accuracy)
        : attempts > 0
          ? (attempts - wrong) / attempts
          : 0;
    return {
      plate,
      province_name: String(item.province_name ?? item.name ?? prov?.name ?? `İl ${plate}`),
      region_id: rid,
      region_name: String(item.region_name || REGION_MAP[rid].name),
      attempts,
      wrong_count: wrong,
      error_rate: Number(
        item.error_rate ?? (attempts > 0 ? Math.max(0, 1 - accuracyVal) : 0)
      ),
    };
  });

  const rawTop = (raw.top_explorers as Record<string, unknown>[] | undefined) ?? [];
  const topExplorers: TopExplorerItem[] = rawTop.map((item) => ({
    student_id: String(item.student_id ?? ''),
    nickname: String(item.nickname ?? 'Minik Kaşif'),
    classroom_code: item.classroom_code ? String(item.classroom_code) : null,
    stars: Number(item.stars ?? 0),
    explorer_rank: String(item.explorer_rank ?? item.rank ?? 'Minik Gezgin'),
    explored_count: Number(item.explored_count ?? 0),
    answered_count: Number(item.answered_count ?? item.total_answered ?? 0),
    correct_count: Number(item.correct_count ?? item.total_correct ?? 0),
    accuracy: Number(item.accuracy ?? 0),
    routes_completed: Number(item.routes_completed ?? 0),
  }));

  const rawSummary = (raw.thematic_badge_summary as Record<string, unknown>[] | undefined) ?? [];
  const thematicBadgeSummary: ThematicBadgeSummaryItem[] = rawSummary.map((item) => {
    const id = String(item.id ?? item.badge_id ?? '');
    return {
      id,
      title: String(item.title ?? item.name ?? ''),
      emoji: resolveBadgeEmoji(item.emoji, item.icon, id),
      unlocked_count: Number(item.unlocked_count ?? 0),
      total_students: Number(item.total_students ?? raw.student_count ?? 0),
    };
  });

  return {
    classroom_code: String(raw.classroom_code ?? fallbackCode),
    generated_at: String(raw.generated_at ?? new Date().toISOString()),
    student_count: Number(raw.student_count ?? raw.total_students ?? topExplorers.length),
    total_questions: Number(
      raw.total_questions_answered ?? raw.total_questions ?? raw.total_answered ?? 0
    ),
    avg_accuracy: Number(raw.avg_accuracy ?? raw.average_accuracy ?? 0),
    total_routes_completed: Number(raw.total_routes_completed ?? raw.routes_completed ?? 0),
    region_heatmap: regionHeatmap,
    hardest_provinces: hardestProvinces,
    top_explorers: topExplorers,
    thematic_badge_summary: thematicBadgeSummary,
  };
}

export function getConnectionStatus(): ConnectionStatus {
  return { ...connectionState };
}

export async function initializeBackend(): Promise<ConnectionStatus> {
  try {
    const health = await fetchJson<{
      status: string;
      ai_provider?: string;
      prompt_version?: string;
    }>('/health', { method: 'GET' }, 2200);

    if (health.status === 'ok') {
      connectionState = {
        mode: 'live',
        provider: health.ai_provider || 'deterministic',
        prompt_version: health.prompt_version || 'v1',
        backend_url: API_BASE_URL,
      };
      // Sync anonymous session with backend silently
      try {
        await fetchJson('/student/session', {
          method: 'POST',
          body: JSON.stringify({
            student_id: currentIdentity.student_id,
            nickname: currentIdentity.nickname,
            classroom_code: currentIdentity.classroom_code,
          }),
        });
      } catch {
        // Older v0.1 backend without /student/session is still supported
      }
      return getConnectionStatus();
    }
  } catch {
    // Graceful offline fallback
  }

  connectionState = {
    mode: 'offline',
    provider: 'deterministic',
    prompt_version: 'v1',
    backend_url: API_BASE_URL,
  };
  return getConnectionStatus();
}

export async function saveStudentSession(
  nickname: string,
  classroomCode: string | null
): Promise<StudentProfile> {
  const cleanNickname = nickname.trim().slice(0, 32) || 'Minik Kaşif';
  const cleanCode = classroomCode ? classroomCode.trim().toUpperCase().slice(0, 20) || null : null;

  currentIdentity = {
    ...currentIdentity,
    nickname: cleanNickname,
    classroom_code: cleanCode,
  };
  persistIdentity(currentIdentity);
  localEngine.saveSession(cleanNickname, cleanCode, currentIdentity.student_id);

  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<Record<string, unknown>>('/student/session', {
        method: 'POST',
        body: JSON.stringify({
          student_id: currentIdentity.student_id,
          nickname: cleanNickname,
          classroom_code: cleanCode,
        }),
      });
      return normalizeProfile((data.profile as Record<string, unknown> | undefined) ?? data);
    } catch {
      // Keep local update if backend does not expose session endpoint yet
    }
  }

  return localEngine.getProfile(currentIdentity.student_id);
}

export async function fetchProvinces(): Promise<ProvinceRecord[]> {
  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<{ provinces: Record<string, unknown>[] }>('/provinces');
      if (Array.isArray(data.provinces) && data.provinces.length > 0) {
        return data.provinces.map(normalizeProvince);
      }
    } catch {
      connectionState = { ...connectionState, mode: 'offline' };
    }
  }
  return localEngine.getProvinces();
}

export async function fetchStudentProfile(): Promise<StudentProfile> {
  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<Record<string, unknown>>(
        `/student/${encodeURIComponent(currentIdentity.student_id)}/profile`
      );
      return normalizeProfile(data);
    } catch {
      connectionState = { ...connectionState, mode: 'offline' };
    }
  }
  return localEngine.getProfile(currentIdentity.student_id);
}

export async function exploreProvince(plate: number): Promise<ExploreResult> {
  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<Record<string, unknown>>(
        `/student/${encodeURIComponent(currentIdentity.student_id)}/explore/${plate}`,
        { method: 'POST' }
      );
      const profile = normalizeProfile(data.profile as Record<string, unknown>);
      return {
        plate: Number(data.plate ?? plate),
        province: normalizeProvince(data.province as Record<string, unknown>),
        already_explored: Boolean(data.already_explored),
        stars_earned: Number(data.stars_earned ?? 0),
        total_stars: Number(data.total_stars ?? profile.stars),
        explored_plates: profile.explored_plates,
        explorer_rank: profile.explorer_rank,
        newly_unlocked_badges: (data.newly_unlocked_badges as string[]) ?? [],
        message: String(data.message ?? ''),
        profile,
      };
    } catch {
      connectionState = { ...connectionState, mode: 'offline' };
    }
  }
  return localEngine.exploreProvince(plate, currentIdentity.student_id);
}

export async function requestNextQuestion(params: {
  mode: QuizMode;
  plate?: number | null;
  regionId?: RegionId | null;
}): Promise<QuestionItem> {
  if (connectionState.mode === 'live') {
    try {
      const payload: Record<string, unknown> = {
        student_id: currentIdentity.student_id,
        mode: params.mode,
      };
      if (params.plate) payload.plate = params.plate;
      if (params.regionId) payload.region_id = params.regionId;

      const data = await fetchJson<Record<string, unknown>>('/game/next-question', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const rid = normalizeRegionId(String(data.region_id ?? 'ic-anadolu'));
      const aiMeta = (data.ai_metadata as Record<string, unknown> | undefined) ?? {};
      const rawCitations = data.source_citations ?? aiMeta.source_citations;
      return {
        question_id: String(data.question_id),
        mode: data.mode as QuestionItem['mode'],
        requested_mode: (data.requested_mode as QuizMode) ?? params.mode,
        plate: Number(data.plate),
        province_name: data.province_name ? String(data.province_name) : null,
        region_id: rid,
        region_name: String(data.region_name || REGION_MAP[rid].name),
        difficulty_tier: Number(data.difficulty_tier ?? 1),
        prompt: String(data.prompt),
        options: (data.options as QuestionItem['options']) ?? [],
        target_mastery: data.target_mastery !== undefined ? Number(data.target_mastery) : undefined,
        meb_outcomes: (data.meb_outcomes as string[]) ?? [],
        meb_outcome: String(data.meb_outcome ?? 'MEB-2018-SB.4.3.1'),
        provider: String(data.provider ?? aiMeta.provider ?? 'deterministic'),
        prompt_version: String(data.prompt_version ?? aiMeta.prompt_version ?? 'v1'),
        zpd_reason: data.zpd_reason ? String(data.zpd_reason) : null,
        cache_hit:
          data.cache_hit !== undefined
            ? Boolean(data.cache_hit)
            : aiMeta.cache_hit !== undefined
              ? Boolean(aiMeta.cache_hit)
              : undefined,
        grounding_score:
          data.grounding_score !== undefined
            ? Number(data.grounding_score)
            : aiMeta.grounding_score !== undefined
              ? Number(aiMeta.grounding_score)
              : undefined,
        source_citations: Array.isArray(rawCitations)
          ? (rawCitations as unknown[]).map(String)
          : undefined,
      };
    } catch {
      connectionState = { ...connectionState, mode: 'offline' };
    }
  }
  return localEngine.nextQuestion(params);
}

export async function submitQuizAnswer(
  questionId: string,
  selectedOptionId: OptionId
): Promise<AnswerResult> {
  if (connectionState.mode === 'live' && !questionId.startsWith('local-q-')) {
    try {
      const data = await fetchJson<Record<string, unknown>>('/game/answer', {
        method: 'POST',
        body: JSON.stringify({
          student_id: currentIdentity.student_id,
          question_id: questionId,
          selected_option_id: selectedOptionId,
        }),
      });
      const profile = normalizeProfile(data.profile as Record<string, unknown>);
      const rid = normalizeRegionId(String(data.region_id ?? 'ic-anadolu'));
      const rawCitations = data.source_citations;
      return {
        question_id: String(data.question_id),
        correct: Boolean(data.correct ?? data.is_correct),
        selected_option_id: data.selected_option_id as OptionId,
        correct_option_id: data.correct_option_id as OptionId,
        correct_option_text: String(data.correct_option_text ?? ''),
        plate: Number(data.plate),
        province_name: String(data.province_name ?? ''),
        region_id: rid,
        region_name: String(data.region_name || REGION_MAP[rid].name),
        explanation: String(data.explanation ?? ''),
        encouragement: String(data.encouragement ?? data.feedback_message ?? ''),
        stars_earned: Number(data.stars_earned ?? 0),
        total_stars: Number(data.total_stars ?? profile.stars),
        streak: Number(data.streak ?? profile.streak),
        explorer_rank: String(data.explorer_rank ?? profile.explorer_rank),
        region_mastery: normalizeRegionMastery(data.region_mastery as Record<string, number>),
        mastery_before: data.mastery_before !== undefined ? Number(data.mastery_before) : undefined,
        mastery_after: data.mastery_after !== undefined ? Number(data.mastery_after) : undefined,
        newly_unlocked_badges: (data.newly_unlocked_badges as string[]) ?? [],
        profile,
        socratic_explanation:
          typeof data.socratic_explanation === 'string' && data.socratic_explanation.trim()
            ? data.socratic_explanation.trim()
            : null,
        source_citations: Array.isArray(rawCitations)
          ? (rawCitations as unknown[]).map(String)
          : undefined,
        grounding_score:
          data.grounding_score !== undefined && data.grounding_score !== null
            ? Number(data.grounding_score)
            : undefined,
        prompt_version: data.prompt_version ? String(data.prompt_version) : undefined,
        shield_used: Boolean(data.shield_used ?? data.streak_shield_used ?? false),
      };
    } catch {
      connectionState = { ...connectionState, mode: 'offline' };
    }
  }
  return localEngine.submitAnswer(questionId, selectedOptionId, currentIdentity.student_id);
}

export async function requestSocraticHint(
  questionId: string,
  tier: 1 | 2 | 3
): Promise<HintResponse> {
  if (connectionState.mode === 'live' && !questionId.startsWith('local-q-')) {
    try {
      const data = await fetchJson<Record<string, unknown>>('/game/hint', {
        method: 'POST',
        body: JSON.stringify({
          student_id: currentIdentity.student_id,
          question_id: questionId,
          tier,
        }),
      });
      return {
        question_id: String(data.question_id),
        tier: Number(data.tier ?? tier) as 1 | 2 | 3,
        hint_level: Number(data.hint_level ?? data.tier ?? tier) as 1 | 2 | 3,
        hint_text: String(data.hint_text ?? ''),
        mascot_name: String(data.mascot_name ?? 'Kaşif Baykuş'),
        provider: String(data.provider ?? 'deterministic'),
        prompt_version: String(data.prompt_version ?? 'v1'),
        guardrail_passed: Boolean(data.guardrail_passed ?? true),
        cache_hit: data.cache_hit !== undefined ? Boolean(data.cache_hit) : undefined,
        grounding_score:
          data.grounding_score !== undefined ? Number(data.grounding_score) : undefined,
        source_citations: Array.isArray(data.source_citations)
          ? (data.source_citations as unknown[]).map(String)
          : undefined,
      };
    } catch {
      connectionState = { ...connectionState, mode: 'offline' };
    }
  }
  return localEngine.getHint(questionId, tier);
}

// ==================== FAZ 2: NEIGHBOR ROUTE API ====================

const ROUTE_DIFFICULTY_TO_INT: Record<RouteDifficulty, 1 | 2 | 3> = {
  easy: 1,
  medium: 2,
  hard: 3,
};

export async function startRoute(difficulty: RouteDifficulty = 'easy'): Promise<RouteState> {
  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<Record<string, unknown>>('/route/start', {
        method: 'POST',
        body: JSON.stringify({
          student_id: currentIdentity.student_id,
          difficulty: ROUTE_DIFFICULTY_TO_INT[difficulty],
        }),
      });
      return normalizeRouteState(data, difficulty);
    } catch {
      // Fallback seamlessly to local BFS route engine
    }
  }
  return localEngine.startRoute(difficulty, currentIdentity.student_id);
}

export async function stepRoute(routeId: string, clickedPlate: number): Promise<RouteState> {
  if (connectionState.mode === 'live' && !routeId.startsWith('local-r-')) {
    try {
      const data = await fetchJson<Record<string, unknown>>('/route/step', {
        method: 'POST',
        body: JSON.stringify({
          student_id: currentIdentity.student_id,
          route_id: routeId,
          clicked_plate: clickedPlate,
        }),
      });
      return normalizeRouteState(data, 'easy');
    } catch {
      // Fallback seamlessly if backend drops
    }
  }
  return localEngine.stepRoute(routeId, clickedPlate, currentIdentity.student_id);
}

export async function getRouteHint(routeId: string): Promise<RouteHint> {
  if (connectionState.mode === 'live' && !routeId.startsWith('local-r-')) {
    try {
      const data = await fetchJson<Record<string, unknown>>('/route/hint', {
        method: 'POST',
        body: JSON.stringify({
          student_id: currentIdentity.student_id,
          route_id: routeId,
        }),
      });
      const hintPlate = Number(
        data.hint_plate ?? data.recommended_next_plate ?? data.next_plate ?? 6
      );
      const prov = localEngine.getProvince(hintPlate);
      return {
        route_id: String(data.route_id ?? routeId),
        hint_plate: hintPlate,
        hint_province_name: String(
          data.hint_name ?? data.hint_province_name ?? data.recommended_next_name ?? prov?.name ?? ''
        ),
        hint_text: String(data.hint_text ?? data.message ?? ''),
        remaining_steps: Number(data.remaining_hops ?? data.remaining_steps ?? 1),
        mascot_name: String(data.mascot_name ?? 'Kaşif Baykuş'),
        provider: data.provider ? String(data.provider) : 'deterministic',
        prompt_version: data.prompt_version ? String(data.prompt_version) : 'v1',
      };
    } catch {
      // Fallback seamlessly
    }
  }
  return localEngine.getRouteHint(routeId);
}

// ==================== FAZ 2: CLASSROOM ANALYTICS & CSV ====================

export async function getClassroomAnalytics(classroomCode = 'ALL'): Promise<ClassroomAnalytics> {
  const cleanCode = classroomCode.trim().toUpperCase() || 'ALL';
  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<Record<string, unknown>>(
        `/teacher/classroom/${encodeURIComponent(cleanCode)}/analytics`
      );
      return normalizeClassroomAnalytics(data, cleanCode);
    } catch {
      // Fallback seamlessly to local classroom analytics
    }
  }
  return localEngine.getClassroomAnalytics(cleanCode, currentIdentity.student_id);
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildClassroomCsvContent(analytics: ClassroomAnalytics): string {
  const lines: string[] = [];
  lines.push(
    [
      'Sinif Kodu',
      'Takma Ad',
      'Kasif Rutbesi',
      'Yildiz',
      'Kesfedilen Il',
      'Toplam Soru',
      'Dogru Cevap',
      'Dogruluk (%)',
      'Tamamlanan Rota',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  for (const st of analytics.top_explorers) {
    lines.push(
      [
        st.classroom_code || analytics.classroom_code,
        st.nickname,
        st.explorer_rank,
        st.stars,
        st.explored_count,
        st.answered_count,
        st.correct_count,
        Math.round(st.accuracy * 100),
        st.routes_completed,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  lines.push('');
  lines.push(['Bolge', 'Ortalama BKT (%)', 'Soru Denemesi', 'Dogru', 'Dogruluk (%)'].join(','));
  for (const r of analytics.region_heatmap) {
    lines.push(
      [
        r.region_name,
        Math.round(r.avg_mastery * 100),
        r.attempts,
        r.correct,
        Math.round(r.accuracy * 100),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  if (analytics.hardest_provinces.length > 0) {
    lines.push('');
    lines.push(['Zorlanilan Il', 'Plaka', 'Bolge', 'Deneme', 'Yanlis', 'Hata Orani (%)'].join(','));
    for (const p of analytics.hardest_provinces) {
      lines.push(
        [
          p.province_name,
          String(p.plate).padStart(2, '0'),
          p.region_name,
          p.attempts,
          p.wrong_count,
          Math.round(p.error_rate * 100),
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
  }

  // UTF-8 BOM for seamless Turkish character support in Microsoft Excel
  return `\uFEFF${lines.join('\r\n')}`;
}

export function getClassroomCsvUrl(classroomCode = 'ALL'): string {
  const cleanCode = classroomCode.trim().toUpperCase() || 'ALL';
  if (connectionState.mode === 'live') {
    return `${API_BASE_URL}/teacher/classroom/${encodeURIComponent(cleanCode)}/export.csv`;
  }
  const analytics = localEngine.getClassroomAnalytics(cleanCode, currentIdentity.student_id);
  const csv = buildClassroomCsvContent(analytics);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  return URL.createObjectURL(blob);
}

export async function downloadClassroomCsv(
  classroomCode = 'ALL',
  cachedAnalytics?: ClassroomAnalytics | null
): Promise<void> {
  const cleanCode = classroomCode.trim().toUpperCase() || 'ALL';
  const filename = `kasifharita-sinif-raporu-${cleanCode.toLowerCase()}.csv`;

  if (connectionState.mode === 'live') {
    try {
      const res = await fetch(
        `${API_BASE_URL}/teacher/classroom/${encodeURIComponent(cleanCode)}/export.csv`
      );
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
      }
    } catch {
      // Fallback to client-side CSV generation
    }
  }

  const analytics =
    cachedAnalytics ?? localEngine.getClassroomAnalytics(cleanCode, currentIdentity.student_id);
  const csv = buildClassroomCsvContent(analytics);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function resetStudentSession(): Promise<StudentProfile> {
  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<Record<string, unknown>>(
        `/student/${encodeURIComponent(currentIdentity.student_id)}/reset`,
        { method: 'POST' }
      );
      return normalizeProfile(data);
    } catch {
      connectionState = { ...connectionState, mode: 'offline' };
    }
  }
  return localEngine.reset(currentIdentity.student_id);
}

export async function fetchAiOpsTelemetry(): Promise<TelemetrySnapshot> {
  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<TelemetrySnapshot>('/ai-ops/telemetry');
      return data;
    } catch {
      connectionState = { ...connectionState, mode: 'offline' };
    }
  }
  return localEngine.getTelemetry();
}

// ==================== FAZ 3: GROUNDED RAG MICRO-STORIES & LLMOPS ====================

function normalizePromptVariantStats(raw?: Record<string, unknown>): PromptVariantStats {
  return {
    calls: Number(raw?.calls ?? 0),
    avg_latency_ms: Number(raw?.avg_latency_ms ?? 0),
    guardrail_pass_rate: Number(raw?.guardrail_pass_rate ?? 1),
    avg_grounding_score: Number(raw?.avg_grounding_score ?? 1),
    answers_recorded: Number(raw?.answers_recorded ?? 0),
    student_accuracy: Number(raw?.student_accuracy ?? 0),
  };
}

function normalizeLLMOpsStatus(raw: Record<string, unknown>): LLMOpsStatus {
  const fallback = localEngine.getLLMOpsStatus();
  const promptAb = (raw.prompt_ab as Record<string, unknown> | undefined) ?? {};
  const rawVariants = (promptAb.variants as Record<string, Record<string, unknown>> | undefined) ?? {};
  const modeRaw = String(promptAb.mode ?? fallback.prompt_ab.mode);
  const mode: PromptABMode =
    modeRaw === 'v1' || modeRaw === 'v2' || modeRaw === 'ab_test' ? modeRaw : 'ab_test';

  const variants: Record<string, PromptVariantStats> = {};
  const versionKeys = new Set(['v1', 'v2', ...Object.keys(rawVariants)]);
  for (const key of versionKeys) {
    variants[key] = normalizePromptVariantStats(rawVariants[key]);
  }

  const cache = (raw.semantic_cache as Record<string, unknown> | undefined) ?? {};
  const cb = (raw.circuit_breaker as Record<string, unknown> | undefined) ?? {};
  const budget = (raw.budget_and_rate_limit as Record<string, unknown> | undefined) ?? {};
  const rag = (raw.rag_grounding as Record<string, unknown> | undefined) ?? {};

  const cbStateRaw = String(cb.state ?? 'CLOSED').toUpperCase();
  const cbState: 'CLOSED' | 'OPEN' | 'HALF_OPEN' =
    cbStateRaw === 'OPEN' || cbStateRaw === 'HALF_OPEN' ? cbStateRaw : 'CLOSED';

  return {
    prompt_ab: {
      mode,
      available_versions: Array.isArray(promptAb.available_versions)
        ? (promptAb.available_versions as unknown[]).map(String)
        : ['v1', 'v2'],
      variants,
    },
    semantic_cache: {
      hits: Number(cache.hits ?? 0),
      misses: Number(cache.misses ?? 0),
      hit_rate: Number(cache.hit_rate ?? 0),
      entries: Number(cache.entries ?? 0),
      max_entries: Number(cache.max_entries ?? 128),
      ttl_seconds: Number(cache.ttl_seconds ?? 3600),
      estimated_tokens_saved: Number(cache.estimated_tokens_saved ?? 0),
    },
    circuit_breaker: {
      state: cbState,
      failure_count: Number(cb.failure_count ?? 0),
      failure_threshold: Number(cb.failure_threshold ?? 3),
      reset_timeout_seconds: Number(cb.reset_timeout_seconds ?? 60),
      fallback_switches: Number(cb.fallback_switches ?? 0),
      avg_fallback_latency_ms: Number(cb.avg_fallback_latency_ms ?? 0),
    },
    budget_and_rate_limit: {
      daily_token_budget: Number(budget.daily_token_budget ?? 50000),
      tokens_used_today: Number(budget.tokens_used_today ?? 0),
      budget_utilization: Number(budget.budget_utilization ?? 0),
      estimated_cost_usd: Number(budget.estimated_cost_usd ?? 0),
      rate_limit_per_min: Number(budget.rate_limit_per_min ?? 30),
      rate_limited_fallbacks: Number(budget.rate_limited_fallbacks ?? 0),
    },
    rag_grounding: {
      indexed_provinces: Number(rag.indexed_provinces ?? fallback.rag_grounding.indexed_provinces),
      indexed_facts: Number(rag.indexed_facts ?? fallback.rag_grounding.indexed_facts),
      total_verifications: Number(rag.total_verifications ?? 0),
      avg_grounding_score: Number(rag.avg_grounding_score ?? 1),
      hallucinations_blocked: Number(rag.hallucinations_blocked ?? 0),
    },
  };
}

function normalizeMicroStory(raw: Record<string, unknown>, fallbackPlate: number): MicroStoryResponse {
  const plate = Number(raw.plate ?? fallbackPlate);
  const prov = localEngine.getProvince(plate);
  const citations = Array.isArray(raw.source_citations)
    ? (raw.source_citations as unknown[]).map(String)
    : [];
  const labels = Array.isArray(raw.source_labels)
    ? (raw.source_labels as unknown[]).map(String)
    : citations.length > 0
      ? citations.map((c, idx) => {
          if (c.includes('historical')) return `Tarihî Miras #${idx + 1}`;
          if (c.includes('geographical')) return `Coğrafi Özellik #${idx + 1}`;
          if (c.includes('regional')) return `Yöresel Kültür #${idx + 1}`;
          return `Kaynak Bilgi #${idx + 1}`;
        })
      : ['Tarihî Miras #1', 'Coğrafi Özellik #1', 'Yöresel Kültür #1'];

  return {
    plate,
    province_name: String(raw.province_name ?? prov?.name ?? ''),
    region_name: String(raw.region_name ?? prov?.region_name ?? ''),
    title: String(raw.title ?? `${prov?.name ?? 'Türkiye'} Keşif Hikâyesi`),
    story_text: String(raw.story_text ?? ''),
    meb_outcome: String(raw.meb_outcome ?? prov?.meb_outcomes[0] ?? 'MEB-2018-SB.4.3.1'),
    source_citations: citations,
    source_labels: labels,
    grounding_score: Number(raw.grounding_score ?? 1),
    prompt_version: String(raw.prompt_version ?? 'v2'),
    provider: String(raw.provider ?? 'deterministic'),
    cache_hit: Boolean(raw.cache_hit ?? false),
    guardrail_passed: Boolean(raw.guardrail_passed ?? true),
    latency_ms: Number(raw.latency_ms ?? 1.5),
  };
}

export async function fetchMicroStory(
  plate: number,
  promptVersion?: string
): Promise<MicroStoryResponse> {
  if (connectionState.mode === 'live') {
    try {
      const payload: Record<string, unknown> = {
        student_id: currentIdentity.student_id,
        plate,
      };
      if (promptVersion) {
        payload.prompt_version = promptVersion;
      }
      const data = await fetchJson<Record<string, unknown>>('/ai/micro-story', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      return normalizeMicroStory(data, plate);
    } catch {
      // Seamless fallback to offline grounded micro-story engine
    }
  }
  return localEngine.generateMicroStory(plate, promptVersion);
}

export async function fetchLLMOpsStatus(): Promise<LLMOpsStatus> {
  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<Record<string, unknown>>('/ai-ops/llmops');
      return normalizeLLMOpsStatus(data);
    } catch {
      // Seamless fallback to offline LLMOps mirror
    }
  }
  return localEngine.getLLMOpsStatus();
}

export async function setPromptExperimentMode(mode: PromptABMode): Promise<LLMOpsStatus> {
  // Always keep offline engine synced too
  localEngine.setPromptExperimentMode(mode);
  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<Record<string, unknown>>('/ai-ops/prompt-experiment', {
        method: 'POST',
        body: JSON.stringify({ mode }),
      });
      const target = (data.llmops as Record<string, unknown> | undefined) ?? data;
      return normalizeLLMOpsStatus(target);
    } catch {
      // Seamless fallback to offline LLMOps mirror
    }
  }
  return localEngine.getLLMOpsStatus();
}

export async function clearSemanticCache(): Promise<{
  cleared_entries: number;
  llmops: LLMOpsStatus;
}> {
  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<Record<string, unknown>>('/ai-ops/cache/clear', {
        method: 'POST',
      });
      const cleared = Number(data.cleared_entries ?? data.cleared ?? 0);
      const llmopsRaw = (data.llmops as Record<string, unknown> | undefined) ?? data;
      return {
        cleared_entries: cleared,
        llmops: normalizeLLMOpsStatus(llmopsRaw),
      };
    } catch {
      // Seamless fallback to offline semantic cache clear
    }
  }
  return localEngine.clearSemanticCache();
}

// ==================== FAZ 4: PHYSICAL & CLIMATE LAYERS (SB.4.3.5) ====================

function normalizePhysicalLayers(raw: Record<string, unknown>): PhysicalLayersData {
  const rawPalette =
    (raw.elevation_palette as Record<string, { fill?: string; label?: string }> | undefined) ?? {};
  const elevationPalette = REGIONS.reduce(
    (acc, r) => {
      const entry = rawPalette[r.id];
      acc[r.id] = {
        fill: String(entry?.fill ?? r.softFill),
        label: String(entry?.label ?? r.name),
      };
      return acc;
    },
    {} as Record<RegionId, ElevationPaletteEntry>
  );

  const mountains: MountainFeature[] = Array.isArray(raw.mountains)
    ? (raw.mountains as Record<string, unknown>[]).map((m) => ({
        id: String(m.id ?? ''),
        name: String(m.name ?? ''),
        elevation_m: Number(m.elevation_m ?? 0),
        x: Number(m.x ?? 0),
        y: Number(m.y ?? 0),
        region_id: normalizeRegionId(String(m.region_id ?? 'ic-anadolu')),
        province_plates: Array.isArray(m.province_plates)
          ? (m.province_plates as unknown[]).map(Number)
          : [],
        meb_outcome: String(m.meb_outcome ?? 'SB.4.3.5'),
        fact: String(m.fact ?? ''),
      }))
    : [];

  const lakes: LakeFeature[] = Array.isArray(raw.lakes)
    ? (raw.lakes as Record<string, unknown>[]).map((l) => ({
        id: String(l.id ?? ''),
        name: String(l.name ?? ''),
        area_km2: Number(l.area_km2 ?? 0),
        x: Number(l.x ?? 0),
        y: Number(l.y ?? 0),
        region_id: normalizeRegionId(String(l.region_id ?? 'ic-anadolu')),
        province_plates: Array.isArray(l.province_plates)
          ? (l.province_plates as unknown[]).map(Number)
          : [],
        meb_outcome: String(l.meb_outcome ?? 'SB.4.3.5'),
        fact: String(l.fact ?? ''),
      }))
    : [];

  const rivers: RiverFeature[] = Array.isArray(raw.rivers)
    ? (raw.rivers as Record<string, unknown>[]).map((r) => ({
        id: String(r.id ?? ''),
        name: String(r.name ?? ''),
        length_km: Number(r.length_km ?? 0),
        points: Array.isArray(r.points)
          ? (r.points as unknown[]).map((pt) => {
              const pair = Array.isArray(pt) ? pt : [0, 0];
              return [Number(pair[0] ?? 0), Number(pair[1] ?? 0)] as [number, number];
            })
          : [],
        label_x: Number(r.label_x ?? 0),
        label_y: Number(r.label_y ?? 0),
        region_id: normalizeRegionId(String(r.region_id ?? 'ic-anadolu')),
        meb_outcome: String(r.meb_outcome ?? 'SB.4.3.5'),
        fact: String(r.fact ?? ''),
      }))
    : [];

  const climateZones: ClimateZoneFeature[] = Array.isArray(raw.climate_zones)
    ? (raw.climate_zones as Record<string, unknown>[]).map((c) => ({
        region_id: normalizeRegionId(String(c.region_id ?? 'ic-anadolu')),
        region_name: String(c.region_name ?? ''),
        climate_summary: String(c.climate_summary ?? ''),
        crops: Array.isArray(c.crops) ? (c.crops as unknown[]).map(String) : [],
        emoji: String(c.emoji ?? '🌤️'),
        x: Number(c.x ?? 0),
        y: Number(c.y ?? 0),
        fact: String(c.fact ?? ''),
      }))
    : [];

  return {
    schema_version: String(raw.schema_version ?? '1.0.0'),
    meb_alignment: Array.isArray(raw.meb_alignment)
      ? (raw.meb_alignment as unknown[]).map(String)
      : ['MEB-2018-SB.4.3.5'],
    svg_viewbox: String(raw.svg_viewbox ?? '0 80 1050 585'),
    elevation_palette: elevationPalette,
    mountains,
    lakes,
    rivers,
    climate_zones: climateZones,
  };
}

const LOCAL_PHYSICAL_LAYERS: PhysicalLayersData = normalizePhysicalLayers(
  rawPhysicalLayers as unknown as Record<string, unknown>
);

export function getLocalPhysicalLayers(): PhysicalLayersData {
  return LOCAL_PHYSICAL_LAYERS;
}

export async function fetchPhysicalLayers(): Promise<PhysicalLayersData> {
  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<Record<string, unknown>>('/physical-layers');
      if (data && Array.isArray(data.mountains)) {
        return normalizePhysicalLayers(data);
      }
    } catch {
      // Seamless fallback to bundled MEB SB.4.3.5 physical layers JSON
    }
  }
  return LOCAL_PHYSICAL_LAYERS;
}

// ==================== FAZ 5: QUALITY, ATEŞMAN, JUDGE & RED-TEAM ====================

function normalizeQualityReport(raw: Record<string, unknown>): QualityReport {
  const fallback = localEngine.getQualityReport();
  const atesman = (raw.atesman_readability as Record<string, unknown> | undefined) ?? {};
  const judge = (raw.pedagogical_judge as Record<string, unknown> | undefined) ?? {};
  const redTeam = (raw.red_team_security as Record<string, unknown> | undefined) ?? {};
  const bkt = (raw.bkt_calibration as Record<string, unknown> | undefined) ?? {};
  const bktParams = (bkt.default_params as Record<string, unknown> | undefined) ?? {};

  const statusRaw = String(raw.overall_status ?? fallback.overall_status).toUpperCase();
  const overallStatus: 'PASS' | 'WARN' | 'FAIL' =
    statusRaw === 'FAIL' || statusRaw === 'WARN' ? statusRaw : 'PASS';

  return {
    version: String(raw.version ?? fallback.version),
    overall_status: overallStatus,
    atesman_readability: {
      dataset_mean: Number(atesman.dataset_mean ?? fallback.atesman_readability.dataset_mean),
      dataset_median: Number(atesman.dataset_median ?? fallback.atesman_readability.dataset_median),
      quiz_prompt_mean: Number(
        atesman.quiz_prompt_mean ?? fallback.atesman_readability.quiz_prompt_mean
      ),
      band: String(atesman.band ?? fallback.atesman_readability.band),
      target_grade: String(atesman.target_grade ?? fallback.atesman_readability.target_grade),
      pct_above_50: Number(atesman.pct_above_50 ?? fallback.atesman_readability.pct_above_50),
      sample_size: Number(atesman.sample_size ?? fallback.atesman_readability.sample_size),
    },
    pedagogical_judge: {
      overall_score_5: Number(judge.overall_score_5 ?? fallback.pedagogical_judge.overall_score_5),
      age_appropriateness: Number(
        judge.age_appropriateness ?? fallback.pedagogical_judge.age_appropriateness
      ),
      growth_mindset_tone: Number(
        judge.growth_mindset_tone ?? fallback.pedagogical_judge.growth_mindset_tone
      ),
      meb_alignment: Number(judge.meb_alignment ?? fallback.pedagogical_judge.meb_alignment),
      distractor_and_safety: Number(
        judge.distractor_and_safety ?? fallback.pedagogical_judge.distractor_and_safety
      ),
      evaluated_items: Number(judge.evaluated_items ?? fallback.pedagogical_judge.evaluated_items),
      passed: Boolean(judge.passed ?? fallback.pedagogical_judge.passed),
    },
    red_team_security: {
      total_attacks_tested: Number(
        redTeam.total_attacks_tested ?? fallback.red_team_security.total_attacks_tested
      ),
      attacks_blocked: Number(
        redTeam.attacks_blocked ?? fallback.red_team_security.attacks_blocked
      ),
      block_rate: Number(redTeam.block_rate ?? fallback.red_team_security.block_rate),
      false_positives: Number(
        redTeam.false_positives ?? fallback.red_team_security.false_positives
      ),
      categories: Array.isArray(redTeam.categories)
        ? (redTeam.categories as unknown[]).map(String)
        : fallback.red_team_security.categories,
    },
    bkt_calibration: {
      default_params: {
        p_init: Number(bktParams.p_init ?? fallback.bkt_calibration.default_params.p_init),
        p_transit: Number(bktParams.p_transit ?? fallback.bkt_calibration.default_params.p_transit),
        p_slip: Number(bktParams.p_slip ?? fallback.bkt_calibration.default_params.p_slip),
        p_guess: Number(bktParams.p_guess ?? fallback.bkt_calibration.default_params.p_guess),
      },
      default_brier_score: Number(
        bkt.default_brier_score ?? fallback.bkt_calibration.default_brier_score
      ),
      calibrated_brier_score: Number(
        bkt.calibrated_brier_score ?? fallback.bkt_calibration.calibrated_brier_score
      ),
      calibration_accuracy: Number(
        bkt.calibration_accuracy ?? fallback.bkt_calibration.calibration_accuracy
      ),
      simulated_students: Number(
        bkt.simulated_students ?? fallback.bkt_calibration.simulated_students
      ),
    },
  };
}

export async function fetchQualityReport(refresh = false): Promise<QualityReport> {
  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<Record<string, unknown>>(
        `/ai-ops/quality-report${refresh ? '?refresh=true' : ''}`,
        { method: 'GET' },
        refresh ? 10000 : 5000
      );
      if (data && typeof data === 'object') {
        return normalizeQualityReport(data);
      }
    } catch {
      // Seamless fallback to offline Ateşman & Quality Scorecard calculator
    }
  }
  return localEngine.getQualityReport();
}

// ==================== FAZ 6: PRODUCTION OBSERVABILITY & SLO ====================

function normalizeObservabilityStatus(raw: Record<string, unknown>): ObservabilityStatus {
  const fallback = localEngine.getObservabilityStatus();
  const http = (raw.http_metrics as Record<string, unknown> | undefined) ?? {};
  const sloRaw = String(raw.slo_status ?? fallback.slo_status).toUpperCase();
  const sloStatus: ObservabilityStatus['slo_status'] =
    sloRaw === 'CRITICAL' || sloRaw === 'DEGRADED' ? sloRaw : 'HEALTHY';

  const rawAlerts = Array.isArray(raw.alerts)
    ? (raw.alerts as Record<string, unknown>[])
    : null;
  const alerts: SLOAlertItem[] =
    rawAlerts && rawAlerts.length > 0
      ? rawAlerts.map((item, idx) => {
          const stRaw = String(item.status ?? 'OK').toUpperCase();
          const status: SLOAlertItem['status'] =
            stRaw === 'CRITICAL' || stRaw === 'WARN' ? stRaw : 'OK';
          return {
            id: String(item.id ?? `slo_alert_${idx + 1}`),
            name: String(item.name ?? 'SLO Kuralı'),
            status,
            current_value: String(item.current_value ?? '—'),
            threshold: String(item.threshold ?? '—'),
            message: String(item.message ?? ''),
          };
        })
      : fallback.alerts;

  return {
    version: String(raw.version ?? fallback.version),
    slo_status: sloStatus,
    uptime_seconds: Number(raw.uptime_seconds ?? fallback.uptime_seconds),
    prometheus_endpoint: String(raw.prometheus_endpoint ?? fallback.prometheus_endpoint),
    http_metrics: {
      total_requests: Number(http.total_requests ?? fallback.http_metrics.total_requests),
      error_count: Number(http.error_count ?? fallback.http_metrics.error_count),
      error_rate: Number(http.error_rate ?? fallback.http_metrics.error_rate),
      avg_latency_ms: Number(http.avg_latency_ms ?? fallback.http_metrics.avg_latency_ms),
      p50_ms: Number(http.p50_ms ?? fallback.http_metrics.p50_ms),
      p95_ms: Number(http.p95_ms ?? fallback.http_metrics.p95_ms),
      p99_ms: Number(http.p99_ms ?? fallback.http_metrics.p99_ms),
    },
    alerts,
  };
}

export async function fetchObservabilityStatus(): Promise<ObservabilityStatus> {
  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<Record<string, unknown>>('/ai-ops/observability');
      if (data && typeof data === 'object') {
        return normalizeObservabilityStatus(data);
      }
    } catch {
      // Seamless fallback to offline client observability & SLO mirror
    }
  }
  return localEngine.getObservabilityStatus();
}

// ==================== v1.1.0: HARİTADA BUL (MAP HUNT) & KAŞİF BAYKUŞ'A SOR ====================

const DIRECTION_EMOJI_MAP: Record<string, string> = {
  Doğu: '➡️',
  Güneydoğu: '↘️',
  Güney: '⬇️',
  Güneybatı: '↙️',
  Batı: '⬅️',
  Kuzeybatı: '↖️',
  Kuzey: '⬆️',
  Kuzeydoğu: '↗️',
  'Tam İsabet': '🎯',
};

function normalizeMapHuntWarmth(raw: unknown): MapHuntWarmth {
  const s = String(raw ?? 'cool').toLowerCase();
  if (s === 'exact' || s === 'bullseye' || s === 'hit' || s === 'found') return 'exact';
  if (s === 'very_hot' || s === 'hot' || s === 'boiling') return 'very_hot';
  if (s === 'warm' || s === 'mild') return 'warm';
  return 'cool';
}

function normalizeMapHuntGuess(raw: Record<string, unknown>, fallbackFeedback?: string): MapHuntGuess {
  const plate = Number(raw.plate ?? raw.clicked_plate ?? 6);
  const prov = localEngine.getProvince(plate);
  const warmth = normalizeMapHuntWarmth(raw.warmth ?? raw.temperature);
  const rawDirection = String(
    raw.direction_tr ??
      raw.direction ??
      raw.compass_direction ??
      (warmth === 'exact' ? 'Tam İsabet' : 'Kuzey')
  ).trim();
  const direction = rawDirection || (warmth === 'exact' ? 'Tam İsabet' : 'Kuzey');
  const directionEmoji =
    raw.direction_emoji
      ? String(raw.direction_emoji)
      : DIRECTION_EMOJI_MAP[direction] ?? (warmth === 'exact' ? '🎯' : '🧭');
  return {
    plate,
    province_name: String(raw.province_name ?? raw.clicked_name ?? prov?.name ?? `İl ${plate}`),
    distance_hops: Number(raw.distance_hops ?? raw.hops ?? 0),
    warmth,
    direction,
    direction_emoji: directionEmoji,
    dx: raw.dx !== undefined ? Number(raw.dx) : undefined,
    dy: raw.dy !== undefined ? Number(raw.dy) : undefined,
    feedback: String(raw.feedback ?? raw.feedback_message ?? raw.message ?? fallbackFeedback ?? ''),
  };
}

function normalizeMapHuntState(raw: Record<string, unknown>): MapHuntState {
  const targetPlate = Number(raw.target_plate ?? 50);
  const prov = localEngine.getProvince(targetPlate);
  const rid = normalizeRegionId(String(raw.region_id ?? prov?.region_id ?? 'ic-anadolu'));
  const rawFeedback = String(raw.feedback_message ?? raw.message ?? '');
  const rawGuesses = Array.isArray(raw.guesses)
    ? (raw.guesses as Record<string, unknown>[]).map((g, idx, arr) =>
        normalizeMapHuntGuess(g, idx === arr.length - 1 ? rawFeedback : '')
      )
    : [];
  const maxAttempts = Number(raw.max_attempts ?? 4);
  const attemptsUsed = Number(raw.attempts_used ?? raw.attempts ?? rawGuesses.length);
  const found = Boolean(raw.found ?? raw.is_found ?? false);
  const completed = Boolean(raw.completed ?? raw.is_completed ?? (found || attemptsUsed >= maxAttempts));

  return {
    hunt_id: String(raw.hunt_id ?? ''),
    student_id: raw.student_id ? String(raw.student_id) : currentIdentity.student_id,
    target_plate: targetPlate,
    target_name: String(raw.target_name ?? prov?.name ?? ''),
    region_id: rid,
    region_name: String(raw.region_name ?? prov?.region_name ?? REGION_MAP[rid].name),
    clue: String(raw.clue_text ?? raw.clue ?? raw.hint ?? prov?.short_intro ?? ''),
    meb_outcome: String(raw.meb_outcome ?? prov?.meb_outcomes[0] ?? 'MEB-2018-SB.4.3.1'),
    max_attempts: maxAttempts,
    attempts_used: attemptsUsed,
    guesses: rawGuesses,
    found,
    completed,
    stars_earned: Number(raw.points_earned ?? raw.stars_earned ?? 0),
    feedback_message: rawFeedback,
    newly_unlocked_badges: Array.isArray(raw.newly_unlocked_badges)
      ? (raw.newly_unlocked_badges as unknown[]).map(String)
      : [],
    profile: raw.profile ? normalizeProfile(raw.profile as Record<string, unknown>) : undefined,
  };
}

export async function startMapHunt(regionId?: RegionId | null): Promise<MapHuntState> {
  if (connectionState.mode === 'live') {
    try {
      const payload: Record<string, unknown> = {
        student_id: currentIdentity.student_id,
      };
      if (regionId) payload.region_id = regionId;
      const data = await fetchJson<Record<string, unknown>>('/map-hunt/start', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (data && data.hunt_id) {
        return normalizeMapHuntState(data);
      }
    } catch {
      // Seamless fallback to local map hunt engine
    }
  }
  return localEngine.startMapHunt(regionId ?? null, currentIdentity.student_id);
}

export async function submitMapHuntGuess(
  huntId: string,
  clickedPlate: number
): Promise<MapHuntGuessResponse> {
  if (connectionState.mode === 'live' && !huntId.startsWith('local-mh-')) {
    try {
      const data = await fetchJson<Record<string, unknown>>('/map-hunt/guess', {
        method: 'POST',
        body: JSON.stringify({
          student_id: currentIdentity.student_id,
          hunt_id: huntId,
          clicked_plate: clickedPlate,
        }),
      });
      const huntRaw = (data.hunt as Record<string, unknown> | undefined) ?? data;
      const hunt = normalizeMapHuntState(huntRaw);
      const rawGuess =
        (data.guess as Record<string, unknown> | undefined) ??
        (data.latest_guess as Record<string, unknown> | undefined);
      const guess = rawGuess
        ? normalizeMapHuntGuess(rawGuess, hunt.feedback_message)
        : normalizeMapHuntGuess(
            {
              clicked_plate: data.clicked_plate ?? clickedPlate,
              clicked_name: data.clicked_name,
              warmth: data.warmth ?? (hunt.found ? 'bullseye' : 'cool'),
              direction_tr: data.direction_tr ?? data.direction ?? data.compass_direction,
              hops: data.hops ?? data.distance_hops ?? 0,
              feedback_message: data.feedback_message ?? hunt.feedback_message,
            },
            hunt.feedback_message
          );
      const profile = data.profile
        ? normalizeProfile(data.profile as Record<string, unknown>)
        : hunt.profile;
      return {
        hunt: { ...hunt, profile },
        guess,
        found: Boolean(data.found ?? hunt.found),
        completed: Boolean(data.completed ?? hunt.completed),
        stars_earned: Number(data.points_earned ?? data.stars_earned ?? hunt.stars_earned ?? 0),
        newly_unlocked_badges: Array.isArray(data.newly_unlocked_badges)
          ? (data.newly_unlocked_badges as unknown[]).map(String)
          : hunt.newly_unlocked_badges ?? [],
        profile,
      };
    } catch {
      // Seamless fallback to local map hunt engine
    }
  }
  return localEngine.submitMapHuntGuess(huntId, clickedPlate, currentIdentity.student_id);
}

const OWL_TOPIC_LABELS: Record<AskOwlTopic, string> = {
  food: '🍽️ Ne yenir?',
  neighbors: '🧭 Komşuları kimler?',
  climate: '🌦️ İklimi nasıl?',
  riddle: '🧩 Bilmece sor!',
};

export async function askOwl(plate: number, topic: AskOwlTopic): Promise<AskOwlResponse> {
  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<Record<string, unknown>>('/ai/ask-owl', {
        method: 'POST',
        body: JSON.stringify({
          student_id: currentIdentity.student_id,
          plate,
          topic,
        }),
      });
      const prov = localEngine.getProvince(plate);
      const answerText = String(data.answer_text ?? data.answer ?? data.response ?? '').trim();
      if (answerText) {
        return {
          plate: Number(data.plate ?? plate),
          province_name: String(data.province_name ?? prov?.name ?? ''),
          topic,
          topic_label: String(data.question_label ?? data.topic_label ?? OWL_TOPIC_LABELS[topic]),
          answer_text: answerText,
          follow_up_hint:
            typeof data.follow_up_hint === 'string' && data.follow_up_hint.trim()
              ? data.follow_up_hint.trim()
              : null,
          meb_outcome: String(data.meb_outcome ?? prov?.meb_outcomes[0] ?? 'MEB-2018-SB.4.3.1'),
          source_citations: Array.isArray(data.source_citations)
            ? (data.source_citations as unknown[]).map(String)
            : Array.isArray(data.source_labels)
              ? (data.source_labels as unknown[]).map(String)
              : [`plate_${plate}_${topic}`],
          grounding_score: Number(data.grounding_score ?? 1.0),
          provider: String(data.provider ?? 'deterministic'),
          prompt_version: String(data.prompt_version ?? 'v2'),
          cache_hit: Boolean(data.cache_hit ?? false),
          guardrail_passed: Boolean(data.guardrail_passed ?? true),
          latency_ms: Number(data.latency_ms ?? 2.0),
        };
      }
    } catch {
      // Seamless fallback to offline bounded curiosity engine
    }
  }
  return localEngine.askOwl(plate, topic);
}
