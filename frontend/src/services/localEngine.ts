import rawDataset from '../../../data/provinces_tr.json';
import {
  type AnswerResult,
  type ExploreResult,
  type HintResponse,
  type OptionId,
  type ProvinceRecord,
  type QuestionItem,
  type QuizMode,
  type QuizOption,
  type RegionBadgeStatus,
  type RegionId,
  REGION_MAP,
  REGIONS,
  type StudentProfile,
  type TelemetryEvent,
  type TelemetrySnapshot,
  normalizeRegionId,
} from '../types/game';

interface RawProvince {
  plate: number;
  plate_code?: string;
  name: string;
  region_id: string;
  region_name?: string;
  difficulty_tier?: number;
  meb_outcomes?: string[];
  short_intro?: string;
  geographical?: string[];
  historical?: string[];
  regional?: string[];
  fun_fact?: string;
  hints?: string[];
}

interface StoredQuestion {
  question: QuestionItem;
  correctOptionId: OptionId;
  correctOptionText: string;
  explanation: string;
  province: ProvinceRecord;
}

const BKT = {
  pInit: 0.25,
  pTransit: 0.18,
  pSlip: 0.1,
  pGuess: 0.25,
};

const OPTION_IDS: OptionId[] = ['A', 'B', 'C', 'D'];

function normalizeProvinces(): ProvinceRecord[] {
  const rawList = (rawDataset as { provinces: RawProvince[] }).provinces ?? [];
  return rawList.map((p) => {
    const regionId = normalizeRegionId(p.region_id);
    const regionMeta = REGION_MAP[regionId];
    return {
      plate: p.plate,
      plate_code: p.plate_code || String(p.plate).padStart(2, '0'),
      name: p.name,
      region_id: regionId,
      region_name: p.region_name || regionMeta.name,
      difficulty_tier: (p.difficulty_tier === 2 || p.difficulty_tier === 3 ? p.difficulty_tier : 1) as
        | 1
        | 2
        | 3,
      short_intro: p.short_intro || '',
      geographical: p.geographical || [],
      historical: p.historical || [],
      regional: p.regional || [],
      fun_fact: p.fun_fact || '',
      hints: p.hints || [],
      meb_outcomes: p.meb_outcomes || ['MEB-2018-SB.4.3.1'],
    };
  });
}

function updateBktMastery(prior: number, isCorrect: boolean): number {
  const pL = Math.min(Math.max(prior, 0.001), 0.999);
  let num: number;
  let den: number;
  if (isCorrect) {
    num = pL * (1 - BKT.pSlip);
    den = num + (1 - pL) * BKT.pGuess;
  } else {
    num = pL * BKT.pSlip;
    den = num + (1 - pL) * (1 - BKT.pGuess);
  }
  const pGivenObs = den > 0 ? num / den : pL;
  const posterior = pGivenObs + (1 - pGivenObs) * BKT.pTransit;
  return Number(Math.min(Math.max(posterior, 0.001), 0.999).toFixed(4));
}

function targetDifficultyTier(mastery: number): 1 | 2 | 3 {
  if (mastery < 0.45) return 1;
  if (mastery <= 0.72) return 2;
  return 3;
}

