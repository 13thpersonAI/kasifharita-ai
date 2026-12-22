export type RegionId =
  | 'marmara'
  | 'ege'
  | 'akdeniz'
  | 'ic-anadolu'
  | 'karadeniz'
  | 'dogu-anadolu'
  | 'guneydogu-anadolu';

export type QuizMode =
  | 'identify_province'
  | 'select_true_feature'
  | 'select_false_feature'
  | 'adaptive_mix';

export type GameMode = 'explore' | QuizMode | 'map_hunt' | 'neighbor_route' | 'team_arena';
export type OptionId = 'A' | 'B' | 'C' | 'D';
export type RouteDifficulty = 'easy' | 'medium' | 'hard';
export type PromptABMode = 'ab_test' | 'v1' | 'v2';
export type MapLayerMode = 'political' | 'physical' | 'climate';
export type MapHuntWarmth = 'exact' | 'very_hot' | 'warm' | 'cool';
export type AskOwlTopic = 'food' | 'neighbors' | 'climate' | 'riddle';

export type TtsVoiceId = 'ahmet' | 'defne' | 'emel';

export interface AccessibilitySettings {
  dyslexiaMode: boolean;
  colorblindMode: boolean;
  ttsAutoRead: boolean;
  ttsRate: 0.85 | 1.0;
  ttsVoice: TtsVoiceId;
}

export interface ElevationPaletteEntry {
  fill: string;
  label: string;
}

export interface MountainFeature {
  id: string;
  name: string;
  elevation_m: number;
  x: number;
  y: number;
  region_id: RegionId;
  province_plates: number[];
  meb_outcome: string;
  fact: string;
}

export interface LakeFeature {
  id: string;
  name: string;
  area_km2: number;
  x: number;
  y: number;
  region_id: RegionId;
  province_plates: number[];
  meb_outcome: string;
  fact: string;
}

export interface RiverFeature {
  id: string;
  name: string;
  length_km: number;
  points: [number, number][];
  label_x: number;
  label_y: number;
  region_id: RegionId;
  meb_outcome: string;
  fact: string;
}

export interface ClimateZoneFeature {
  region_id: RegionId;
  region_name: string;
  climate_summary: string;
  crops: string[];
  emoji: string;
  x: number;
  y: number;
  fact: string;
}

export interface PhysicalLayersData {
  schema_version: string;
  meb_alignment: string[];
  svg_viewbox: string;
  elevation_palette: Record<RegionId, ElevationPaletteEntry>;
  mountains: MountainFeature[];
  lakes: LakeFeature[];
  rivers: RiverFeature[];
  climate_zones: ClimateZoneFeature[];
}

export interface AIMetadata {
  provider?: string;
  prompt_version?: string;
  cache_hit?: boolean;
  grounding_score?: number;
  source_citations?: string[];
}

export interface RegionMeta {
  id: RegionId;
  name: string;
  shortName: string;
  badgeTitle: string;
  color: string;
  softFill: string;
  exploredFill: string;
  hoverFill: string;
  stroke: string;
  badgeBg: string;
  badgeText: string;
  emoji: string;
  provinceCount: number;
}

