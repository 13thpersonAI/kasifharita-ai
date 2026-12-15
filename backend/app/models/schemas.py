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


class StudentProfileResponse(BaseModel):
    """Student progression, BKT mastery vector, explorer passport, and rank."""

    student_id: str
    stars: int
    streak: int
    best_streak: int
    rank: str
    explorer_rank: str
    total_answered: int
    answered_count: int
    total_correct: int
    correct_count: int
    accuracy: float
    explored_plates: list[int]
    explored_count: int
    total_provinces: int
    region_mastery: dict[str, float]
    province_mastery: dict[int, float]
    badges: list[RegionBadgeStatus]
    unlocked_badges: list[str]
    recommended_region: str
    recommended_region_name: str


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
    explorer_rank: str
    region_mastery: dict[str, float]
    mastery_before: float
    mastery_after: float
    newly_unlocked_badges: list[str] = Field(default_factory=list)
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


class HealthResponse(BaseModel):
    """Response payload for GET /api/v1/health."""

    status: str = "ok"
    service: str
    version: str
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
