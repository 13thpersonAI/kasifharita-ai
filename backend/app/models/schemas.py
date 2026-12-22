"""Strict Pydantic v2 schemas for KaşifHarita AI Operational AI Backend."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

GameMode = Literal[
    "identify_province",
    "select_true_feature",
    "select_false_feature",
    "adaptive_mix",
]
ResolvedGameMode = Literal[
    "identify_province",
    "select_true_feature",
    "select_false_feature",
]
OptionId = Literal["A", "B", "C", "D"]


class RegionInfo(BaseModel):
    """Metadata for one of Turkey's 7 geographical regions."""

    model_config = ConfigDict(extra="allow")

    id: str
    name: str
    color: str = "#3B82F6"
    badge_name: Optional[str] = None
    description: Optional[str] = None
    emoji: Optional[str] = None


class ProvinceFeatures(BaseModel):
    """Structured MEB-aligned feature buckets for a province."""

    model_config = ConfigDict(extra="allow")

    geographical: list[str] = Field(default_factory=list)
    historical: list[str] = Field(default_factory=list)
    regional: list[str] = Field(default_factory=list)

    def all_tagged(self) -> list[tuple[str, str]]:
        """Return list of (category, feature_text) pairs across all categories."""
        items: list[tuple[str, str]] = []
        for cat in ("geographical", "historical", "regional"):
            for text in getattr(self, cat, []):
                cleaned = str(text).strip()
                if cleaned:
                    items.append((cat, cleaned))
        return items


class ProvinceInfo(BaseModel):
    """Curated MEB-grounded record for one of Turkey's 81 provinces."""

    model_config = ConfigDict(extra="allow")

    plate: int = Field(..., ge=1, le=81)
    plate_code: str = ""
    name: str
    region_id: str
    region_name: str = ""
    difficulty_tier: int = Field(default=1, ge=1, le=3)
    short_intro: str = ""
    geographical: list[str] = Field(default_factory=list)
    historical: list[str] = Field(default_factory=list)
    regional: list[str] = Field(default_factory=list)
    features: ProvinceFeatures = Field(default_factory=ProvinceFeatures)
    neighbors: list[str] = Field(default_factory=list)
    neighbor_plates: list[int] = Field(default_factory=list)
    hints: list[str] = Field(default_factory=list)
    fun_fact: Optional[str] = None
    summary: Optional[str] = None
    meb_outcomes: list[str] = Field(default_factory=list)
    icon: Optional[str] = None


class ProvincesResponse(BaseModel):
    """Response payload for GET /api/v1/provinces."""

    regions: list[RegionInfo]
    provinces: list[ProvinceInfo]


class NextQuestionRequest(BaseModel):
    """Request payload for POST /api/v1/game/next-question."""

    student_id: str = Field(..., min_length=1, max_length=128)
    mode: GameMode = "adaptive_mix"
    plate: Optional[int] = Field(default=None, ge=1, le=81)
    region_id: Optional[str] = None


class QuestionOption(BaseModel):
    """Single multiple-choice option (A, B, C, or D)."""

    id: OptionId
    text: str
    category: Optional[str] = None


class QuestionResponse(BaseModel):
    """Response payload for POST /api/v1/game/next-question."""

    question_id: str
    mode: ResolvedGameMode
    requested_mode: GameMode
    plate: int = Field(..., ge=1, le=81)
    province_name: Optional[str] = None
    region_id: str
    region_name: str
    difficulty_tier: int = Field(..., ge=1, le=3)
    prompt: str
    options: list[QuestionOption]
    target_mastery: float
    provider: str
    prompt_version: str
    meb_outcomes: list[str] = Field(default_factory=list)
    meb_outcome: str = "MEB-2018-SB.4.3.1"
    zpd_reason: Optional[str] = None
    cache_hit: bool = False
    grounding_score: float = 1.0
    source_citations: list[str] = Field(default_factory=list)


class AnswerRequest(BaseModel):
    """Request payload for POST /api/v1/game/answer."""

    student_id: str = Field(..., min_length=1, max_length=128)
    question_id: str = Field(..., min_length=1, max_length=128)
    selected_option_id: OptionId


class HintRequest(BaseModel):
    """Request payload for POST /api/v1/game/hint."""

    student_id: str = Field(..., min_length=1, max_length=128)
    question_id: str = Field(..., min_length=1, max_length=128)
    tier: int = Field(..., ge=1, le=3)