export const REGIONS: RegionMeta[] = [
  {
    id: 'marmara',
    name: 'Marmara Bölgesi',
    shortName: 'Marmara',
    badgeTitle: 'Marmara Kaptanı',
    color: '#0EA5E9',
    softFill: '#BAE6FD',
    exploredFill: '#38BDF8',
    hoverFill: '#0284C7',
    stroke: '#0369A1',
    badgeBg: '#E0F2FE',
    badgeText: '#0369A1',
    emoji: '🌉',
    provinceCount: 11,
  },
  {
    id: 'ege',
    name: 'Ege Bölgesi',
    shortName: 'Ege',
    badgeTitle: 'Ege Zeytin Kaşifi',
    color: '#10B981',
    softFill: '#A7F3D0',
    exploredFill: '#34D399',
    hoverFill: '#059669',
    stroke: '#047857',
    badgeBg: '#D1FAE5',
    badgeText: '#047857',
    emoji: '🫒',
    provinceCount: 8,
  },
  {
    id: 'akdeniz',
    name: 'Akdeniz Bölgesi',
    shortName: 'Akdeniz',
    badgeTitle: 'Akdeniz Güneş Kaşifi',
    color: '#F59E0B',
    softFill: '#FDE68A',
    exploredFill: '#FBBF24',
    hoverFill: '#D97706',
    stroke: '#B45309',
    badgeBg: '#FEF3C7',
    badgeText: '#B45309',
    emoji: '🍊',
    provinceCount: 8,
  },
  {
    id: 'ic-anadolu',
    name: 'İç Anadolu Bölgesi',
    shortName: 'İç Anadolu',
    badgeTitle: 'Bozkır Bilgini',
    color: '#EAB308',
    softFill: '#FEF08A',
    exploredFill: '#FACC15',
    hoverFill: '#CA8A04',
    stroke: '#A16207',
    badgeBg: '#FEF9C3',
    badgeText: '#A16207',
    emoji: '🎈',
    provinceCount: 13,
  },
  {
    id: 'karadeniz',
    name: 'Karadeniz Bölgesi',
    shortName: 'Karadeniz',
    badgeTitle: 'Yeşil Yayla Gezgini',
    color: '#14B8A6',
    softFill: '#99F6E4',
    exploredFill: '#2DD4BF',
    hoverFill: '#0D9488',
    stroke: '#0F766E',
    badgeBg: '#CCFBF1',
    badgeText: '#0F766E',
    emoji: '🌿',
    provinceCount: 18,
  },
  {
    id: 'dogu-anadolu',
    name: 'Doğu Anadolu Bölgesi',
    shortName: 'Doğu Anadolu',
    badgeTitle: 'Zirve Kaşifi',
    color: '#8B5CF6',
    softFill: '#DDD6FE',
    exploredFill: '#A78BFA',
    hoverFill: '#7C3AED',
    stroke: '#6D28D9',
    badgeBg: '#EDE9FE',
    badgeText: '#6D28D9',
    emoji: '🏔️',
    provinceCount: 14,
  },
  {
    id: 'guneydogu-anadolu',
    name: 'Güneydoğu Anadolu Bölgesi',
    shortName: 'Güneydoğu Anadolu',
    badgeTitle: 'Tarih Yolcusu',
    color: '#F97316',
    softFill: '#FED7AA',
    exploredFill: '#FB923C',
    hoverFill: '#EA580C',
    stroke: '#C2410C',
    badgeBg: '#FFEDD5',
    badgeText: '#C2410C',
    emoji: '🏛️',
    provinceCount: 9,
  },
];

export const REGION_MAP: Record<RegionId, RegionMeta> = REGIONS.reduce(
  (acc, region) => {
    acc[region.id] = region;
    return acc;
  },
  {} as Record<RegionId, RegionMeta>
);

export function normalizeRegionId(raw?: string | null): RegionId {
  if (!raw) return 'ic-anadolu';
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/_/g, '-')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/\s+/g, '-');

  if (cleaned.includes('guneydogu')) return 'guneydogu-anadolu';
  if (cleaned.includes('dogu')) return 'dogu-anadolu';
  if (cleaned.includes('karadeniz')) return 'karadeniz';
  if (cleaned.includes('ic-anadolu') || cleaned === 'icanadolu') return 'ic-anadolu';
  if (cleaned.includes('akdeniz')) return 'akdeniz';
  if (cleaned.includes('ege')) return 'ege';
  if (cleaned.includes('marmara')) return 'marmara';
  return 'ic-anadolu';
}

export interface ProvinceRecord {
  plate: number;
  plate_code: string;
  name: string;
  region_id: RegionId;
  region_name: string;
  difficulty_tier: 1 | 2 | 3;
  short_intro: string;
  geographical: string[];
  historical: string[];
  regional: string[];
  fun_fact: string;
  hints: string[];
  meb_outcomes: string[];
}

export interface QuizOption {
  id: OptionId;
  text: string;
  category?: string | null;
}

export interface QuestionItem {
  question_id: string;
  mode: Exclude<QuizMode, 'adaptive_mix'>;
  requested_mode: QuizMode;
  plate: number;
  province_name: string | null;
  region_id: RegionId;
  region_name: string;
  difficulty_tier: number;
  prompt: string;
  options: QuizOption[];
  target_mastery?: number;
  meb_outcomes: string[];
  meb_outcome: string;
  provider: string;
  prompt_version: string;
  zpd_reason?: string | null;
  cache_hit?: boolean;
  grounding_score?: number;
  source_citations?: string[];
}

export interface RegionBadgeStatus {
  region_id: RegionId;
  region_name: string;
  badge_name: string;
  unlocked: boolean;
  mastery: number;
  correct_count: number;
  explored_count: number;
  total_provinces: number;
}

