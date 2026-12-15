import {
  type AnswerResult,
  type ConnectionStatus,
  type ExploreResult,
  type HintResponse,
  type OptionId,
  type ProvinceRecord,
  type QuestionItem,
  type QuizMode,
  type RegionBadgeStatus,
  type RegionId,
  REGION_MAP,
  REGIONS,
  type StudentProfile,
  type TelemetrySnapshot,
  normalizeRegionId,
} from '../types/game';
import { localEngine } from './localEngine';

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
  'http://localhost:8000/api/v1';

const STUDENT_ID = 'default';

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
  return {
    student_id: String(raw.student_id ?? STUDENT_ID),
    stars: Number(raw.stars ?? 0),
    streak: Number(raw.streak ?? 0),
    best_streak: Number(raw.best_streak ?? 0),
    explorer_rank: String(raw.explorer_rank ?? raw.rank ?? 'Minik Gezgin'),
    explored_plates: ((raw.explored_plates as number[]) ?? []).map(Number),
    answered_count: Number(raw.answered_count ?? raw.total_answered ?? 0),
    correct_count: Number(raw.correct_count ?? raw.total_correct ?? 0),
    region_mastery: regionMastery,
    badges,
    unlocked_badges: (raw.unlocked_badges as string[]) ?? badges.filter((b) => b.unlocked).map((b) => b.badge_name),
    recommended_region: recRegion,
    recommended_region_name: String(raw.recommended_region_name || REGION_MAP[recRegion].name),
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
      const data = await fetchJson<Record<string, unknown>>(`/student/${STUDENT_ID}/profile`);
      return normalizeProfile(data);
    } catch {
      connectionState = { ...connectionState, mode: 'offline' };
    }
  }
  return localEngine.getProfile(STUDENT_ID);
}

export async function exploreProvince(plate: number): Promise<ExploreResult> {
  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<Record<string, unknown>>(
        `/student/${STUDENT_ID}/explore/${plate}`,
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
  return localEngine.exploreProvince(plate, STUDENT_ID);
}

export async function requestNextQuestion(params: {
  mode: QuizMode;
  plate?: number | null;
  regionId?: RegionId | null;
}): Promise<QuestionItem> {
  if (connectionState.mode === 'live') {
    try {
      const payload: Record<string, unknown> = {
        student_id: STUDENT_ID,
        mode: params.mode,
      };
      if (params.plate) payload.plate = params.plate;
      if (params.regionId) payload.region_id = params.regionId;

      const data = await fetchJson<Record<string, unknown>>('/game/next-question', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const rid = normalizeRegionId(String(data.region_id ?? 'ic-anadolu'));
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
        provider: String(data.provider ?? 'deterministic'),
        prompt_version: String(data.prompt_version ?? 'v1'),
        zpd_reason: data.zpd_reason ? String(data.zpd_reason) : null,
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
          student_id: STUDENT_ID,
          question_id: questionId,
          selected_option_id: selectedOptionId,
        }),
      });
      const profile = normalizeProfile(data.profile as Record<string, unknown>);
      const rid = normalizeRegionId(String(data.region_id ?? 'ic-anadolu'));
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
      };
    } catch {
      connectionState = { ...connectionState, mode: 'offline' };
    }
  }
  return localEngine.submitAnswer(questionId, selectedOptionId, STUDENT_ID);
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
          student_id: STUDENT_ID,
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
      };
    } catch {
      connectionState = { ...connectionState, mode: 'offline' };
    }
  }
  return localEngine.getHint(questionId, tier);
}

export async function resetStudentSession(): Promise<StudentProfile> {
  if (connectionState.mode === 'live') {
    try {
      const data = await fetchJson<Record<string, unknown>>(`/student/${STUDENT_ID}/reset`, {
        method: 'POST',
      });
      return normalizeProfile(data);
    } catch {
      connectionState = { ...connectionState, mode: 'offline' };
    }
  }
  return localEngine.reset(STUDENT_ID);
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