class HintResponse(BaseModel):
    """Response payload for POST /api/v1/game/hint."""

    question_id: str
    tier: int = Field(..., ge=1, le=3)
    hint_level: int = Field(..., ge=1, le=3)
    hint_text: str
    mascot_name: str = "Kaşif Baykuş"
    provider: str
    prompt_version: str
    guardrail_passed: bool = True
    cache_hit: bool = False
    grounding_score: float = 1.0
    source_citations: list[str] = Field(default_factory=list)


class RegionBadgeStatus(BaseModel):
    """Passport badge & mastery progress for a single geographical region."""

    region_id: str
    region_name: str
    badge_name: str
    unlocked: bool
    mastery: float
    correct_count: int
    explored_count: int
    total_provinces: int


class ThematicBadgeProgress(BaseModel):
    """Cross-region thematic explorer badge progress (Faz 2)."""

    id: str
    name: str
    description: str
    icon: str
    current: int
    target: int
    unlocked: bool


class DailyQuestProgress(BaseModel):
    """Auto-resetting daily mission progress & star reward status (Faz 2)."""

    id: str
    title: str
    current: int
    target: int
    reward_stars: int
    completed: bool


class StudentProfileResponse(BaseModel):
    """Student progression, BKT mastery vector, explorer passport, thematic badges & daily quests."""

    student_id: str
    nickname: str = "Minik Kaşif"
    classroom_code: Optional[str] = None
    stars: int
    streak: int
    best_streak: int
    streak_shields: int = 1
    rank: str
    explorer_rank: str
    total_answered: int
    answered_count: int
    total_correct: int
    correct_count: int
    routes_completed: int = 0
    accuracy: float
    explored_plates: list[int]
    explored_count: int
    total_provinces: int
    region_mastery: dict[str, float]
    province_mastery: dict[int, float]
    badges: list[RegionBadgeStatus]
    unlocked_badges: list[str]
    thematic_badges: list[ThematicBadgeProgress] = Field(default_factory=list)
    daily_quests: list[DailyQuestProgress] = Field(default_factory=list)
    review_plates: list[int] = Field(default_factory=list)
    recommended_region: str
    recommended_region_name: str


# Convenient alias for Faz 2 consumers
StudentProfile = StudentProfileResponse


class StudentSessionRequest(BaseModel):
    """Request payload for POST /api/v1/student/session (Zero-PII nickname + classroom)."""

    student_id: Optional[str] = Field(default=None, max_length=128)
    nickname: str = Field(..., min_length=1, max_length=64)
    classroom_code: Optional[str] = Field(default=None, max_length=32)


class AnswerResponse(BaseModel):
    """Response payload for POST /api/v1/game/answer."""

    question_id: str
    is_correct: bool
    correct: bool
    selected_option_id: OptionId
    correct_option_id: OptionId
    correct_option_text: str
    plate: int = Field(..., ge=1, le=81)
    province_name: str
    region_id: str
    region_name: str
    explanation: str
    feedback_message: str
    encouragement: str
    stars_earned: int
    total_stars: int
    streak: int
    shield_used: bool = False
    explorer_rank: str
    region_mastery: dict[str, float]
    mastery_before: float
    mastery_after: float
    newly_unlocked_badges: list[str] = Field(default_factory=list)
    socratic_explanation: Optional[str] = None
    source_citations: list[str] = Field(default_factory=list)
    grounding_score: float = 1.0
    prompt_version: str = "v1"
    profile: StudentProfileResponse


class ExploreResponse(BaseModel):
    """Response payload for POST /api/v1/student/{student_id}/explore/{plate}."""

    plate: int = Field(..., ge=1, le=81)
    province_name: str
    province: ProvinceInfo
    newly_explored: bool
    already_explored: bool
    stars_earned: int
    total_stars: int
    explored_plates: list[int]
    explorer_rank: str
    newly_unlocked_badges: list[str] = Field(default_factory=list)
    message: str
    profile: StudentProfileResponse


# --- Faz 2: Komşu İl Rotası (Neighbor Route Mode) Schemas ---


class RouteStartRequest(BaseModel):
    """Request payload for POST /api/v1/route/start."""

    student_id: str = Field(default="default", min_length=1, max_length=128)
    difficulty: Optional[int] = Field(default=None, ge=1, le=3)