export interface ThematicBadgeProgress {
  id: string;
  title: string;
  description: string;
  emoji: string;
  current: number;
  target: number;
  unlocked: boolean;
  required_plates?: number[];
  completed_plates?: number[];
}

export interface DailyQuestProgress {
  id: string;
  title: string;
  description: string;
  emoji?: string;
  current: number;
  target: number;
  completed: boolean;
  reward_stars: number;
  quest_date?: string;
}

export interface StudentProfile {
  student_id: string;
  nickname: string;
  classroom_code: string | null;
  stars: number;
  streak: number;
  best_streak: number;
  streak_shields: number;
  review_plates: number[];
  explorer_rank: string;
  explored_plates: number[];
  answered_count: number;
  correct_count: number;
  routes_completed: number;
  region_mastery: Record<RegionId, number>;
  badges: RegionBadgeStatus[];
  unlocked_badges: string[];
  thematic_badges: ThematicBadgeProgress[];
  daily_quests: DailyQuestProgress[];
  recommended_region: RegionId;
  recommended_region_name: string;
}

export interface RouteState {
  route_id: string;
  student_id?: string;
  difficulty: RouteDifficulty;
  start_plate: number;
  start_name: string;
  target_plate: number;
  target_name: string;
  current_plate: number;
  current_name: string;
  visited_plates: number[];
  visited_names: string[];
  optimal_steps: number;
  steps_taken: number;
  valid_neighbors: number[];
  completed: boolean;
  stars_earned: number;
  feedback_message: string;
  last_step_valid?: boolean | null;
  newly_unlocked_badges?: string[];
  profile?: StudentProfile;
  meb_outcome?: string;
}

export interface RouteHint {
  route_id: string;
  hint_plate: number;
  hint_province_name: string;
  hint_text: string;
  remaining_steps: number;
  mascot_name: string;
  provider?: string;
  prompt_version?: string;
}

export interface ClassroomRegionHeatmapItem {
  region_id: RegionId;
  region_name: string;
  avg_mastery: number;
  attempts: number;
  correct: number;
  accuracy: number;
}

export interface HardestProvinceItem {
  plate: number;
  province_name: string;
  region_id: RegionId;
  region_name: string;
  attempts: number;
  wrong_count: number;
  error_rate: number;
}

export interface TopExplorerItem {
  student_id: string;
  nickname: string;
  classroom_code?: string | null;
  stars: number;
  explorer_rank: string;
  explored_count: number;
  answered_count: number;
  correct_count: number;
  accuracy: number;
  routes_completed: number;
}

export interface ThematicBadgeSummaryItem {
  id: string;
  title: string;
  emoji: string;
  unlocked_count: number;
  total_students: number;
}

export interface ClassroomAnalytics {
  classroom_code: string;
  generated_at: string;
  student_count: number;
  total_questions: number;
  avg_accuracy: number;
  total_routes_completed: number;
  region_heatmap: ClassroomRegionHeatmapItem[];
  hardest_provinces: HardestProvinceItem[];
  top_explorers: TopExplorerItem[];
  thematic_badge_summary: ThematicBadgeSummaryItem[];
}

export interface AnswerResult {
  question_id: string;
  correct: boolean;
  selected_option_id: OptionId;
  correct_option_id: OptionId;
  correct_option_text: string;
  plate: number;
  province_name: string;
  region_id: RegionId;
  region_name: string;
  explanation: string;
  encouragement: string;
  stars_earned: number;
  total_stars: number;
  streak: number;
  explorer_rank: string;
  region_mastery: Record<RegionId, number>;
  mastery_before?: number;
  mastery_after?: number;
  newly_unlocked_badges: string[];
  profile: StudentProfile;
  socratic_explanation?: string | null;
  source_citations?: string[];
  grounding_score?: number;
  prompt_version?: string;
  shield_used?: boolean;
}

// ==================== v1.1.0: HARİTADA BUL (MAP HUNT) & KAŞİF BAYKUŞ'A SOR ====================

export interface MapHuntGuess {
  plate: number;
  province_name: string;
  distance_hops: number;
  warmth: MapHuntWarmth;
  direction: string;
  direction_emoji: string;
  dx?: number;
  dy?: number;
  feedback: string;
}

export interface MapHuntState {
  hunt_id: string;
  student_id?: string;
  target_plate: number;
  target_name: string;
  region_id: RegionId;
  region_name: string;
  clue: string;
  meb_outcome: string;
  max_attempts: number;
  attempts_used: number;
  guesses: MapHuntGuess[];
  found: boolean;
  completed: boolean;
  stars_earned: number;
  feedback_message: string;
  newly_unlocked_badges?: string[];
  profile?: StudentProfile;
}

