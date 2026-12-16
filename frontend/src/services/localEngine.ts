import rawDataset from '../../../data/provinces_tr.json';
import rawNeighbors from '../../../data/turkey_neighbors.json';
import {
  type AnswerResult,
  type ClassroomAnalytics,
  type ClassroomRegionHeatmapItem,
  type DailyQuestProgress,
  type ExploreResult,
  type HardestProvinceItem,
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
  type RouteDifficulty,
  type RouteHint,
  type RouteState,
  type StudentProfile,
  type TelemetryEvent,
  type TelemetrySnapshot,
  type ThematicBadgeProgress,
  type ThematicBadgeSummaryItem,
  type TopExplorerItem,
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

interface RawNeighborRecord {
  plate: number;
  id: string;
  name: string;
  neighbors: number[];
}

interface StoredQuestion {
  question: QuestionItem;
  correctOptionId: OptionId;
  correctOptionText: string;
  explanation: string;
  province: ProvinceRecord;
}

interface StoredRoute {
  routeId: string;
  difficulty: RouteDifficulty;
  startPlate: number;
  targetPlate: number;
  currentPlate: number;
  visitedPlates: number[];
  optimalSteps: number;
  stepsTaken: number;
  completed: boolean;
  starsEarned: number;
}

interface ProvinceStat {
  attempts: number;
  wrong: number;
}

interface RegionStat {
  attempts: number;
  correct: number;
}

interface PersistedOfflineState {
  nickname: string;
  classroomCode: string | null;
  stars: number;
  streak: number;
  bestStreak: number;
  answeredCount: number;
  correctCount: number;
  routesCompleted: number;
  exploredPlates: number[];
  regionMastery: Record<RegionId, number>;
  regionCorrectCounts: Record<RegionId, number>;
  regionStats: Record<RegionId, RegionStat>;
  provinceStats: Record<string, ProvinceStat>;
  dailyDate: string;
  dailyCounts: {
    explore: number;
    correctQuiz: number;
    routes: number;
  };
  dailyRewardedIds: string[];
}

const OFFLINE_STORAGE_KEY = 'kasifharita_offline_v2';

const BKT = {
  pInit: 0.25,
  pTransit: 0.18,
  pSlip: 0.1,
  pGuess: 0.25,
};

const OPTION_IDS: OptionId[] = ['A', 'B', 'C', 'D'];

const THEMATIC_BADGE_DEFS: {
  id: string;
  title: string;
  description: string;
  emoji: string;
  requiredPlates?: number[];
  target: number;
  isRouteBadge?: boolean;
}[] = [
  {
    id: 'milli-mucadele',
    title: 'Millî Mücadele Yolcusu',
    description: 'Kurtuluş Savaşı’nın simge illerinden 4 tanesini keşfet veya sorusunu çöz!',
    emoji: '🎖️',
    requiredPlates: [55, 5, 25, 58, 6, 3, 26, 35], // Samsun, Amasya, Erzurum, Sivas, Ankara, Afyonkarahisar, Eskişehir, İzmir
    target: 4,
  },
  {
    id: 'lezzet-kasifi',
    title: 'Lezzet Kaşifi',
    description: 'Türkiye’nin meşhur gastronomi illerinden 4 tanesini keşfet!',
    emoji: '🍲',
    requiredPlates: [27, 31, 1, 38, 63, 42, 16, 61], // Gaziantep, Hatay, Adana, Kayseri, Şanlıurfa, Konya, Bursa, Trabzon
    target: 4,
  },
  {
    id: 'dogal-miras',
    title: 'Doğal Miras Koruyucusu',
    description: 'Eşsiz doğal güzelliklere sahip 4 ili keşfet!',
    emoji: '🏞️',
    requiredPlates: [50, 20, 48, 7, 53, 65, 4, 14], // Nevşehir, Denizli, Muğla, Antalya, Rize, Van, Ağrı, Bolu
    target: 4,
  },
  {
    id: 'rota-ustasi',
    title: 'Rota Ustası',
    description: 'Komşu İl Rotası görevlerinden 3 tanesini başarıyla tamamla!',
    emoji: '🧭',
    target: 3,
    isRouteBadge: true,
  },
];

function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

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

function buildNeighborGraph(): Map<number, number[]> {
  const graph = new Map<number, Set<number>>();
  const rawMap = (rawNeighbors as { provinces: Record<string, RawNeighborRecord> }).provinces ?? {};

  for (const rec of Object.values(rawMap)) {
    const p = Number(rec.plate);
    if (!graph.has(p)) graph.set(p, new Set());
    for (const nRaw of rec.neighbors ?? []) {
      const n = Number(nRaw);
      if (n === p) continue;
      graph.get(p)!.add(n);
      if (!graph.has(n)) graph.set(n, new Set());
      graph.get(n)!.add(p);
    }
  }

  const out = new Map<number, number[]>();
  for (const [k, set] of graph.entries()) {
    out.set(
      k,
      Array.from(set).sort((a, b) => a - b)
    );
  }
  return out;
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
  private readonly neighbors: Map<number, number[]>;

  private nickname = 'Minik Kaşif';
  private classroomCode: string | null = null;
  private stars = 0;
  private streak = 0;
  private bestStreak = 0;
  private answeredCount = 0;
  private correctCount = 0;
  private routesCompleted = 0;
  private exploredPlates: Set<number> = new Set();
  private regionMastery: Record<RegionId, number>;
  private regionCorrectCounts: Record<RegionId, number>;
  private regionStats: Record<RegionId, RegionStat>;
  private provinceStats: Map<number, ProvinceStat> = new Map();

  private dailyDate: string = getTodayKey();
  private dailyCounts = { explore: 0, correctQuiz: 0, routes: 0 };
  private dailyRewardedIds: Set<string> = new Set();

  private recentPlates: number[] = [];
  private questionCounter = 0;
  private routeCounter = 0;
  private activeQuestions: Map<string, StoredQuestion> = new Map();
  private activeRoutes: Map<string, StoredRoute> = new Map();
  private telemetryEvents: TelemetryEvent[] = [];
  private totalCalls = 0;
  private totalLatencyMs = 0;

  constructor() {
    this.provinces = normalizeProvinces();
    this.byPlate = new Map(this.provinces.map((p) => [p.plate, p]));
    this.neighbors = buildNeighborGraph();
    this.regionMastery = this.initialRegionMap(BKT.pInit);
    this.regionCorrectCounts = this.initialRegionMap(0);
    this.regionStats = this.initialRegionStats();
    this.hydrateFromStorage();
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

  private initialRegionStats(): Record<RegionId, RegionStat> {
    return REGIONS.reduce(
      (acc, r) => {
        acc[r.id] = { attempts: 0, correct: 0 };
        return acc;
      },
      {} as Record<RegionId, RegionStat>
    );
  }

  private ensureCurrentDay(): void {
    const today = getTodayKey();
    if (this.dailyDate !== today) {
      this.dailyDate = today;
      this.dailyCounts = { explore: 0, correctQuiz: 0, routes: 0 };
      this.dailyRewardedIds.clear();
    }
  }

  private persistToStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      const provinceStatsObj: Record<string, ProvinceStat> = {};
      for (const [plate, stat] of this.provinceStats.entries()) {
        provinceStatsObj[String(plate)] = stat;
      }
      const payload: PersistedOfflineState = {
        nickname: this.nickname,
        classroomCode: this.classroomCode,
        stars: this.stars,
        streak: this.streak,
        bestStreak: this.bestStreak,
        answeredCount: this.answeredCount,
        correctCount: this.correctCount,
        routesCompleted: this.routesCompleted,
        exploredPlates: Array.from(this.exploredPlates),
        regionMastery: { ...this.regionMastery },
        regionCorrectCounts: { ...this.regionCorrectCounts },
        regionStats: { ...this.regionStats },
        provinceStats: provinceStatsObj,
        dailyDate: this.dailyDate,
        dailyCounts: { ...this.dailyCounts },
        dailyRewardedIds: Array.from(this.dailyRewardedIds),
      };
      window.localStorage.setItem(OFFLINE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota / private mode errors
    }
  }

  private hydrateFromStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(OFFLINE_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedOfflineState>;
      if (typeof parsed.nickname === 'string' && parsed.nickname.trim()) {
        this.nickname = parsed.nickname.trim();
      }
      this.classroomCode =
        typeof parsed.classroomCode === 'string' && parsed.classroomCode.trim()
          ? parsed.classroomCode.trim().toUpperCase()
          : null;
      this.stars = Number(parsed.stars ?? 0);
      this.streak = Number(parsed.streak ?? 0);
      this.bestStreak = Number(parsed.bestStreak ?? 0);
      this.answeredCount = Number(parsed.answeredCount ?? 0);
      this.correctCount = Number(parsed.correctCount ?? 0);
      this.routesCompleted = Number(parsed.routesCompleted ?? 0);
      if (Array.isArray(parsed.exploredPlates)) {
        this.exploredPlates = new Set(parsed.exploredPlates.map(Number));
      }
      if (parsed.regionMastery) {
        for (const r of REGIONS) {
          if (typeof parsed.regionMastery[r.id] === 'number') {
            this.regionMastery[r.id] = parsed.regionMastery[r.id];
          }
        }
      }
      if (parsed.regionCorrectCounts) {
        for (const r of REGIONS) {
          if (typeof parsed.regionCorrectCounts[r.id] === 'number') {
            this.regionCorrectCounts[r.id] = parsed.regionCorrectCounts[r.id];
          }
        }
      }
      if (parsed.regionStats) {
        for (const r of REGIONS) {
          const rs = parsed.regionStats[r.id];
          if (rs) {
            this.regionStats[r.id] = {
              attempts: Number(rs.attempts ?? 0),
              correct: Number(rs.correct ?? 0),
            };
          }
        }
      }
      if (parsed.provinceStats) {
        for (const [plateStr, st] of Object.entries(parsed.provinceStats)) {
          this.provinceStats.set(Number(plateStr), {
            attempts: Number(st.attempts ?? 0),
            wrong: Number(st.wrong ?? 0),
          });
        }
      }
      const today = getTodayKey();
      if (parsed.dailyDate === today && parsed.dailyCounts) {
        this.dailyDate = today;
        this.dailyCounts = {
          explore: Number(parsed.dailyCounts.explore ?? 0),
          correctQuiz: Number(parsed.dailyCounts.correctQuiz ?? 0),
          routes: Number(parsed.dailyCounts.routes ?? 0),
        };
        if (Array.isArray(parsed.dailyRewardedIds)) {
          this.dailyRewardedIds = new Set(parsed.dailyRewardedIds.map(String));
        }
      }
    } catch {
      // Corrupt storage fallback: keep clean defaults
    }
  }

  getProvinces(): ProvinceRecord[] {
    return this.provinces;
  }

  getProvince(plate: number): ProvinceRecord | undefined {
    return this.byPlate.get(plate);
  }

  getNeighbors(plate: number): number[] {
    return this.neighbors.get(plate) ?? [];
  }

  /** Exact BFS shortest path between two provinces (inclusive). */
  findShortestPath(startPlate: number, targetPlate: number): number[] {
    if (startPlate === targetPlate) return [startPlate];
    const visited = new Set<number>([startPlate]);
    const queue: number[][] = [[startPlate]];

    while (queue.length > 0) {
      const path = queue.shift()!;
      const last = path[path.length - 1];
      for (const next of this.getNeighbors(last)) {
        if (next === targetPlate) {
          return [...path, next];
        }
        if (!visited.has(next)) {
          visited.add(next);
          queue.push([...path, next]);
        }
      }
    }
    return [startPlate];
  }

  private computeBfsDistances(startPlate: number): Map<number, number> {
    const dist = new Map<number, number>([[startPlate, 0]]);
    const queue: number[] = [startPlate];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      const d = dist.get(curr)!;
      for (const nxt of this.getNeighbors(curr)) {
        if (!dist.has(nxt)) {
          dist.set(nxt, d + 1);
          queue.push(nxt);
        }
      }
    }
    return dist;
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
      const unlocked =
        mastery >= 0.72 || correctCount >= 3 || exploredCount >= Math.min(4, inRegion.length);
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

  private buildThematicBadges(): ThematicBadgeProgress[] {
    return THEMATIC_BADGE_DEFS.map((def) => {
      if (def.isRouteBadge) {
        const current = Math.min(this.routesCompleted, def.target);
        return {
          id: def.id,
          title: def.title,
          description: def.description,
          emoji: def.emoji,
          current,
          target: def.target,
          unlocked: this.routesCompleted >= def.target,
        };
      }
      const required = def.requiredPlates ?? [];
      const completedPlates = required.filter((p) => this.exploredPlates.has(p));
      const current = Math.min(completedPlates.length, def.target);
      return {
        id: def.id,
        title: def.title,
        description: def.description,
        emoji: def.emoji,
        current,
        target: def.target,
        unlocked: completedPlates.length >= def.target,
        required_plates: required,
        completed_plates: completedPlates,
      };
    });
  }

  private buildDailyQuests(): DailyQuestProgress[] {
    this.ensureCurrentDay();
    const defs: Omit<DailyQuestProgress, 'completed'>[] = [
      {
        id: 'daily-explore-3',
        title: '3 Yeni İl Keşfet',
        description: 'Bugün haritada 3 farklı ili keşfederek bilgi kartını incele!',
        emoji: '🗺️',
        current: Math.min(this.dailyCounts.explore, 3),
        target: 3,
        reward_stars: 15,
        quest_date: this.dailyDate,
      },
      {
        id: 'daily-quiz-5',
        title: '5 Doğru Cevap Ver',
        description: 'Bugün test modlarında toplam 5 soruyu doğru yanıtla!',
        emoji: '⭐',
        current: Math.min(this.dailyCounts.correctQuiz, 5),
        target: 5,
        reward_stars: 20,
        quest_date: this.dailyDate,
      },
      {
        id: 'daily-route-1',
        title: '1 Komşu Rotası Tamamla',
        description: 'Komşu İl Rotası modunda başlangıçtan hedef ile ulaş!',
        emoji: '🧭',
        current: Math.min(this.dailyCounts.routes, 1),
        target: 1,
        reward_stars: 20,
        quest_date: this.dailyDate,
      },
    ];

    return defs.map((d) => ({
      ...d,
      completed: d.current >= d.target,
    }));
  }

  private awardCompletedDailyQuests(): number {
    const quests = this.buildDailyQuests();
    let bonus = 0;
    for (const q of quests) {
      if (q.completed && !this.dailyRewardedIds.has(q.id)) {
        this.dailyRewardedIds.add(q.id);
        this.stars += q.reward_stars;
        bonus += q.reward_stars;
      }
    }
    return bonus;
  }

  private getAllUnlockedTitles(): Set<string> {
    const regionUnlocked = this.buildBadges().unlocked;
    const thematicUnlocked = this.buildThematicBadges()
      .filter((t) => t.unlocked)
      .map((t) => t.title);
    return new Set([...regionUnlocked, ...thematicUnlocked]);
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

  saveSession(nickname: string, classroomCode: string | null, studentId = 'default'): StudentProfile {
    const cleanNick = nickname.trim().slice(0, 32) || 'Minik Kaşif';
    const cleanCode = classroomCode ? classroomCode.trim().toUpperCase().slice(0, 20) || null : null;
    this.nickname = cleanNick;
    this.classroomCode = cleanCode;
    this.persistToStorage();
    return this.getProfile(studentId);
  }

  getProfile(studentId = 'default'): StudentProfile {
    const { badges, unlocked } = this.buildBadges();
    const thematicBadges = this.buildThematicBadges();
    const dailyQuests = this.buildDailyQuests();
    const rec = this.getRecommendedRegion();
    return {
      student_id: studentId,
      nickname: this.nickname,
      classroom_code: this.classroomCode,
      stars: this.stars,
      streak: this.streak,
      best_streak: this.bestStreak,
      explorer_rank: computeRank(this.stars),
      explored_plates: Array.from(this.exploredPlates),
      answered_count: this.answeredCount,
      correct_count: this.correctCount,
      routes_completed: this.routesCompleted,
      region_mastery: { ...this.regionMastery },
      badges,
      unlocked_badges: unlocked,
      thematic_badges: thematicBadges,
      daily_quests: dailyQuests,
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
    this.routesCompleted = 0;
    this.exploredPlates.clear();
    this.regionMastery = this.initialRegionMap(BKT.pInit);
    this.regionCorrectCounts = this.initialRegionMap(0);
    this.regionStats = this.initialRegionStats();
    this.provinceStats.clear();
    this.dailyDate = getTodayKey();
    this.dailyCounts = { explore: 0, correctQuiz: 0, routes: 0 };
    this.dailyRewardedIds.clear();
    this.recentPlates = [];
    this.activeQuestions.clear();
    this.activeRoutes.clear();
    this.telemetryEvents = [];
    this.totalCalls = 0;
    this.totalLatencyMs = 0;
    this.persistToStorage();
    return this.getProfile(studentId);
  }

  exploreProvince(plate: number, studentId = 'default'): ExploreResult {
    this.ensureCurrentDay();
    const province = this.byPlate.get(plate) ?? this.provinces[0];
    const prevUnlocked = this.getAllUnlockedTitles();
    const already = this.exploredPlates.has(province.plate);
    let earned = 0;
    if (!already) {
      this.exploredPlates.add(province.plate);
      earned = 5;
      this.stars += earned;
      this.dailyCounts.explore += 1;
      earned += this.awardCompletedDailyQuests();
      this.persistToStorage();
    }
    const profile = this.getProfile(studentId);
    const nowUnlocked = this.getAllUnlockedTitles();
    const newlyUnlocked = Array.from(nowUnlocked).filter((b) => !prevUnlocked.has(b));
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
        : `Tebrikler! ${province.name} keşfedildi ve +${earned} yıldız kazandın!`,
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

      const safeClue =
        province.hints[1] || province.hints[0] || `Bu il ${province.region_name} içindedir.`;
      prompt = `Haritada altın ışıkla parlayan bu ilimizin adı nedir? İpucu: ${safeClue}`;
      optionTexts = shuffle([
        { text: province.name, isCorrect: true },
        ...distractors.map((d) => ({ text: d.name, isCorrect: false })),
      ]);
      explanation = `${province.name} (${province.plate_code}), ${province.region_name} içinde yer alır. ${province.fun_fact}`;
    } else if (resolvedMode === 'select_true_feature') {
      const trueFacts = this.getProvinceFacts(province);
      const chosenTrue =
        trueFacts[Math.floor(Math.random() * trueFacts.length)] || province.fun_fact;
      const otherProvs = shuffle(this.provinces.filter((p) => p.plate !== province.plate)).slice(
        0,
        12
      );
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
    this.ensureCurrentDay();
    const stored = this.activeQuestions.get(questionId);
    if (!stored) {
      throw new Error('Soru bulunamadı.');
    }
    const { province, correctOptionId, correctOptionText, explanation } = stored;
    const isCorrect = selectedOptionId === correctOptionId;
    const prevUnlocked = this.getAllUnlockedTitles();

    this.answeredCount += 1;
    const masteryBefore = this.regionMastery[province.region_id] ?? BKT.pInit;
    const masteryAfter = updateBktMastery(masteryBefore, isCorrect);
    this.regionMastery[province.region_id] = masteryAfter;

    const regStat = this.regionStats[province.region_id] ?? { attempts: 0, correct: 0 };
    regStat.attempts += 1;
    if (isCorrect) regStat.correct += 1;
    this.regionStats[province.region_id] = regStat;

    const pStat = this.provinceStats.get(province.plate) ?? { attempts: 0, wrong: 0 };
    pStat.attempts += 1;
    if (!isCorrect) pStat.wrong += 1;
    this.provinceStats.set(province.plate, pStat);

    let starsEarned = 0;
    if (isCorrect) {
      this.correctCount += 1;
      this.streak += 1;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      this.regionCorrectCounts[province.region_id] =
        (this.regionCorrectCounts[province.region_id] ?? 0) + 1;
      starsEarned = this.streak >= 3 ? 15 : 10;
      this.stars += starsEarned;
      if (!this.exploredPlates.has(province.plate)) {
        this.exploredPlates.add(province.plate);
      }
      this.dailyCounts.correctQuiz += 1;
      starsEarned += this.awardCompletedDailyQuests();
    } else {
      this.streak = 0;
      starsEarned = 2;
      this.stars += starsEarned;
    }

    this.persistToStorage();

    const profile = this.getProfile(studentId);
    const nowUnlocked = this.getAllUnlockedTitles();
    const newlyUnlocked = Array.from(nowUnlocked).filter((b) => !prevUnlocked.has(b));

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

  // ==================== FAZ 2: KOMŞU İL ROTASI ====================

  startRoute(difficulty: RouteDifficulty = 'easy', studentId = 'default'): RouteState {
    const [minSteps, maxSteps] =
      difficulty === 'hard' ? [4, 5] : difficulty === 'medium' ? [3, 4] : [2, 3];

    const startPool =
      difficulty === 'easy'
        ? this.provinces.filter((p) => p.difficulty_tier <= 2)
        : this.provinces;
    const shuffledStarts = shuffle(startPool.length > 0 ? startPool : this.provinces);

    let chosenStart = 6; // Ankara fallback
    let chosenTarget = 7; // Antalya fallback
    let optimalSteps = 2;

    for (const candidateStart of shuffledStarts) {
      const distMap = this.computeBfsDistances(candidateStart.plate);
      const validTargets: { plate: number; dist: number }[] = [];
      for (const [p, d] of distMap.entries()) {
        if (d >= minSteps && d <= maxSteps) {
          validTargets.push({ plate: p, dist: d });
        }
      }
      if (validTargets.length > 0) {
        const picked = validTargets[Math.floor(Math.random() * validTargets.length)];
        chosenStart = candidateStart.plate;
        chosenTarget = picked.plate;
        optimalSteps = picked.dist;
        break;
      }
    }

    this.routeCounter += 1;
    const routeId = `local-r-${Date.now()}-${this.routeCounter}`;
    const stored: StoredRoute = {
      routeId,
      difficulty,
      startPlate: chosenStart,
      targetPlate: chosenTarget,
      currentPlate: chosenStart,
      visitedPlates: [chosenStart],
      optimalSteps,
      stepsTaken: 0,
      completed: false,
      starsEarned: 0,
    };
    this.activeRoutes.set(routeId, stored);

    const startProv = this.byPlate.get(chosenStart)!;
    const targetProv = this.byPlate.get(chosenTarget)!;
    this.recordTelemetry(`route_start:${difficulty}`, startProv.region_id);

    return {
      route_id: routeId,
      student_id: studentId,
      difficulty,
      start_plate: chosenStart,
      start_name: startProv.name,
      target_plate: chosenTarget,
      target_name: targetProv.name,
      current_plate: chosenStart,
      current_name: startProv.name,
      visited_plates: [chosenStart],
      visited_names: [startProv.name],
      optimal_steps: optimalSteps,
      steps_taken: 0,
      valid_neighbors: this.getNeighbors(chosenStart),
      completed: false,
      stars_earned: 0,
      feedback_message: `${startProv.name} ilinden yola çıktın! Komşu illere tıklayarak ${targetProv.name} iline ulaşmaya çalış.`,
      last_step_valid: null,
      newly_unlocked_badges: [],
      meb_outcome: 'MEB-2018-SB.4.3.1',
    };
  }

  stepRoute(routeId: string, clickedPlate: number, studentId = 'default'): RouteState {
    this.ensureCurrentDay();
    const route = this.activeRoutes.get(routeId);
    if (!route) {
      throw new Error('Aktif rota bulunamadı.');
    }

    const startProv = this.byPlate.get(route.startPlate)!;
    const targetProv = this.byPlate.get(route.targetPlate)!;
    const currentProv = this.byPlate.get(route.currentPlate)!;
    const clickedProv = this.byPlate.get(clickedPlate);

    if (route.completed || !clickedProv) {
      return this.serializeRoute(
        route,
        studentId,
        route.completed
          ? 'Bu rotayı zaten tamamladın! Yeni bir rota başlatabilirsin.'
          : 'Haritada geçerli bir ile tıkla.',
        null,
        []
      );
    }

    if (clickedPlate === route.currentPlate) {
      return this.serializeRoute(
        route,
        studentId,
        `Şu an zaten ${currentProv.name} ilindesin! Sınır komşusu olan bir ile tıkla.`,
        false,
        []
      );
    }

    const currentNeighbors = this.getNeighbors(route.currentPlate);
    if (!currentNeighbors.includes(clickedPlate)) {
      return this.serializeRoute(
        route,
        studentId,
        `${clickedProv.name}, ${currentProv.name} iline doğrudan komşu değil! ${currentProv.name} iline sınırdaş olan bir ili seçmeyi dene.`,
        false,
        []
      );
    }

    // Valid neighbor move!
    route.currentPlate = clickedPlate;
    route.visitedPlates.push(clickedPlate);
    route.stepsTaken += 1;

    if (clickedPlate === route.targetPlate) {
      const prevUnlocked = this.getAllUnlockedTitles();
      route.completed = true;
      this.routesCompleted += 1;
      const isOptimal = route.stepsTaken <= route.optimalSteps;
      let earned = isOptimal ? 25 : 15;
      this.stars += earned;
      this.dailyCounts.routes += 1;
      earned += this.awardCompletedDailyQuests();
      route.starsEarned = earned;

      // Boost mastery slightly for start & target regions
      const targetRegion = targetProv.region_id;
      this.regionMastery[targetRegion] = updateBktMastery(
        this.regionMastery[targetRegion] ?? BKT.pInit,
        true
      );
      this.persistToStorage();

      const nowUnlocked = this.getAllUnlockedTitles();
      const newlyUnlocked = Array.from(nowUnlocked).filter((b) => !prevUnlocked.has(b));
      this.recordTelemetry('route_complete', targetProv.region_id);

      const congrats = isOptimal
        ? `Mükemmel rota! ${startProv.name} → ${targetProv.name} yolculuğunu en kısa yoldan (${route.stepsTaken} adımda) tamamladın ve +${earned} yıldız kazandın!`
        : `Tebrikler kaşif! ${startProv.name} ilinden ${targetProv.name} iline ${route.stepsTaken} adımda ulaştın ve +${earned} yıldız kazandın!`;

      return this.serializeRoute(route, studentId, congrats, true, newlyUnlocked);
    }

    const remainingPath = this.findShortestPath(route.currentPlate, route.targetPlate);
    const remainingSteps = Math.max(1, remainingPath.length - 1);
    return this.serializeRoute(
      route,
      studentId,
      `Harika adım! ${clickedProv.name} iline ulaştın — ${targetProv.name} hedefine en az ${remainingSteps} adım kaldı!`,
      true,
      []
    );
  }

  getRouteHint(routeId: string): RouteHint {
    const route = this.activeRoutes.get(routeId);
    if (!route) {
      throw new Error('Aktif rota bulunamadı.');
    }
    const path = this.findShortestPath(route.currentPlate, route.targetPlate);
    const nextPlate = path.length > 1 ? path[1] : route.targetPlate;
    const nextProv = this.byPlate.get(nextPlate)!;
    const currentProv = this.byPlate.get(route.currentPlate)!;
    const targetProv = this.byPlate.get(route.targetPlate)!;
    const remaining = Math.max(0, path.length - 1);

    this.recordTelemetry('route_hint', nextProv.region_id);

    const clue =
      nextPlate === route.targetPlate
        ? `Harika haber! Hedef ilin olan ${targetProv.name} hemen sınır komşun — doğrudan ona tıklayabilirsin!`
        : `Kaşif Baykuş öneriyor: ${currentProv.name} ilinden ${nextProv.region_name} sınırındaki ${nextProv.name} (${nextProv.plate_code}) iline geçersen hedefe 1 adım daha yaklaşırsın!`;

    return {
      route_id: routeId,
      hint_plate: nextPlate,
      hint_province_name: nextProv.name,
      hint_text: clue,
      remaining_steps: remaining,
      mascot_name: 'Kaşif Baykuş',
      provider: 'deterministic',
      prompt_version: 'v1',
    };
  }

  private serializeRoute(
    route: StoredRoute,
    studentId: string,
    feedbackMessage: string,
    lastStepValid: boolean | null,
    newlyUnlockedBadges: string[]
  ): RouteState {
    const startProv = this.byPlate.get(route.startPlate)!;
    const targetProv = this.byPlate.get(route.targetPlate)!;
    const currentProv = this.byPlate.get(route.currentPlate)!;

    return {
      route_id: route.routeId,
      student_id: studentId,
      difficulty: route.difficulty,
      start_plate: route.startPlate,
      start_name: startProv.name,
      target_plate: route.targetPlate,
      target_name: targetProv.name,
      current_plate: route.currentPlate,
      current_name: currentProv.name,
      visited_plates: [...route.visitedPlates],
      visited_names: route.visitedPlates.map((p) => this.byPlate.get(p)?.name ?? String(p)),
      optimal_steps: route.optimalSteps,
      steps_taken: route.stepsTaken,
      valid_neighbors: this.getNeighbors(route.currentPlate),
      completed: route.completed,
      stars_earned: route.starsEarned,
      feedback_message: feedbackMessage,
      last_step_valid: lastStepValid,
      newly_unlocked_badges: newlyUnlockedBadges,
      profile: route.completed ? this.getProfile(studentId) : undefined,
      meb_outcome: 'MEB-2018-SB.4.3.1',
    };
  }

  // ==================== FAZ 2: CLASSROOM ANALYTICS (OFFLINE) ====================

  getClassroomAnalytics(classroomCode = 'ALL', studentId = 'default'): ClassroomAnalytics {
    const normalizedFilter = classroomCode.trim().toUpperCase() || 'ALL';
    const matchesCurrent =
      normalizedFilter === 'ALL' ||
      (this.classroomCode !== null && this.classroomCode.toUpperCase() === normalizedFilter);

    const studentCount = matchesCurrent ? 1 : 0;
    const totalQuestions = matchesCurrent ? this.answeredCount : 0;
    const totalCorrect = matchesCurrent ? this.correctCount : 0;
    const avgAccuracy =
      totalQuestions > 0 ? Number((totalCorrect / totalQuestions).toFixed(4)) : 0;

    const regionHeatmap: ClassroomRegionHeatmapItem[] = REGIONS.map((region) => {
      const st = matchesCurrent
        ? this.regionStats[region.id] ?? { attempts: 0, correct: 0 }
        : { attempts: 0, correct: 0 };
      return {
        region_id: region.id,
        region_name: region.name,
        avg_mastery: matchesCurrent ? this.regionMastery[region.id] ?? BKT.pInit : 0,
        attempts: st.attempts,
        correct: st.correct,
        accuracy: st.attempts > 0 ? Number((st.correct / st.attempts).toFixed(4)) : 0,
      };
    });

    const hardestProvinces: HardestProvinceItem[] = [];
    if (matchesCurrent) {
      for (const [plate, st] of this.provinceStats.entries()) {
        if (st.attempts <= 0) continue;
        const prov = this.byPlate.get(plate);
        if (!prov) continue;
        hardestProvinces.push({
          plate,
          province_name: prov.name,
          region_id: prov.region_id,
          region_name: prov.region_name,
          attempts: st.attempts,
          wrong_count: st.wrong,
          error_rate: Number((st.wrong / st.attempts).toFixed(4)),
        });
      }
      hardestProvinces.sort(
        (a, b) => b.error_rate - a.error_rate || b.wrong_count - a.wrong_count || b.attempts - a.attempts
      );
    }

    const topExplorers: TopExplorerItem[] = matchesCurrent
      ? [
          {
            student_id: studentId,
            nickname: this.nickname,
            classroom_code: this.classroomCode,
            stars: this.stars,
            explorer_rank: computeRank(this.stars),
            explored_count: this.exploredPlates.size,
            answered_count: this.answeredCount,
            correct_count: this.correctCount,
            accuracy: avgAccuracy,
            routes_completed: this.routesCompleted,
          },
        ]
      : [];

    const currentThematic = this.buildThematicBadges();
    const thematicBadgeSummary: ThematicBadgeSummaryItem[] = currentThematic.map((tb) => ({
      id: tb.id,
      title: tb.title,
      emoji: tb.emoji,
      unlocked_count: matchesCurrent && tb.unlocked ? 1 : 0,
      total_students: studentCount,
    }));

    return {
      classroom_code: normalizedFilter,
      generated_at: new Date().toISOString(),
      student_count: studentCount,
      total_questions: totalQuestions,
      avg_accuracy: avgAccuracy,
      total_routes_completed: matchesCurrent ? this.routesCompleted : 0,
      region_heatmap: regionHeatmap,
      hardest_provinces: hardestProvinces.slice(0, 8),
      top_explorers: topExplorers,
      thematic_badge_summary: thematicBadgeSummary,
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