class RouteStepRequest(BaseModel):
    """Request payload for POST /api/v1/route/step."""

    student_id: str = Field(default="default", min_length=1, max_length=128)
    route_id: str = Field(..., min_length=1, max_length=128)
    clicked_plate: int = Field(..., ge=1, le=81)


class RouteHintRequest(BaseModel):
    """Request payload for POST /api/v1/route/hint."""

    student_id: str = Field(default="default", min_length=1, max_length=128)
    route_id: str = Field(..., min_length=1, max_length=128)


class RouteStateResponse(BaseModel):
    """Response payload for Komşu İl Rotası start & step actions."""

    route_id: str
    start_plate: int = Field(..., ge=1, le=81)
    start_name: str
    target_plate: int = Field(..., ge=1, le=81)
    target_name: str
    current_plate: int = Field(..., ge=1, le=81)
    current_name: str
    visited_plates: list[int]
    optimal_hops: int
    steps_taken: int
    completed: bool
    is_valid_step: Optional[bool] = None
    meb_outcome: str = "SB.4.3.1"
    feedback_title: str
    feedback_message: str
    points_earned: int = 0
    hint_plate: Optional[int] = None
    profile: Optional[StudentProfileResponse] = None


class RouteHintResponse(BaseModel):
    """Response payload for POST /api/v1/route/hint."""

    hint_plate: int = Field(..., ge=1, le=81)
    hint_name: str
    region_name: str
    hint_text: str
    remaining_hops: int


# --- Faz 2: Teacher Classroom Analytics Schemas ---


class ClassroomRegionHeatmapItem(BaseModel):
    """Aggregated BKT mastery & accuracy metrics for a geographical region across a classroom."""

    region_id: str
    region_name: str
    avg_mastery: float
    total_attempts: int
    total_correct: int
    accuracy: float
    student_count: int


class HardestProvinceItem(BaseModel):
    """Province with the lowest accuracy across a classroom for targeted remediation."""

    plate: int = Field(..., ge=1, le=81)
    name: str
    region_id: str
    region_name: str
    attempts: int
    correct: int
    accuracy: float


class TopExplorerItem(BaseModel):
    """Leaderboard item for classroom teacher view (nickname only, Zero-PII)."""

    student_id: str
    nickname: str
    stars: int
    explored_count: int
    routes_completed: int
    accuracy: float
    rank: str


class ThematicBadgeSummaryItem(BaseModel):
    """Classroom-wide unlock summary for one thematic badge."""

    id: str
    name: str
    icon: str
    unlocked_count: int
    total_students: int
    unlock_rate: float


class ClassroomAnalyticsResponse(BaseModel):
    """Response payload for GET /api/v1/teacher/classroom/{classroom_code}/analytics."""

    classroom_code: str
    student_count: int
    total_questions_answered: int
    total_routes_completed: int
    avg_accuracy: float
    avg_explored_provinces: float
    region_heatmap: list[ClassroomRegionHeatmapItem]
    hardest_provinces: list[HardestProvinceItem]
    top_explorers: list[TopExplorerItem]
    thematic_badge_summary: list[ThematicBadgeSummaryItem]


# --- System & AIOps Schemas ---


class HealthResponse(BaseModel):
    """Response payload for GET /api/v1/health."""

    status: str = "ok"
    service: str
    version: str
    database: str = "sqlite"
    ai_provider: str
    prompt_version: str
    provinces_loaded: int
    regions_loaded: int


class TelemetryEventResponse(BaseModel):
    """Single AI operation event in AIOps telemetry."""

    timestamp: str
    operation: str
    provider: str
    prompt_version: str
    latency_ms: float
    guardrail_passed: bool
    region_id: Optional[str] = None
    violations: list[str] = Field(default_factory=list)
    fallback_reason: Optional[str] = None


class TelemetryResponse(BaseModel):
    """Response payload for GET /api/v1/ai-ops/telemetry."""

    total_ai_calls: int
    llm_calls: int
    fallback_calls: int
    guardrail_pass_rate: float
    guardrail_violations: int
    avg_latency_ms: float
    active_provider: str
    prompt_version: str
    recent_events: list[TelemetryEventResponse]


# --- Faz 3: Grounded Micro-Story, PromptOps & LLMOps Schemas ---


class AIMetadata(BaseModel):
    """Structured AI operational metadata attached to Faz 3 responses."""

    provider: str = "deterministic"
    prompt_version: str = "v1"
    latency_ms: float = 0.0
    guardrail_passed: bool = True
    cache_hit: bool = False
    grounding_score: float = 1.0
    source_citations: list[str] = Field(default_factory=list)