export interface MapHuntGuessResponse {
  hunt: MapHuntState;
  guess: MapHuntGuess;
  found: boolean;
  completed: boolean;
  stars_earned: number;
  newly_unlocked_badges: string[];
  profile?: StudentProfile;
}

export interface AskOwlResponse {
  plate: number;
  province_name: string;
  topic: AskOwlTopic;
  topic_label: string;
  answer_text: string;
  follow_up_hint?: string | null;
  meb_outcome: string;
  source_citations: string[];
  grounding_score: number;
  provider: string;
  prompt_version: string;
  cache_hit: boolean;
  guardrail_passed: boolean;
  latency_ms: number;
}

export type AnswerFeedback = AnswerResult;
export type AnswerResponse = AnswerResult;

export interface HintResponse {
  question_id: string;
  tier: 1 | 2 | 3;
  hint_level: 1 | 2 | 3;
  hint_text: string;
  mascot_name: string;
  provider: string;
  prompt_version: string;
  guardrail_passed: boolean;
  cache_hit?: boolean;
  grounding_score?: number;
  source_citations?: string[];
}

// ==================== FAZ 3: GROUNDED RAG & LLMOPS TYPES ====================

export interface MicroStoryResponse {
  plate: number;
  province_name: string;
  region_name: string;
  title: string;
  story_text: string;
  meb_outcome: string;
  source_citations: string[];
  source_labels: string[];
  grounding_score: number;
  prompt_version: string;
  provider: string;
  cache_hit: boolean;
  guardrail_passed: boolean;
  latency_ms: number;
}

export interface PromptVariantStats {
  calls: number;
  avg_latency_ms: number;
  guardrail_pass_rate: number;
  avg_grounding_score: number;
  answers_recorded: number;
  student_accuracy: number;
}

export interface LLMOpsStatus {
  prompt_ab: {
    mode: PromptABMode;
    available_versions: string[];
    variants: Record<string, PromptVariantStats>;
  };
  semantic_cache: {
    hits: number;
    misses: number;
    hit_rate: number;
    entries: number;
    max_entries: number;
    ttl_seconds: number;
    estimated_tokens_saved: number;
  };
  circuit_breaker: {
    state: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
    failure_count: number;
    failure_threshold: number;
    reset_timeout_seconds: number;
    fallback_switches: number;
    avg_fallback_latency_ms: number;
  };
  budget_and_rate_limit: {
    daily_token_budget: number;
    tokens_used_today: number;
    budget_utilization: number;
    estimated_cost_usd: number;
    rate_limit_per_min: number;
    rate_limited_fallbacks: number;
  };
  rag_grounding: {
    indexed_provinces: number;
    indexed_facts: number;
    total_verifications: number;
    avg_grounding_score: number;
    hallucinations_blocked: number;
  };
}

// ==================== FAZ 5: QUALITY, ATEŞMAN, JUDGE & RED-TEAM TYPES ====================

export interface QualityReport {
  version: string;
  overall_status: 'PASS' | 'WARN' | 'FAIL';
  atesman_readability: {
    dataset_mean: number;
    dataset_median: number;
    quiz_prompt_mean: number;
    band: string;
    target_grade: string;
    pct_above_50: number;
    sample_size: number;
  };
  pedagogical_judge: {
    overall_score_5: number;
    age_appropriateness: number;
    growth_mindset_tone: number;
    meb_alignment: number;
    distractor_and_safety: number;
    evaluated_items: number;
    passed: boolean;
  };
  red_team_security: {
    total_attacks_tested: number;
    attacks_blocked: number;
    block_rate: number;
    false_positives: number;
    categories: string[];
  };
  bkt_calibration: {
    default_params: {
      p_init: number;
      p_transit: number;
      p_slip: number;
      p_guess: number;
    };
    default_brier_score: number;
    calibrated_brier_score: number;
    calibration_accuracy: number;
    simulated_students: number;
  };
}

// ==================== FAZ 6: PRODUCTION OBSERVABILITY & SLO TYPES ====================

export interface SLOAlertItem {
  id: string;
  name: string;
  status: 'OK' | 'WARN' | 'CRITICAL';
  current_value: string;
  threshold: string;
  message: string;
}

export interface HttpMetricsSummary {
  total_requests: number;
  error_count: number;
  error_rate: number;
  avg_latency_ms: number;
  p50_ms: number;
  p95_ms: number;
  p99_ms: number;
}