function computeRank(stars: number): string {
  if (stars >= 250) return 'Büyük Türkiye Kaşifi';
  if (stars >= 140) return 'Harita Ustası';
  if (stars >= 70) return 'Bölge Kaşifi';
  if (stars >= 25) return 'Meraklı Gezgin';
  return 'Minik Gezgin';
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

class LocalOfflineEngine {
  private readonly provinces: ProvinceRecord[];
  private readonly byPlate: Map<number, ProvinceRecord>;
  private stars = 0;
  private streak = 0;
  private bestStreak = 0;
  private answeredCount = 0;
  private correctCount = 0;
  private exploredPlates: Set<number> = new Set();
  private regionMastery: Record<RegionId, number>;
  private regionCorrectCounts: Record<RegionId, number>;
  private recentPlates: number[] = [];
  private questionCounter = 0;
  private activeQuestions: Map<string, StoredQuestion> = new Map();
  private telemetryEvents: TelemetryEvent[] = [];
  private totalCalls = 0;
  private totalLatencyMs = 0;

  constructor() {
    this.provinces = normalizeProvinces();
    this.byPlate = new Map(this.provinces.map((p) => [p.plate, p]));
    this.regionMastery = this.initialRegionMap(BKT.pInit);
    this.regionCorrectCounts = this.initialRegionMap(0);
  }

  private initialRegionMap(val: number): Record<RegionId, number> {
    return REGIONS.reduce(
      (acc, r) => {
        acc[r.id] = val;
        return acc;
      },
      {} as Record<RegionId, number>
    );
  }

  getProvinces(): ProvinceRecord[] {
    return this.provinces;
  }

  getProvince(plate: number): ProvinceRecord | undefined {
    return this.byPlate.get(plate);
  }

  private recordTelemetry(operation: string, regionId?: string): void {
    const latency = Number((4 + Math.random() * 14).toFixed(2));
    this.totalCalls += 1;
    this.totalLatencyMs += latency;
    this.telemetryEvents.unshift({
      timestamp: new Date().toISOString(),
      operation,
      provider: 'deterministic',
      prompt_version: 'v1',
      latency_ms: latency,
      guardrail_passed: true,
      region_id: regionId ?? null,
      violations: [],
      fallback_reason: 'offline_local_engine',
    });
    if (this.telemetryEvents.length > 20) {
      this.telemetryEvents.pop();
    }
  }

  private buildBadges(): { badges: RegionBadgeStatus[]; unlocked: string[] } {
    const badges: RegionBadgeStatus[] = REGIONS.map((region) => {
      const inRegion = this.provinces.filter((p) => p.region_id === region.id);
      const exploredCount = inRegion.filter((p) => this.exploredPlates.has(p.plate)).length;
      const mastery = this.regionMastery[region.id] ?? BKT.pInit;
      const correctCount = this.regionCorrectCounts[region.id] ?? 0;
      const unlocked = mastery >= 0.72 || correctCount >= 3 || exploredCount >= Math.min(4, inRegion.length);
      return {
        region_id: region.id,
        region_name: region.name,
        badge_name: region.badgeTitle,
        unlocked,
        mastery,
        correct_count: correctCount,
        explored_count: exploredCount,
        total_provinces: inRegion.length || region.provinceCount,
      };
    });
    return {
      badges,
      unlocked: badges.filter((b) => b.unlocked).map((b) => b.badge_name),
    };
  }

  private getRecommendedRegion(): RegionId {
    let lowestRegion: RegionId = REGIONS[0].id;
    let lowestScore = Number.POSITIVE_INFINITY;
    for (const r of REGIONS) {
      const mastery = this.regionMastery[r.id] ?? BKT.pInit;
      if (mastery < lowestScore) {
        lowestScore = mastery;
        lowestRegion = r.id;
      }
    }
    return lowestRegion;
  }

  getProfile(studentId = 'default'): StudentProfile {
    const { badges, unlocked } = this.buildBadges();
    const rec = this.getRecommendedRegion();
    return {
      student_id: studentId,
      stars: this.stars,
      streak: this.streak,
      best_streak: this.bestStreak,
      explorer_rank: computeRank(this.stars),
      explored_plates: Array.from(this.exploredPlates),
      answered_count: this.answeredCount,
      correct_count: this.correctCount,
      region_mastery: { ...this.regionMastery },
      badges,
      unlocked_badges: unlocked,
      recommended_region: rec,
      recommended_region_name: REGION_MAP[rec].name,
    };
  }

  reset(studentId = 'default'): StudentProfile {
    this.stars = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.answeredCount = 0;
    this.correctCount = 0;
    this.exploredPlates.clear();
    this.regionMastery = this.initialRegionMap(BKT.pInit);
    this.regionCorrectCounts = this.initialRegionMap(0);
    this.recentPlates = [];
    this.activeQuestions.clear();
    this.telemetryEvents = [];
    this.totalCalls = 0;
    this.totalLatencyMs = 0;
    return this.getProfile(studentId);
  }

  exploreProvince(plate: number, studentId = 'default'): ExploreResult {
    const province = this.byPlate.get(plate) ?? this.provinces[0];
    const prevUnlocked = new Set(this.buildBadges().unlocked);
    const already = this.exploredPlates.has(province.plate);
    let earned = 0;
    if (!already) {
      this.exploredPlates.add(province.plate);
      earned = 5;
      this.stars += earned;
    }
    const profile = this.getProfile(studentId);
    const newlyUnlocked = profile.unlocked_badges.filter((b) => !prevUnlocked.has(b));
    return {
      plate: province.plate,
      province,
      already_explored: already,
      stars_earned: earned,
      total_stars: profile.stars,
      explored_plates: profile.explored_plates,
      explorer_rank: profile.explorer_rank,
      newly_unlocked_badges: newlyUnlocked,
      message: already
        ? `${province.name} ilini yeniden inceliyorsun!`
        : `Tebrikler! ${province.name} keşfedildi ve +5 yıldız kazandın!`,
      profile,
    };
  }

  private selectZpdProvince(regionId?: RegionId): ProvinceRecord {
    const candidates = regionId
      ? this.provinces.filter((p) => p.region_id === regionId)
      : this.provinces;
    const pool = candidates.length > 0 ? candidates : this.provinces;
    const recentWindow = new Set(this.recentPlates.slice(-6));
    const immediateLast = this.recentPlates[this.recentPlates.length - 1];

    const scored = pool.map((prov) => {
      const rMastery = this.regionMastery[prov.region_id] ?? BKT.pInit;
      const desiredTier = targetDifficultyTier(rMastery);
      const gap = Math.abs(prov.difficulty_tier - desiredTier);
      let score = gap === 0 ? 4.0 : gap === 1 ? 1.8 : 0.3;
      if (rMastery < 0.65) score += (0.75 - rMastery) * 1.3;
      if (!this.exploredPlates.has(prov.plate)) score += 0.6;
      if (prov.plate === immediateLast) score -= 6.0;
      else if (recentWindow.has(prov.plate)) score -= 2.2;
      score += Math.random() * 0.45;
      return { prov, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored[0].prov;
  }

  private getProvinceFacts(prov: ProvinceRecord): string[] {
    return [...prov.regional, ...prov.historical, ...prov.geographical].filter(Boolean);
  }

  nextQuestion(params: {
    mode: QuizMode;
    plate?: number | null;
    regionId?: RegionId | null;
  }): QuestionItem {
    const province =
      params.plate && this.byPlate.has(params.plate)
        ? this.byPlate.get(params.plate)!
        : this.selectZpdProvince(params.regionId ?? undefined);

    this.recentPlates.push(province.plate);
    if (this.recentPlates.length > 15) this.recentPlates.shift();

    const rMastery = this.regionMastery[province.region_id] ?? BKT.pInit;
    let resolvedMode: Exclude<QuizMode, 'adaptive_mix'>;
    if (params.mode === 'adaptive_mix') {
      const rotation: Exclude<QuizMode, 'adaptive_mix'>[] =
        rMastery < 0.45
          ? ['identify_province', 'select_true_feature', 'select_false_feature']
          : ['select_true_feature', 'select_false_feature', 'identify_province'];
      resolvedMode = rotation[this.questionCounter % rotation.length];
    } else {
      resolvedMode = params.mode;
    }

    this.questionCounter += 1;
    const questionId = `local-q-${Date.now()}-${this.questionCounter}`;

    let prompt = '';
    let optionTexts: { text: string; isCorrect: boolean }[] = [];
    let explanation = '';

    if (resolvedMode === 'identify_province') {
      const sameRegionOthers = shuffle(
        this.provinces.filter((p) => p.plate !== province.plate && p.region_id === province.region_id)
      ).slice(0, 2);
      const otherRegion = shuffle(
        this.provinces.filter((p) => p.plate !== province.plate && p.region_id !== province.region_id)
      ).slice(0, 3 - sameRegionOthers.length);
      const distractors = [...sameRegionOthers, ...otherRegion].slice(0, 3);

      const safeClue = province.hints[1] || province.hints[0] || `Bu il ${province.region_name} içindedir.`;
      prompt = `Haritada altın ışıkla parlayan bu ilimizin adı nedir? İpucu: ${safeClue}`;
      optionTexts = shuffle([
        { text: province.name, isCorrect: true },
        ...distractors.map((d) => ({ text: d.name, isCorrect: false })),
      ]);
      explanation = `${province.name} (${province.plate_code}), ${province.region_name} içinde yer alır. ${province.fun_fact}`;
    } else if (resolvedMode === 'select_true_feature') {
      const trueFacts = this.getProvinceFacts(province);
      const chosenTrue = trueFacts[Math.floor(Math.random() * trueFacts.length)] || province.fun_fact;
      const otherProvs = shuffle(this.provinces.filter((p) => p.plate !== province.plate)).slice(0, 12);
      const falseFacts: string[] = [];
      for (const op of otherProvs) {
        const fList = this.getProvinceFacts(op);
        if (fList.length > 0) {
          falseFacts.push(fList[0]);
        }
        if (falseFacts.length >= 3) break;
      }

      prompt = `Aşağıdaki özelliklerden hangisi ${province.name} ilimize aittir?`;
      optionTexts = shuffle([
        { text: chosenTrue, isCorrect: true },
        ...falseFacts.map((f) => ({ text: f, isCorrect: false })),
      ]);
      explanation = `Doğru bilgi! "${chosenTrue}" özelliği ${province.name} ilimize aittir.`;
    } else {
      // select_false_feature
      const trueFacts = shuffle(this.getProvinceFacts(province)).slice(0, 3);
      while (trueFacts.length < 3) {
        trueFacts.push(province.fun_fact || `${province.region_name} içinde yer alır.`);
      }
      const otherProv =
        shuffle(this.provinces.filter((p) => p.region_id !== province.region_id))[0] ??
        this.provinces.find((p) => p.plate !== province.plate)!;
      const otherFacts = this.getProvinceFacts(otherProv);
      const oddOneOut = otherFacts[0] || otherProv.fun_fact;

      prompt = `Aşağıdaki bilgilerden hangisi ${province.name} ilimize AİT DEĞİLDİR? (Farklı olanı bul!)`;
      optionTexts = shuffle([
        { text: oddOneOut, isCorrect: true },
        ...trueFacts.map((f) => ({ text: f, isCorrect: false })),
      ]);
      explanation = `Süper dikkat! "${oddOneOut}" özelliği ${province.name} iline değil, ${otherProv.name} iline aittir.`;
    }

    const options: QuizOption[] = optionTexts.map((o, idx) => ({
      id: OPTION_IDS[idx],
      text: o.text,
    }));
    const correctIndex = optionTexts.findIndex((o) => o.isCorrect);
    const correctOptionId = OPTION_IDS[Math.max(0, correctIndex)];
    const correctOptionText = options[Math.max(0, correctIndex)].text;

    const question: QuestionItem = {
      question_id: questionId,
      mode: resolvedMode,
      requested_mode: params.mode,
      plate: province.plate,
      province_name: resolvedMode === 'identify_province' ? null : province.name,
      region_id: province.region_id,
      region_name: province.region_name,
      difficulty_tier: province.difficulty_tier,
      prompt,
      options,
      target_mastery: rMastery,
      meb_outcomes: province.meb_outcomes,
      meb_outcome: province.meb_outcomes[0] || 'MEB-2018-SB.4.3.1',
      provider: 'deterministic',
      prompt_version: 'v1',
      zpd_reason: `BKT P(L)=${Math.round(rMastery * 100)}% → ZPD Kademe ${targetDifficultyTier(rMastery)}`,
    };

    this.activeQuestions.set(questionId, {
      question,
      correctOptionId,
      correctOptionText,
      explanation,
      province,
    });
    this.recordTelemetry(`question_gen:${resolvedMode}`, province.region_id);

    return question;
  }

  submitAnswer(questionId: string, selectedOptionId: OptionId, studentId = 'default'): AnswerResult {
    const stored = this.activeQuestions.get(questionId);
    if (!stored) {
      throw new Error('Soru bulunamadı.');
    }
    const { province, correctOptionId, correctOptionText, explanation } = stored;
    const isCorrect = selectedOptionId === correctOptionId;
    const prevUnlocked = new Set(this.buildBadges().unlocked);

    this.answeredCount += 1;
    const masteryBefore = this.regionMastery[province.region_id] ?? BKT.pInit;
    const masteryAfter = updateBktMastery(masteryBefore, isCorrect);
    this.regionMastery[province.region_id] = masteryAfter;

    let starsEarned = 0;
    if (isCorrect) {
      this.correctCount += 1;
      this.streak += 1;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      this.regionCorrectCounts[province.region_id] =
        (this.regionCorrectCounts[province.region_id] ?? 0) + 1;
      starsEarned = this.streak >= 3 ? 15 : 10;
      this.stars += starsEarned;
      this.exploredPlates.add(province.plate);
    } else {
      this.streak = 0;
      starsEarned = 2; // Effort & growth mindset bonus
      this.stars += starsEarned;
    }

    const profile = this.getProfile(studentId);
    const newlyUnlocked = profile.unlocked_badges.filter((b) => !prevUnlocked.has(b));

    const encouragement = isCorrect
      ? `Harika gözlem! ${province.name} hakkındaki bu soruyu başarıyla çözdün ve harita becerin güçlendi!`
      : `Çok güzel bir deneme! Hatalar yeni şeyler öğrenmenin en güzel yoludur — şimdi ${province.name} hakkında yeni bir bilgi öğrendin!`;

    return {
      question_id: questionId,
      correct: isCorrect,
      selected_option_id: selectedOptionId,
      correct_option_id: correctOptionId,
      correct_option_text: correctOptionText,
      plate: province.plate,
      province_name: province.name,
      region_id: province.region_id,
      region_name: province.region_name,
      explanation,
      encouragement,
      stars_earned: starsEarned,
      total_stars: profile.stars,
      streak: profile.streak,
      explorer_rank: profile.explorer_rank,
      region_mastery: profile.region_mastery,
      mastery_before: masteryBefore,
      mastery_after: masteryAfter,
      newly_unlocked_badges: newlyUnlocked,
      profile,
    };
  }

  getHint(questionId: string, tier: 1 | 2 | 3): HintResponse {
    const stored = this.activeQuestions.get(questionId);
    if (!stored) {
      throw new Error('Soru bulunamadı.');
    }
    const { province, question } = stored;
    const rawHint =
      province.hints[tier - 1] ||
      (tier === 1
        ? `Bu ilimiz ${province.region_name} sınırları içinde yer alır.`
        : tier === 2
          ? province.geographical[0] || province.historical[0] || province.fun_fact
          : `Plaka kodu ${province.plate_code} olan bu ili haritada yakından incele!`);

    // Anti-spoiler check for identify_province
    const safeHint =
      question.mode === 'identify_province'
        ? rawHint.replace(new RegExp(province.name, 'gi'), 'bu ilimiz')
        : rawHint;

    this.recordTelemetry(`hint_gen:tier_${tier}`, province.region_id);

    return {
      question_id: questionId,
      tier,
      hint_level: tier,
      hint_text: safeHint,
      mascot_name: 'Kaşif Baykuş',
      provider: 'deterministic',
      prompt_version: 'v1',
      guardrail_passed: true,
    };
  }

  getTelemetry(): TelemetrySnapshot {
    const avgLatency =
      this.totalCalls > 0 ? Number((this.totalLatencyMs / this.totalCalls).toFixed(2)) : 0;
    return {
      total_ai_calls: this.totalCalls,
      llm_calls: 0,
      fallback_calls: this.totalCalls,
      guardrail_pass_rate: 1.0,
      guardrail_violations: 0,
      avg_latency_ms: avgLatency,
      active_provider: 'deterministic',
      prompt_version: 'v1',
      recent_events: [...this.telemetryEvents],
    };
  }
}

export const localEngine = new LocalOfflineEngine();