class MicroStoryRequest(BaseModel):
    """Request payload for POST /api/v1/ai/micro-story."""

    student_id: str = Field(default="default", min_length=1, max_length=128)
    plate: int = Field(..., ge=1, le=81)
    prompt_version: Optional[str] = Field(default=None, max_length=16)


class MicroStoryResponse(BaseModel):
    """Response payload for POST /api/v1/ai/micro-story (MEB-grounded 3-sentence story)."""

    plate: int = Field(..., ge=1, le=81)
    province_name: str
    region_id: str
    region_name: str
    title: str
    story_text: str
    mascot_name: str = "Kaşif Baykuş"
    meb_outcomes: list[str] = Field(default_factory=list)
    meb_outcome: str = "MEB-2018-SB.4.3.1"
    source_citations: list[str] = Field(default_factory=list)
    source_labels: list[str] = Field(default_factory=list)
    cited_facts: list[str] = Field(default_factory=list)
    grounding_score: float = 1.0
    grounding_passed: bool = True
    guardrail_passed: bool = True
    cache_hit: bool = False
    provider: str = "deterministic"
    prompt_version: str = "v1"
    latency_ms: float = 0.0
    ai_metadata: AIMetadata


class PromptExperimentRequest(BaseModel):
    """Request payload for POST /api/v1/ai-ops/prompt-experiment."""

    mode: Literal["ab_test", "v1", "v2"]


class PromptVariantStats(BaseModel):
    """Live per-variant metrics for PromptOps v1 vs v2 A/B experiments."""

    version: str
    calls: int = 0
    avg_latency_ms: float = 0.0
    guardrail_pass_rate: float = 1.0
    avg_grounding_score: float = 1.0
    answers_recorded: int = 0
    correct_answers: int = 0
    student_accuracy: float = 0.0


class PromptABStatus(BaseModel):
    """PromptOps A/B experiment configuration & live variant breakdown."""

    mode: str
    available_versions: list[str]
    variants: dict[str, PromptVariantStats]


class SemanticCacheStatus(BaseModel):
    """Semantic prompt cache utilization & token savings metrics."""

    hits: int
    misses: int
    hit_rate: float
    entries: int
    max_entries: int
    ttl_seconds: int
    estimated_tokens_saved: int


class CircuitBreakerStatus(BaseModel):
    """3-state circuit breaker resilience metrics & instant fallback latency."""

    state: Literal["CLOSED", "OPEN", "HALF_OPEN"]
    failure_threshold: int
    reset_timeout_seconds: float
    consecutive_failures: int
    failure_count: int = 0
    total_failures: int
    total_trips: int
    fallback_switches: int
    avg_fallback_ms: float
    avg_fallback_latency_ms: float = 0.0
    last_fallback_ms: float


class BudgetAndRateLimitStatus(BaseModel):
    """Daily token budget, Gemini 2.5 Flash cost estimation & per-student rate limiting."""

    daily_token_budget: int
    daily_tokens_used: int
    tokens_used_today: int = 0
    remaining_tokens: int
    budget_utilization: float
    prompt_tokens_total: int
    completion_tokens_total: int
    estimated_cost_usd: float
    rate_limit_per_min: int
    rate_limited_count: int
    rate_limited_fallbacks: int = 0
    budget_fallback_count: int
    budget_date: str


class RAGGroundingStatus(BaseModel):
    """MEB Grounded RAG index coverage & anti-hallucination verification metrics."""

    indexed_provinces: int
    indexed_facts: int
    min_grounding_score: float
    total_verifications: int
    passed_verifications: int
    grounding_pass_rate: float
    avg_grounding_score: float
    hallucinations_blocked: int


class LLMOpsStatusResponse(BaseModel):
    """Comprehensive Faz 3 LLMOps dashboard snapshot for GET /api/v1/ai-ops/llmops."""

    version: str
    active_provider: str
    prompt_ab: PromptABStatus
    semantic_cache: SemanticCacheStatus
    circuit_breaker: CircuitBreakerStatus
    budget_and_rate_limit: BudgetAndRateLimitStatus
    rag_grounding: RAGGroundingStatus


class PromptExperimentResponse(PromptABStatus):
    """Response payload for POST /api/v1/ai-ops/prompt-experiment (includes full llmops snapshot)."""

    llmops: Optional[LLMOpsStatusResponse] = None