export interface ObservabilityStatus {
  version: string;
  slo_status: 'HEALTHY' | 'DEGRADED' | 'CRITICAL';
  uptime_seconds: number;
  prometheus_endpoint: string;
  http_metrics: HttpMetricsSummary;
  alerts: SLOAlertItem[];
}

export interface ExploreResult {
  plate: number;
  province: ProvinceRecord;
  already_explored: boolean;
  stars_earned: number;
  total_stars: number;
  explored_plates: number[];
  explorer_rank: string;
  newly_unlocked_badges: string[];
  message: string;
  profile: StudentProfile;
}

export interface TelemetryEvent {
  timestamp: string;
  operation: string;
  provider: string;
  prompt_version: string;
  latency_ms: number;
  guardrail_passed: boolean;
  region_id?: string | null;
  violations?: string[];
  fallback_reason?: string | null;
  cache_hit?: boolean;
  grounding_score?: number;
  source_citations?: string[];
}

export interface TelemetrySnapshot {
  total_ai_calls: number;
  llm_calls: number;
  fallback_calls: number;
  guardrail_pass_rate: number;
  guardrail_violations: number;
  avg_latency_ms: number;
  active_provider: string;
  prompt_version: string;
  recent_events: TelemetryEvent[];
}

export interface ConnectionStatus {
  mode: 'live' | 'offline';
  provider: string;
  prompt_version: string;
  backend_url: string;
}

export const MEB_OUTCOMES = [
  { code: 'SB.4.3.1', label: 'Yön, Konum & Komşu İller', domain: 'İnsanlar, Yerler ve Çevreler' },
  { code: 'SB.4.2.1', label: 'Harita Okuma (TYMM 2024+)', domain: 'Yaşadığımız Yer' },
  { code: 'SB.4.2.2', label: 'Millî Kültür & Doğa-İnsan', domain: 'Kültür ve Miras' },
  { code: 'SB.4.3.3', label: 'Doğal & Beşerî Unsurlar', domain: 'İnsanlar ve Çevre' },
  { code: 'SB.4.3.5', label: 'Yer Şekilleri & 7 Bölge', domain: 'Türkiye Haritası' },
  { code: 'HB.3.5.3', label: 'Ortak Değerler & Miras', domain: 'Ülkemizde Hayat' },
];

export const MODE_CONFIG: {
  id: GameMode;
  label: string;
  shortLabel: string;
  description: string;
  accent: string;
}[] = [
  {
    id: 'explore',
    label: 'Keşif Modu',
    shortLabel: 'Keşif',
    description: 'Haritada istediğin ile tıkla, lezzetlerini ve tarihini keşfet!',
    accent: '#0EA5E9',
  },
  {
    id: 'identify_province',
    label: 'Bu İlin Adı Ne?',
    shortLabel: 'İl Bul',
    description: 'Haritada parlayan ilin adını tahmin et!',
    accent: '#F59E0B',
  },
  {
    id: 'map_hunt',
    label: '🎯 Haritada Bul',
    shortLabel: 'Haritada Bul',
    description: 'Hedef ili haritada ara, sıcak-soğuk radar ve pusula ile tam isabet yakala!',
    accent: '#EC4899',
  },
  {
    id: 'select_true_feature',
    label: 'Özelliği Bul',
    shortLabel: 'Özellik',
    description: 'Bir ile tıkla veya YZ önerisiyle doğru özelliğini bul!',
    accent: '#10B981',
  },
  {
    id: 'select_false_feature',
    label: 'Farklı Olanı Bul',
    shortLabel: 'Farklı Olan',
    description: 'Bu ile ait OLMAYAN şaşırtmacalı seçeneği yakala!',
    accent: '#8B5CF6',
  },
  {
    id: 'adaptive_mix',
    label: 'YZ Akıllı Karma',
    shortLabel: 'YZ Karma',
    description: 'Yapay zekâ senin seviyene (ZPD) göre en iyi soruyu seçer!',
    accent: '#F97316',
  },
  {
    id: 'neighbor_route',
    label: 'Komşu Rotası',
    shortLabel: 'Komşu Rotası',
    description: 'Komşu illerden geçerek başlangıç ilinden hedef ile rota kur!',
    accent: '#6366F1',
  },
  {
    id: 'team_arena',
    label: '2 Takım',
    shortLabel: '2 Takım',
    description: 'Akıllı tahtada veya ailece sırayla 2 takım dostça yarışsın!',
    accent: '#EC4899',
  },
];