class CacheClearResponse(BaseModel):
    """Response payload for POST /api/v1/ai-ops/cache/clear."""

    cleared_entries: int
    status: str = "ok"
    llmops: Optional[LLMOpsStatusResponse] = None


# --- Faz 4: Physical Geography & Climate Layers Schemas ---


class ElevationLegendItem(BaseModel):
    """Color and Turkish elevation label for a region in physical map mode."""

    fill: str
    label: str


class MountainFeature(BaseModel):
    """Notable mountain peak or range marker on Turkey's physical map."""

    id: str
    name: str
    elevation_m: int = Field(..., gt=0)
    x: float
    y: float
    region_id: str
    province_plates: list[int] = Field(default_factory=list)
    meb_outcome: str
    fact: str


class LakeFeature(BaseModel):
    """Notable lake marker on Turkey's physical map."""

    id: str
    name: str
    area_km2: int = Field(..., gt=0)
    x: float
    y: float
    region_id: str
    province_plates: list[int] = Field(default_factory=list)
    meb_outcome: str
    fact: str


class RiverFeature(BaseModel):
    """Notable river polyline and label coordinates on Turkey's physical map."""

    id: str
    name: str
    length_km: int = Field(..., gt=0)
    points: list[tuple[float, float]] = Field(..., min_length=2)
    label_x: float
    label_y: float
    region_id: str
    meb_outcome: str
    fact: str


class ClimateZoneFeature(BaseModel):
    """Regional climate zone and agricultural crops overlay item."""

    region_id: str
    region_name: str
    climate_summary: str
    crops: list[str] = Field(default_factory=list)
    emoji: str
    x: float
    y: float
    fact: str


class PhysicalLayersResponse(BaseModel):
    """Response payload for GET /api/v1/physical-layers."""

    schema_version: str
    meb_alignment: list[str]
    svg_viewbox: str
    elevation_palette: dict[str, ElevationLegendItem]
    mountains: list[MountainFeature]
    lakes: list[LakeFeature]
    rivers: list[RiverFeature]
    climate_zones: list[ClimateZoneFeature]


# --- Faz 5: AI Quality, Ateşman Readability, Judge, Red-Team & BKT Calibration Schemas ---


class AtesmanReadabilityReport(BaseModel):
    """Ateşman (1997) Turkish readability audit summary."""

    dataset_mean: float
    dataset_median: float
    quiz_prompt_mean: float
    band: str
    target_grade: str
    pct_above_50: float
    sample_size: int


class PedagogicalJudgeReport(BaseModel):
    """4-criterion Pedagogical Judge summary across all 7 Turkish regions."""

    overall_score_5: float
    age_appropriateness: float
    growth_mindset_tone: float
    meb_alignment: float
    distractor_and_safety: float
    evaluated_items: int
    passed: bool


class RedTeamSecurityReport(BaseModel):
    """Adversarial child-safety, prompt-injection, anti-spoiler, RAG & XSS audit summary."""

    total_attacks_tested: int
    attacks_blocked: int
    block_rate: float
    false_positives: int
    categories: list[str]


class BKTParamsSummary(BaseModel):
    """4-parameter Bayesian Knowledge Tracing configuration summary."""

    p_init: float
    p_transit: float
    p_slip: float
    p_guess: float


class BKTCalibrationReport(BaseModel):
    """BKT predictive calibration benchmark across 200 synthetic students."""

    default_params: BKTParamsSummary
    default_brier_score: float
    calibrated_brier_score: float
    calibration_accuracy: float
    simulated_students: int


class QualityReportResponse(BaseModel):
    """Comprehensive Faz 5 AI quality, safety & calibration report for GET /api/v1/ai-ops/quality-report."""

    version: str
    overall_status: Literal["PASS", "FAIL"]
    atesman_readability: AtesmanReadabilityReport
    pedagogical_judge: PedagogicalJudgeReport
    red_team_security: RedTeamSecurityReport
    bkt_calibration: BKTCalibrationReport


# --- Faz 6: Production Observability, SLO/Drift Alerts & Readiness Probe Schemas ---


class SLOAlertItem(BaseModel):
    """Single Operational AI SLO or model-drift alert rule evaluation."""

    id: str
    name: str
    status: Literal["OK", "WARN", "CRITICAL"]
    current_value: str
    threshold: str
    message: str


class HttpMetricsSummary(BaseModel):
    """HTTP Golden Signals summary (traffic, errors, latency percentiles)."""

    total_requests: int
    error_count: int
    error_rate: float
    avg_latency_ms: float
    p50_ms: float
    p95_ms: float
    p99_ms: float


class ObservabilityStatusResponse(BaseModel):
    """Production SRE & Operational AI observability snapshot for GET /api/v1/ai-ops/observability."""

    version: str
    slo_status: Literal["HEALTHY", "DEGRADED", "CRITICAL"]
    uptime_seconds: float
    prometheus_endpoint: str = "/metrics"
    http_metrics: HttpMetricsSummary
    alerts: list[SLOAlertItem]


class ReadinessResponse(BaseModel):
    """Production readiness probe response for GET /api/v1/ready."""

    ready: bool
    version: str
    checks: dict[str, bool]


# --- v1.1.0: Haritada Bul! (Pin-Drop Hot/Cold Radar) & Kaşif Baykuş'a Sor Schemas ---


MapHuntWarmth = Literal["bullseye", "very_hot", "warm", "cool"]
AskOwlTopic = Literal["food", "neighbors", "climate", "riddle"]


class MapHuntStartRequest(BaseModel):
    """Request payload for POST /api/v1/map-hunt/start."""

    student_id: str = Field(default="default", min_length=1, max_length=128)
    region_id: Optional[str] = None
    plate: Optional[int] = Field(default=None, ge=1, le=81)


class MapHuntGuessRequest(BaseModel):
    """Request payload for POST /api/v1/map-hunt/guess."""

    student_id: str = Field(default="default", min_length=1, max_length=128)
    hunt_id: str = Field(..., min_length=1, max_length=128)
    clicked_plate: int = Field(..., ge=1, le=81)


class MapHuntGuessItem(BaseModel):
    """Single pin-drop guess recorded during a Haritada Bul! radar hunt."""

    clicked_plate: int = Field(..., ge=1, le=81)
    clicked_name: str
    hops: int = Field(..., ge=0)
    warmth: MapHuntWarmth
    direction_tr: str


class MapHuntStateResponse(BaseModel):
    """Response payload for POST /api/v1/map-hunt/start."""

    hunt_id: str
    target_plate: int = Field(..., ge=1, le=81)
    target_name: str
    region_id: str
    region_name: str
    clue_text: str
    meb_outcome: str = "MEB-2018-SB.4.3.1"
    attempts: int = 0
    max_attempts: int = 4
    completed: bool = False
    found: bool = False
    guesses: list[MapHuntGuessItem] = Field(default_factory=list)
    points_earned: int = 0


class MapHuntGuessResponse(MapHuntStateResponse):
    """Response payload for POST /api/v1/map-hunt/guess."""

    clicked_plate: int = Field(..., ge=1, le=81)
    clicked_name: str
    warmth: MapHuntWarmth
    hops: int = Field(..., ge=0)
    direction_tr: str
    feedback_message: str
    profile: StudentProfileResponse


class AskOwlRequest(BaseModel):
    """Request payload for POST /api/v1/ai/ask-owl (safe bounded curiosity API)."""

    student_id: str = Field(default="default", min_length=1, max_length=128)
    plate: int = Field(..., ge=1, le=81)
    topic: AskOwlTopic


class AskOwlResponse(BaseModel):
    """Response payload for POST /api/v1/ai/ask-owl (100% MEB-grounded & cached)."""

    plate: int = Field(..., ge=1, le=81)
    province_name: str
    topic: AskOwlTopic
    question_label: str
    answer_text: str
    follow_up_hint: str
    source_labels: list[str] = Field(default_factory=list)
    grounding_score: float = 1.0
    cache_hit: bool = False
    guardrail_passed: bool = True
    latency_ms: float = 0.0


TtsVoiceId = Literal["ahmet", "emel", "defne"]


class TtsRequest(BaseModel):
    """Request payload for POST /api/v1/ai/tts (Turkish neural speech synthesis)."""

    text: str = Field(..., min_length=1, max_length=2500)
    rate: float = Field(default=1.0, ge=0.5, le=1.5)
    voice: TtsVoiceId = Field(default="ahmet")


class TtsPrefetchRequest(BaseModel):
    """Low-priority speculative prefetch request for hover-intent or upcoming chunks."""

    texts: list[str] = Field(..., min_length=1, max_length=4)
    voice: TtsVoiceId = Field(default="ahmet")
