"""Adaptive Game Engine: BKT mastery tracking, ZPD selection, SQLite persistence, badges, quests & classroom analytics."""

from __future__ import annotations

import csv
import dataclasses
import io
import json
import random
import re
import threading
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import select

from app.ai.bkt import (
    DEFAULT_BKT_PARAMS,
    recommend_adaptive_mode,
    select_zpd_province,
    target_difficulty_tier,
    update_mastery,
)
from app.ai.guardrails import (
    check_anti_spoiler,
    check_child_safety,
    sanitize_user_text,
    turkish_lower,
)
from app.ai.llmops import (
    CircuitBreaker,
    LLMOpsManager,
    SemanticPromptCache,
    TokenBudgetAndRateLimiter,
)
from app.ai.prompt_registry import PromptABRouter
from app.ai.providers import (
    BaseAIProvider,
    GeneratedQuestionPayload,
    record_hint_telemetry,
    record_micro_story_telemetry,
    record_question_telemetry,
)
from app.ai.rag import GroundedFact, GroundedMEBRetriever
from app.ai.telemetry import TelemetryManager
from app.db.database import DatabaseManager
from app.db.models import (
    QuestionHistoryORM,
    StudentExploredORM,
    StudentORM,
    StudentProvinceStatORM,
    StudentRegionMasteryORM,
    utc_now_iso,
)
from app.models.schemas import (
    AIMetadata,
    AnswerResponse,
    AskOwlResponse,
    AskOwlTopic,
    ClassroomAnalyticsResponse,
    ClassroomRegionHeatmapItem,
    DailyQuestProgress,
    ExploreResponse,
    GameMode,
    HardestProvinceItem,
    HintResponse,
    MicroStoryResponse,
    OptionId,
    PhysicalLayersResponse,
    ProvinceInfo,
    QuestionResponse,
    RegionBadgeStatus,
    ResolvedGameMode,
    StudentProfileResponse,
    ThematicBadgeProgress,
    ThematicBadgeSummaryItem,
    TopExplorerItem,
)
from app.services.data_loader import ProvinceRepository, load_physical_layers

# Progressive explorer ranks aligned with MEB & SDT gamification
RANK_THRESHOLDS: tuple[tuple[int, str], ...] = (
    (350, "Türkiye Ustası"),
    (200, "Anadolu Bilgini"),
    (100, "Bölge Kaşifi"),
    (40, "Meraklı Kaşif"),
    (0, "Minik Gezgin"),
)

BADGE_MASTERY_THRESHOLD = 0.65
BADGE_CORRECT_THRESHOLD = 3
EXPLORE_STAR_REWARD = 5
CORRECT_STAR_REWARD = 15
STREAK_BONUS_STARS = 5
ROUTE_BKT_NUDGE = 0.03
MAX_STREAK_SHIELDS = 2
STREAK_SHIELD_EARN_INTERVAL = 5

ASK_OWL_QUESTION_LABELS: dict[str, str] = {
    "food": "🍽️ Ne yenir & ne meşhur?",
    "neighbors": "🧭 Komşuları kimler?",
    "climate": "🌦️ İklimi & doğası nasıl?",
    "riddle": "🧩 Bana bu ilden bilmece sor!",
}

# Amasya(5), Ankara(6), Afyonkarahisar(3), Çanakkale(17), Erzurum(25), İzmir(35), Samsun(55), Sivas(58)
MILLI_MUCADELE_PLATES: frozenset[int] = frozenset({3, 5, 6, 17, 25, 35, 55, 58})

THEMATIC_BADGE_SPECS: tuple[dict[str, object], ...] = (
    {
        "id": "milli-mucadele",
        "name": "Millî Mücadele Yolcusu",
        "description": "Millî Mücadele'nin izlerini taşıyan en az 3 ili keşfet.",
        "icon": "landmark",
        "target": 3,
    },
    {
        "id": "lezzet-kasifi",
        "name": "Lezzet Kaşifi",
        "description": "Yöresel lezzetler ve kültürle ilgili 3 soruyu doğru cevapla.",
        "icon": "utensils",
        "target": 3,
    },
    {
        "id": "dogal-miras",
        "name": "Doğal Miras Koruyucusu",
        "description": "Türkiye'nin coğrafi güzellikleriyle ilgili 3 soruyu doğru cevapla.",
        "icon": "mountain",
        "target": 3,
    },
    {
        "id": "rota-ustasi",
        "name": "Rota Ustası",
        "description": "En az 1 Komşu İl Rotası görevini başarıyla tamamla.",
        "icon": "compass",
        "target": 1,
    },
)

DAILY_QUEST_SPECS: tuple[dict[str, object], ...] = (
    {
        "id": "explore_3",
        "title": "Haritada 3 yeni il keşfet",
        "target": 3,
        "reward_stars": 25,
    },
    {
        "id": "correct_2",
        "title": "2 soruyu doğru cevapla",
        "target": 2,
        "reward_stars": 20,
    },
    {
        "id": "route_1",
        "title": "1 Komşu İl Rotası tamamla",
        "target": 1,
        "reward_stars": 30,
    },
)


def today_iso() -> str:
    """Return current UTC date string in YYYY-MM-DD format."""
    return datetime.now(timezone.utc).date().isoformat()


def compute_rank(stars: int) -> str:
    """Map total earned explorer stars to the learner's explorer rank."""
    for threshold, rank_name in RANK_THRESHOLDS:
        if stars >= threshold:
            return rank_name
    return "Minik Gezgin"


def normalize_region_id(region_id: Optional[str]) -> Optional[str]:
    """Normalize minor region ID formatting variations (e.g. underscore vs hyphen)."""
    if not region_id:
        return None
    return region_id.strip().lower().replace("_", "-")


def sanitize_nickname(nickname: Optional[str]) -> str:
    """Sanitize a Zero-PII explorer nickname (XSS/SQLi stripped, trimmed, max 32 chars)."""
    return sanitize_user_text(nickname, max_len=32, default="Minik Kaşif")


def normalize_classroom_code(classroom_code: Optional[str]) -> Optional[str]:
    """Sanitize and normalize classroom code to stripped uppercase (or None if blank)."""
    if not classroom_code:
        return None
    sanitized = sanitize_user_text(classroom_code, max_len=24, default="")
    if not sanitized:
        return None
    # Restrict classroom codes to safe alphanumeric / hyphen / underscore tokens
    safe_chars = "".join(
        ch for ch in sanitized.upper() if ch.isalnum() or ch in ("-", "_")
    )[:24]
    return safe_chars or None


@dataclass
class ActiveQuestionRecord:
    """In-memory active question tracked until the student submits an answer."""

    question_id: str
    student_id: str
    requested_mode: GameMode
    payload: GeneratedQuestionPayload
    answered: bool = False
    cached_answer: Optional[AnswerResponse] = None


@dataclass
class ProvinceStatRecord:
    """Per-student per-province attempt and accuracy counters."""

    attempts: int = 0
    correct: int = 0
    mastery: float = DEFAULT_BKT_PARAMS.p_init


@dataclass
class StudentState:
    """Per-student adaptive learning state (Zero-PII anonymous session ID)."""

    student_id: str
    nickname: str = "Minik Kaşif"
    classroom_code: Optional[str] = None
    stars: int = 0
    streak: int = 0
    best_streak: int = 0
    streak_shields: int = 1
    total_answered: int = 0
    total_correct: int = 0
    routes_completed: int = 0
    regional_correct: int = 0
    geographical_correct: int = 0
    historical_correct: int = 0
    daily_date: str = field(default_factory=today_iso)
    daily_explored: int = 0
    daily_correct: int = 0
    daily_routes: int = 0
    daily_claimed: set[str] = field(default_factory=set)
    question_counter: int = 0
    explored_plates: set[int] = field(default_factory=set)
    recent_plates: list[int] = field(default_factory=list)
    region_mastery: dict[str, float] = field(default_factory=dict)
    province_mastery: dict[int, float] = field(default_factory=dict)
    province_stats: dict[int, ProvinceStatRecord] = field(default_factory=dict)
    region_correct_counts: dict[str, int] = field(default_factory=dict)
    region_attempts: dict[str, int] = field(default_factory=dict)
    unlocked_badge_region_ids: set[str] = field(default_factory=set)


class GameEngine:
    """Coordinates BKT, ZPD selection, AI generation, guardrails, SQLite persistence & analytics."""

    def __init__(
        self,
        *,
        repository: ProvinceRepository,
        ai_provider: BaseAIProvider,
        telemetry: TelemetryManager,
        prompt_version: str = "v1",
        seed: Optional[int] = None,
        db: Optional[DatabaseManager] = None,
        llmops: Optional[LLMOpsManager] = None,
        physical_layers: Optional[PhysicalLayersResponse] = None,
    ) -> None:
        self._repo = repository
        self._ai = ai_provider
        self._telemetry = telemetry
        self._prompt_version = prompt_version
        self._db = db
        self._physical_layers = physical_layers
        self._rng = random.Random(seed) if seed is not None else random.Random()
        self._lock = threading.Lock()
        self._students: dict[str, StudentState] = {}
        self._active_questions: dict[str, ActiveQuestionRecord] = {}
        self._province_by_name: dict[str, ProvinceInfo] = {
            turkish_lower(prov.name): prov for prov in self._repo.provinces
        }
        if llmops is not None:
            self._llmops = llmops
        else:
            default_ab_mode = (
                prompt_version if prompt_version in ("v1", "v2") else "ab_test"
            )
            self._llmops = LLMOpsManager(
                prompt_router=PromptABRouter(mode=default_ab_mode),
                cache=SemanticPromptCache(),
                circuit_breaker=CircuitBreaker(),
                budget_limiter=TokenBudgetAndRateLimiter(),
                rag_retriever=GroundedMEBRetriever(repository),
            )

    @property
    def llmops(self) -> LLMOpsManager:
        """Expose the wired Faz 3 LLMOpsManager facade."""
        return self._llmops

    def _find_province_by_name(self, name: str) -> Optional[ProvinceInfo]:
        norm = turkish_lower((name or "").strip())
        if not norm:
            return None
        return self._province_by_name.get(norm)

    def _new_empty_state(self, student_id: str) -> StudentState:
        initial_mastery = {r.id: DEFAULT_BKT_PARAMS.p_init for r in self._repo.regions}
        initial_correct = {r.id: 0 for r in self._repo.regions}
        initial_attempts = {r.id: 0 for r in self._repo.regions}
        return StudentState(
            student_id=student_id,
            daily_date=today_iso(),
            region_mastery=initial_mastery,
            region_correct_counts=initial_correct,
            region_attempts=initial_attempts,
        )

    def _load_student_from_db(self, student_id: str) -> Optional[StudentState]:
        if self._db is None:
            return None
        with self._db.read_session() as session:
            row = session.get(StudentORM, student_id)
            if row is None:
                return None

            state = self._new_empty_state(student_id)
            state.nickname = row.nickname or "Minik Kaşif"
            state.classroom_code = row.classroom_code
            state.stars = int(row.stars)
            state.streak = int(row.streak)
            state.best_streak = int(row.best_streak)
            state.streak_shields = (
                int(row.streak_shields) if row.streak_shields is not None else 1
            )
            state.total_answered = int(row.questions_answered)
            state.total_correct = int(row.correct_answers)
            state.routes_completed = int(row.routes_completed)
            state.regional_correct = int(row.regional_correct)
            state.geographical_correct = int(row.geographical_correct)
            state.historical_correct = int(row.historical_correct)
            state.daily_date = row.daily_date or today_iso()
            state.daily_explored = int(row.daily_explored)
            state.daily_correct = int(row.daily_correct)
            state.daily_routes = int(row.daily_routes)
            try:
                claimed = json.loads(row.daily_claimed_json or "[]")
                state.daily_claimed = {str(item) for item in claimed}
            except (TypeError, ValueError):
                state.daily_claimed = set()
            state.question_counter = state.total_answered

            reg_rows = (
                session.execute(
                    select(StudentRegionMasteryORM).where(
                        StudentRegionMasteryORM.student_id == student_id
                    )
                )
                .scalars()
                .all()
            )
            for reg in reg_rows:
                state.region_mastery[reg.region_id] = float(reg.mastery)
                state.region_correct_counts[reg.region_id] = int(reg.correct_count)
                state.region_attempts[reg.region_id] = int(reg.attempts)
                if (
                    reg.mastery >= BADGE_MASTERY_THRESHOLD
                    or reg.correct_count >= BADGE_CORRECT_THRESHOLD
                ):
                    state.unlocked_badge_region_ids.add(reg.region_id)

            exp_rows = (
                session.execute(
                    select(StudentExploredORM).where(
                        StudentExploredORM.student_id == student_id
                    )
                )
                .scalars()
                .all()
            )
            state.explored_plates = {int(e.plate) for e in exp_rows}

            prov_rows = (
                session.execute(
                    select(StudentProvinceStatORM).where(
                        StudentProvinceStatORM.student_id == student_id
                    )
                )
                .scalars()
                .all()
            )
            for pstat in prov_rows:
                state.province_mastery[int(pstat.plate)] = float(pstat.mastery)
                state.province_stats[int(pstat.plate)] = ProvinceStatRecord(
                    attempts=int(pstat.attempts),
                    correct=int(pstat.correct),
                    mastery=float(pstat.mastery),
                )

            return state

    def _persist_student_to_db(
        self,
        state: StudentState,
        *,
        touched_regions: Optional[set[str]] = None,
        newly_explored_plates: Optional[set[int]] = None,
        touched_plates: Optional[set[int]] = None,
        history_entry: Optional[QuestionHistoryORM] = None,
        sync_all_regions: bool = False,
    ) -> None:
        """Persist student progression & child tables atomically into SQLite."""
        if self._db is None:
            return
        now = utc_now_iso()
        with self._db.session() as session:
            row = session.get(StudentORM, state.student_id)
            created_new = row is None
            if row is None:
                row = StudentORM(
                    student_id=state.student_id,
                    created_at=now,
                    updated_at=now,
                )
                session.add(row)

            row.nickname = state.nickname
            row.classroom_code = state.classroom_code
            row.stars = state.stars
            row.streak = state.streak
            row.best_streak = state.best_streak
            row.streak_shields = state.streak_shields
            row.questions_answered = state.total_answered
            row.correct_answers = state.total_correct
            row.routes_completed = state.routes_completed
            row.regional_correct = state.regional_correct
            row.geographical_correct = state.geographical_correct
            row.historical_correct = state.historical_correct
            row.daily_date = state.daily_date
            row.daily_explored = state.daily_explored
            row.daily_correct = state.daily_correct
            row.daily_routes = state.daily_routes
            row.daily_claimed_json = json.dumps(sorted(state.daily_claimed))
            row.updated_at = now
            session.flush()

            regions_to_save = (
                set(state.region_mastery.keys())
                if (created_new or sync_all_regions)
                else set(touched_regions or ())
            )
            for region_id in regions_to_save:
                reg_row = session.get(
                    StudentRegionMasteryORM, (state.student_id, region_id)
                )
                if reg_row is None:
                    reg_row = StudentRegionMasteryORM(
                        student_id=state.student_id,
                        region_id=region_id,
                    )
                    session.add(reg_row)
                reg_row.mastery = float(
                    state.region_mastery.get(region_id, DEFAULT_BKT_PARAMS.p_init)
                )
                reg_row.correct_count = int(state.region_correct_counts.get(region_id, 0))
                reg_row.attempts = int(state.region_attempts.get(region_id, 0))

            plates_to_explore = (
                set(state.explored_plates)
                if created_new
                else set(newly_explored_plates or ())
            )
            for plate in plates_to_explore:
                exp_row = session.get(StudentExploredORM, (state.student_id, plate))
                if exp_row is None:
                    session.add(
                        StudentExploredORM(
                            student_id=state.student_id,
                            plate=plate,
                            explored_at=now,
                        )
                    )

            for plate in set(touched_plates or ()):
                stat = state.province_stats.get(plate)
                if stat is None:
                    continue
                p_row = session.get(StudentProvinceStatORM, (state.student_id, plate))
                if p_row is None:
                    p_row = StudentProvinceStatORM(
                        student_id=state.student_id,
                        plate=plate,
                    )
                    session.add(p_row)
                p_row.attempts = stat.attempts
                p_row.correct = stat.correct
                p_row.mastery = stat.mastery
                p_row.last_seen_at = now

            if history_entry is not None:
                session.add(history_entry)

    def _ensure_daily_date(self, state: StudentState) -> bool:
        """Reset daily quest counters when the calendar date advances."""
        today = today_iso()
        if state.daily_date != today:
            state.daily_date = today
            state.daily_explored = 0
            state.daily_correct = 0
            state.daily_routes = 0
            state.daily_claimed = set()
            return True
        return False

    def _evaluate_daily_quests(self, state: StudentState) -> int:
        """Auto-award star bonuses once per day for any newly completed daily quests."""
        self._ensure_daily_date(state)
        counters = {
            "explore_3": state.daily_explored,
            "correct_2": state.daily_correct,
            "route_1": state.daily_routes,
        }
        bonus_stars = 0
        for spec in DAILY_QUEST_SPECS:
            q_id = str(spec["id"])
            target = int(spec["target"])
            reward = int(spec["reward_stars"])
            if counters.get(q_id, 0) >= target and q_id not in state.daily_claimed:
                state.daily_claimed.add(q_id)
                state.stars += reward
                bonus_stars += reward
        return bonus_stars

    def _compute_thematic_badges(self, state: StudentState) -> list[ThematicBadgeProgress]:
        """Compute progress & unlock state for all 4 Faz 2 thematic badges."""
        raw_values = {
            "milli-mucadele": len(state.explored_plates & MILLI_MUCADELE_PLATES),
            "lezzet-kasifi": state.regional_correct,
            "dogal-miras": state.geographical_correct,
            "rota-ustasi": state.routes_completed,
        }
        result: list[ThematicBadgeProgress] = []
        for spec in THEMATIC_BADGE_SPECS:
            b_id = str(spec["id"])
            target = int(spec["target"])
            raw = int(raw_values.get(b_id, 0))
            result.append(
                ThematicBadgeProgress(
                    id=b_id,
                    name=str(spec["name"]),
                    description=str(spec["description"]),
                    icon=str(spec["icon"]),
                    current=min(raw, target),
                    target=target,
                    unlocked=raw >= target,
                )
            )
        return result

    def _compute_daily_quests(self, state: StudentState) -> list[DailyQuestProgress]:
        """Build current daily quest progress records."""
        self._ensure_daily_date(state)
        counters = {
            "explore_3": state.daily_explored,
            "correct_2": state.daily_correct,
            "route_1": state.daily_routes,
        }
        quests: list[DailyQuestProgress] = []
        for spec in DAILY_QUEST_SPECS:
            q_id = str(spec["id"])
            target = int(spec["target"])
            raw = int(counters.get(q_id, 0))
            quests.append(
                DailyQuestProgress(
                    id=q_id,
                    title=str(spec["title"]),
                    current=min(raw, target),
                    target=target,
                    reward_stars=int(spec["reward_stars"]),
                    completed=raw >= target or q_id in state.daily_claimed,
                )
            )
        return quests

    def _get_or_create_student(self, student_id: str) -> StudentState:
        state = self._students.get(student_id)
        if state is None:
            loaded = self._load_student_from_db(student_id)
            state = loaded if loaded is not None else self._new_empty_state(student_id)
            self._students[student_id] = state
        self._ensure_daily_date(state)
        return state

    def _compute_badges(self, state: StudentState) -> tuple[list[RegionBadgeStatus], list[str]]:
        """Evaluate badge unlock state across all 7 regions and return newly unlocked badges."""
        badges: list[RegionBadgeStatus] = []
        newly_unlocked: list[str] = []

        for region in self._repo.regions:
            provs = self._repo.get_provinces_by_region(region.id)
            mastery = round(
                state.region_mastery.get(region.id, DEFAULT_BKT_PARAMS.p_init), 4
            )
            correct_count = state.region_correct_counts.get(region.id, 0)
            explored_count = sum(1 for p in provs if p.plate in state.explored_plates)
            unlocked = (
                mastery >= BADGE_MASTERY_THRESHOLD
                or correct_count >= BADGE_CORRECT_THRESHOLD
            )
            badge_name = region.badge_name or f"{region.name} Kaşifi"

            if unlocked and region.id not in state.unlocked_badge_region_ids:
                state.unlocked_badge_region_ids.add(region.id)
                newly_unlocked.append(badge_name)

            badges.append(
                RegionBadgeStatus(
                    region_id=region.id,
                    region_name=region.name,
                    badge_name=badge_name,
                    unlocked=unlocked,
                    mastery=mastery,
                    correct_count=correct_count,
                    explored_count=explored_count,
                    total_provinces=len(provs),
                )
            )

        return badges, newly_unlocked

    def _recommended_region(self, state: StudentState) -> tuple[str, str]:
        """Recommend the lowest-mastery region for balanced geographical exploration."""
        regions = self._repo.regions
        if not regions:
            return "ic-anadolu", "İç Anadolu Bölgesi"
        best_region = min(
            regions,
            key=lambda r: (
                state.region_mastery.get(r.id, DEFAULT_BKT_PARAMS.p_init),
                state.region_correct_counts.get(r.id, 0),
            ),
        )
        return best_region.id, best_region.name

    def _build_profile(
        self, state: StudentState
    ) -> tuple[StudentProfileResponse, list[str]]:
        badges, newly_unlocked = self._compute_badges(state)
        thematic_badges = self._compute_thematic_badges(state)
        daily_quests = self._compute_daily_quests(state)
        rank = compute_rank(state.stars)
        accuracy = (
            round(state.total_correct / state.total_answered, 4)
            if state.total_answered > 0
            else 0.0
        )
        rec_id, rec_name = self._recommended_region(state)
        unlocked_badge_names = [b.badge_name for b in badges if b.unlocked]
        review_candidates = [
            (pstat.attempts - pstat.correct, plate)
            for plate, pstat in state.province_stats.items()
            if pstat.attempts > pstat.correct
        ]
        review_candidates.sort(key=lambda item: (-item[0], item[1]))
        review_plates = [plate for _, plate in review_candidates[:10]]

        profile = StudentProfileResponse(
            student_id=state.student_id,
            nickname=state.nickname,
            classroom_code=state.classroom_code,
            stars=state.stars,
            streak=state.streak,
            best_streak=state.best_streak,
            streak_shields=state.streak_shields,
            rank=rank,
            explorer_rank=rank,
            total_answered=state.total_answered,
            answered_count=state.total_answered,
            total_correct=state.total_correct,
            correct_count=state.total_correct,
            routes_completed=state.routes_completed,
            accuracy=accuracy,
            explored_plates=sorted(state.explored_plates),
            explored_count=len(state.explored_plates),
            total_provinces=len(self._repo.provinces),
            region_mastery={
                k: round(v, 4) for k, v in state.region_mastery.items()
            },
            province_mastery={
                k: round(v, 4) for k, v in state.province_mastery.items()
            },
            badges=badges,
            unlocked_badges=unlocked_badge_names,
            thematic_badges=thematic_badges,
            daily_quests=daily_quests,
            review_plates=review_plates,
            recommended_region=rec_id,
            recommended_region_name=rec_name,
        )
        return profile, newly_unlocked

    def upsert_session(
        self,
        *,
        student_id: Optional[str] = None,
        nickname: str,
        classroom_code: Optional[str] = None,
    ) -> StudentProfileResponse:
        """Create or update a Zero-PII student session with nickname and optional classroom code."""
        resolved_id = (student_id or "").strip() or f"kasif_{uuid.uuid4().hex[:10]}"
        clean_nick = sanitize_nickname(nickname)
        clean_class = normalize_classroom_code(classroom_code)

        with self._lock:
            state = self._get_or_create_student(resolved_id)
            state.nickname = clean_nick
            state.classroom_code = clean_class
            self._persist_student_to_db(state, sync_all_regions=True)
            profile, _ = self._build_profile(state)
            return profile

    def get_profile(self, student_id: str) -> StudentProfileResponse:
        """Return current student profile & BKT mastery vector."""
        with self._lock:
            state = self._get_or_create_student(student_id)
            profile, _ = self._build_profile(state)
            return profile

    def reset_student(self, student_id: str) -> StudentProfileResponse:
        """Reset all progress for a student and return a clean initial profile."""
        with self._lock:
            self._students.pop(student_id, None)
            stale_qids = [
                qid
                for qid, rec in self._active_questions.items()
                if rec.student_id == student_id
            ]
            for qid in stale_qids:
                self._active_questions.pop(qid, None)
            if self._db is not None:
                self._db.reset_student(student_id)
            state = self._get_or_create_student(student_id)
            profile, _ = self._build_profile(state)
            return profile

    def mark_explored(self, student_id: str, plate: int) -> ExploreResponse:
        """Mark a province as explored in Explore Mode, awarding +5 stars if new."""
        province = self._repo.get_province(plate)
        if province is None:
            raise KeyError(f"Province with plate {plate} not found.")

        with self._lock:
            state = self._get_or_create_student(student_id)
            newly_explored = plate not in state.explored_plates
            stars_earned = 0
            if newly_explored:
                state.explored_plates.add(plate)
                state.daily_explored += 1
                stars_earned = EXPLORE_STAR_REWARD
                state.stars += stars_earned
                quest_bonus = self._evaluate_daily_quests(state)
                stars_earned += quest_bonus
                self._persist_student_to_db(
                    state, newly_explored_plates={plate}
                )
                message = (
                    f"Harika keşif! {province.name} ilini pasaportuna ekledin ve "
                    f"+{stars_earned} yıldız kazandın!"
                )
            else:
                message = (
                    f"{province.name} ilini yeniden ziyaret ettin! "
                    "Her tekrar bilgileri daha da güçlendirir."
                )

            profile, newly_unlocked = self._build_profile(state)
            return ExploreResponse(
                plate=province.plate,
                province_name=province.name,
                province=province,
                newly_explored=newly_explored,
                already_explored=not newly_explored,
                stars_earned=stars_earned,
                total_stars=profile.stars,
                explored_plates=profile.explored_plates,
                explorer_rank=profile.rank,
                newly_unlocked_badges=newly_unlocked,
                message=message,
                profile=profile,
            )

    def record_route_visit(self, student_id: str, plate: int) -> StudentProfileResponse:
        """Mark a province visited during Komşu İl Rotası as explored in DB."""
        with self._lock:
            state = self._get_or_create_student(student_id)
            newly_explored = plate not in state.explored_plates
            if newly_explored:
                state.explored_plates.add(plate)
                state.daily_explored += 1
                self._evaluate_daily_quests(state)
                self._persist_student_to_db(state, newly_explored_plates={plate})
            profile, _ = self._build_profile(state)
            return profile

    def complete_route(
        self,
        *,
        student_id: str,
        points_earned: int,
        visited_plates: list[int],
        region_ids: set[str],
    ) -> tuple[StudentProfileResponse, int]:
        """Finalize a completed neighbor route: award stars, BKT nudge, daily quest check & persist."""
        with self._lock:
            state = self._get_or_create_student(student_id)
            state.routes_completed += 1
            state.daily_routes += 1
            state.stars += points_earned

            newly_explored: set[int] = set()
            for p in visited_plates:
                if p not in state.explored_plates:
                    state.explored_plates.add(p)
                    newly_explored.add(p)

            touched_regions: set[str] = set()
            for r_id in region_ids:
                prior = state.region_mastery.get(r_id, DEFAULT_BKT_PARAMS.p_init)
                state.region_mastery[r_id] = round(min(0.98, prior + ROUTE_BKT_NUDGE), 6)
                touched_regions.add(r_id)

            quest_bonus = self._evaluate_daily_quests(state)
            self._persist_student_to_db(
                state,
                touched_regions=touched_regions,
                newly_explored_plates=newly_explored,
            )
            profile, _ = self._build_profile(state)
            return profile, quest_bonus

    def get_student_zpd_snapshot(
        self, student_id: str
    ) -> tuple[dict[str, float], dict[int, float], list[int], list[int]]:
        """Return a thread-safe snapshot of a student's mastery & history for ZPD selection."""
        with self._lock:
            state = self._get_or_create_student(student_id)
            return (
                dict(state.region_mastery),
                dict(state.province_mastery),
                list(state.recent_plates),
                sorted(state.explored_plates),
            )

    def record_map_hunt_success(
        self,
        *,
        student_id: str,
        plate: int,
        region_id: str,
        points_earned: int,
    ) -> StudentProfileResponse:
        """Record a successful Haritada Bul! discovery: explore plate, update BKT & award stars."""
        with self._lock:
            state = self._get_or_create_student(student_id)
            newly_explored = plate not in state.explored_plates
            if newly_explored:
                state.explored_plates.add(plate)
                state.daily_explored += 1

            prior_region = state.region_mastery.get(region_id, DEFAULT_BKT_PARAMS.p_init)
            posterior_region = update_mastery(prior_region, True)
            state.region_mastery[region_id] = posterior_region
            state.region_attempts[region_id] = state.region_attempts.get(region_id, 0) + 1
            state.region_correct_counts[region_id] = (
                state.region_correct_counts.get(region_id, 0) + 1
            )

            prior_province = state.province_mastery.get(plate, prior_region)
            posterior_province = update_mastery(prior_province, True)
            state.province_mastery[plate] = posterior_province

            p_stat = state.province_stats.get(plate)
            if p_stat is None:
                p_stat = ProvinceStatRecord(mastery=posterior_province)
                state.province_stats[plate] = p_stat
            p_stat.attempts += 1
            p_stat.correct += 1
            p_stat.mastery = posterior_province

            state.recent_plates.append(plate)
            if len(state.recent_plates) > 25:
                state.recent_plates = state.recent_plates[-25:]

            state.stars += max(0, int(points_earned))
            self._evaluate_daily_quests(state)
            self._persist_student_to_db(
                state,
                touched_regions={region_id},
                newly_explored_plates={plate} if newly_explored else None,
                touched_plates={plate},
            )
            profile, _ = self._build_profile(state)
            return profile

    def next_question(
        self,
        *,
        student_id: str,
        mode: GameMode = "adaptive_mix",
        plate: Optional[int] = None,
        region_id: Optional[str] = None,
    ) -> QuestionResponse:
        """Select a province (explicit or BKT-ZPD) and generate a guardrailed quiz question."""
        norm_region = normalize_region_id(region_id)
        if norm_region and self._repo.get_region(norm_region) is None:
            raise ValueError(f"Unknown region_id: {region_id}")

        with self._lock:
            state = self._get_or_create_student(student_id)

            if plate is not None:
                province = self._repo.get_province(plate)
                if province is None:
                    raise KeyError(f"Province with plate {plate} not found.")
                zpd_reason = (
                    f"Haritadan seçtiğin {province.name} ({province.region_name}) için "
                    "özel soru oluşturuldu."
                )
            else:
                province = select_zpd_province(
                    provinces=self._repo.provinces,
                    region_mastery=state.region_mastery,
                    province_mastery=state.province_mastery,
                    recent_plates=state.recent_plates,
                    explored_plates=list(state.explored_plates),
                    region_id=norm_region,
                    rng=self._rng,
                )
                r_m = state.region_mastery.get(province.region_id, DEFAULT_BKT_PARAMS.p_init)
                desired_tier = target_difficulty_tier(r_m)
                zpd_reason = (
                    f"BKT ustalık düzeyi %{round(r_m * 100)} → ZPD Kademe {desired_tier} "
                    f"({province.region_name})"
                )

            region_mastery_val = state.region_mastery.get(
                province.region_id, DEFAULT_BKT_PARAMS.p_init
            )

            resolved_mode: ResolvedGameMode
            if mode == "adaptive_mix":
                resolved_mode = recommend_adaptive_mode(
                    region_mastery_val, state.question_counter
                )  # type: ignore[assignment]
            else:
                resolved_mode = mode

            state.question_counter += 1
            state.recent_plates.append(province.plate)
            if len(state.recent_plates) > 25:
                state.recent_plates = state.recent_plates[-25:]

            active_prompt_version = self._llmops.prompt_router.select_version(
                student_id, counter=state.question_counter
            )
            t0 = time.perf_counter()
            sem_query = f"{province.name} {province.region_name} {resolved_mode}"
            cached_payload, cache_hit, _ = self._llmops.cache.get(
                operation="question_gen",
                plate=province.plate,
                mode=resolved_mode,
                prompt_version=active_prompt_version,
                semantic_query=sem_query,
            )

            if cache_hit and cached_payload is not None:
                payload = dataclasses.replace(
                    cached_payload,
                    cache_hit=True,
                    latency_ms=round((time.perf_counter() - t0) * 1000.0, 3),
                )
            else:
                context = self._llmops.rag_retriever.retrieve_province_context(
                    province.plate, top_k=4
                )
                payload = self._ai.generate_question(
                    province=province,
                    mode=resolved_mode,
                    all_provinces=self._repo.provinces,
                    prompt_version=active_prompt_version,
                    rng=self._rng,
                    context=context,
                    student_id=student_id,
                )
                est_tokens = self._llmops.budget_limiter.estimate_tokens(
                    payload.prompt
                    + " ".join(o.text for o in payload.options)
                    + payload.explanation
                )
                self._llmops.cache.put(
                    operation="question_gen",
                    plate=province.plate,
                    mode=resolved_mode,
                    prompt_version=active_prompt_version,
                    value=payload,
                    semantic_query=sem_query,
                    estimated_tokens=max(120, est_tokens * 2),
                )

            self._llmops.prompt_router.record_call(
                payload.prompt_version,
                latency_ms=payload.latency_ms,
                guardrail_passed=payload.guardrail_result.passed,
                grounding_score=payload.grounding_score,
            )
            record_question_telemetry(self._telemetry, payload)

            question_id = f"q_{uuid.uuid4().hex[:12]}"
            self._active_questions[question_id] = ActiveQuestionRecord(
                question_id=question_id,
                student_id=student_id,
                requested_mode=mode,
                payload=payload,
            )

            # Mask province_name in identify_province mode to enforce anti-spoiler!
            exposed_province_name = (
                None if resolved_mode == "identify_province" else province.name
            )
            meb_list = list(payload.meb_outcomes or province.meb_outcomes)
            primary_meb = meb_list[0] if meb_list else "MEB-2018-SB.4.3.1"

            return QuestionResponse(
                question_id=question_id,
                mode=resolved_mode,
                requested_mode=mode,
                plate=province.plate,
                province_name=exposed_province_name,
                region_id=province.region_id,
                region_name=province.region_name,
                difficulty_tier=province.difficulty_tier,
                prompt=payload.prompt,
                options=payload.options,
                target_mastery=round(region_mastery_val, 4),
                provider=payload.provider,
                prompt_version=payload.prompt_version,
                meb_outcomes=meb_list,
                meb_outcome=primary_meb,
                zpd_reason=zpd_reason,
                cache_hit=payload.cache_hit,
                grounding_score=payload.grounding_score,
                source_citations=list(payload.source_citations),
            )

    def submit_answer(
        self,
        *,
        student_id: str,
        question_id: str,
        selected_option_id: OptionId,
    ) -> AnswerResponse:
        """Evaluate student answer, update BKT mastery & rewards, persist to DB, and return feedback."""
        with self._lock:
            record = self._active_questions.get(question_id)
            if record is None or record.student_id != student_id:
                raise KeyError(
                    f"Active question '{question_id}' not found for student '{student_id}'."
                )

            payload = record.payload
            state = self._get_or_create_student(student_id)
            is_correct = selected_option_id == payload.correct_option_id

            prior_region = state.region_mastery.get(
                payload.region_id, DEFAULT_BKT_PARAMS.p_init
            )
            prior_province = state.province_mastery.get(payload.plate, prior_region)

            correct_opt = next(
                (o for o in payload.options if o.id == payload.correct_option_id),
                None,
            )
            selected_opt = next(
                (o for o in payload.options if o.id == selected_option_id),
                None,
            )
            correct_opt_text = correct_opt.text if correct_opt else ""
            selected_opt_text = selected_opt.text if selected_opt else ""
            category = correct_opt.category if correct_opt else None

            # Return idempotent cached answer on duplicate submit (zero duplicate AI/RAG calls)
            if record.answered and record.cached_answer is not None:
                profile, _ = self._build_profile(state)
                return record.cached_answer.model_copy(
                    update={
                        "stars_earned": 0,
                        "shield_used": False,
                        "total_stars": profile.stars,
                        "streak": profile.streak,
                        "explorer_rank": profile.rank,
                        "region_mastery": profile.region_mastery,
                        "newly_unlocked_badges": [],
                        "profile": profile,
                    }
                )

            # Prevent double-scoring if submitted twice; update state only on first submission
            stars_earned = 0
            shield_used = False
            if not record.answered:
                record.answered = True
                self._llmops.prompt_router.record_answer(
                    payload.prompt_version, is_correct=is_correct
                )
                posterior_region = update_mastery(prior_region, is_correct)
                posterior_province = update_mastery(prior_province, is_correct)

                state.region_mastery[payload.region_id] = posterior_region
                state.region_attempts[payload.region_id] = (
                    state.region_attempts.get(payload.region_id, 0) + 1
                )
                state.province_mastery[payload.plate] = posterior_province

                p_stat = state.province_stats.get(payload.plate)
                if p_stat is None:
                    p_stat = ProvinceStatRecord(mastery=posterior_province)
                    state.province_stats[payload.plate] = p_stat
                p_stat.attempts += 1
                p_stat.mastery = posterior_province

                state.total_answered += 1
                newly_explored = payload.plate not in state.explored_plates
                state.explored_plates.add(payload.plate)

                if is_correct:
                    state.total_correct += 1
                    p_stat.correct += 1
                    state.streak += 1
                    state.best_streak = max(state.best_streak, state.streak)
                    if (
                        state.streak > 0
                        and state.streak % STREAK_SHIELD_EARN_INTERVAL == 0
                        and state.streak_shields < MAX_STREAK_SHIELDS
                    ):
                        state.streak_shields += 1
                    state.region_correct_counts[payload.region_id] = (
                        state.region_correct_counts.get(payload.region_id, 0) + 1
                    )
                    if category == "regional":
                        state.regional_correct += 1
                    elif category == "geographical":
                        state.geographical_correct += 1
                    elif category == "historical":
                        state.historical_correct += 1

                    stars_earned = CORRECT_STAR_REWARD + (
                        STREAK_BONUS_STARS if state.streak >= 3 else 0
                    )
                    state.stars += stars_earned
                    state.daily_correct += 1
                    quest_bonus = self._evaluate_daily_quests(state)
                    stars_earned += quest_bonus
                else:
                    # Duolingo-style Streak Shield: protect active streak when shield available
                    if state.streak > 0 and state.streak_shields > 0:
                        state.streak_shields -= 1
                        shield_used = True
                    else:
                        # Growth mindset: reset streak gently, NEVER subtract earned stars!
                        state.streak = 0

                history_entry = QuestionHistoryORM(
                    question_id=question_id,
                    student_id=student_id,
                    mode=payload.mode,
                    plate=payload.plate,
                    region_id=payload.region_id,
                    category=category,
                    is_correct=is_correct,
                    points_earned=stars_earned,
                    answered_at=utc_now_iso(),
                )
                self._persist_student_to_db(
                    state,
                    touched_regions={payload.region_id},
                    newly_explored_plates={payload.plate} if newly_explored else None,
                    touched_plates={payload.plate},
                    history_entry=history_entry,
                )
            else:
                posterior_region = state.region_mastery.get(
                    payload.region_id, prior_region
                )

            feedback_msg = (
                payload.encouragement_correct
                if is_correct
                else payload.encouragement_wrong
            )
            if shield_used:
                feedback_msg = (
                    f"🛡️ Seri Kalkanın seni korudu! Serin bozulmadı! {feedback_msg}"
                )

            # Faz 3: MEB-grounded contextual Socratic feedback
            socratic_explanation: Optional[str] = None
            source_citations: list[str] = list(payload.source_citations)
            grounding_score: float = payload.grounding_score
            target_prov = self._repo.get_province(payload.plate)
            if target_prov is not None:
                context = self._llmops.rag_retriever.retrieve_province_context(
                    payload.plate, query=correct_opt_text, top_k=4
                )
                selected_owner_fact: Optional[GroundedFact] = None
                selected_province: Optional[ProvinceInfo] = None
                if not is_correct:
                    if payload.mode in ("select_true_feature", "select_false_feature"):
                        selected_owner_fact = self._llmops.rag_retriever.find_fact_owner(
                            selected_opt_text
                        )
                    elif payload.mode == "identify_province":
                        selected_province = self._find_province_by_name(selected_opt_text)

                socratic_res = self._ai.generate_socratic_feedback(
                    target_province=target_prov,
                    mode=payload.mode,
                    is_correct=is_correct,
                    selected_text=selected_opt_text,
                    correct_text=correct_opt_text,
                    selected_owner_fact=selected_owner_fact,
                    context=context,
                    prompt_version=payload.prompt_version,
                    selected_province=selected_province,
                    student_id=student_id,
                )
                allowed_extras: list[str] = []
                extra_facts: list[GroundedFact] = []
                if (
                    selected_owner_fact is not None
                    and selected_owner_fact.plate != target_prov.plate
                ):
                    allowed_extras.append(selected_owner_fact.province_name)
                    extra_facts.append(selected_owner_fact)
                if (
                    selected_province is not None
                    and selected_province.plate != target_prov.plate
                ):
                    allowed_extras.append(selected_province.name)

                verify_res = self._llmops.rag_retriever.verify(
                    socratic_res.socratic_explanation,
                    context,
                    allowed_extra_provinces=allowed_extras,
                    extra_facts=extra_facts,
                )
                socratic_explanation = socratic_res.socratic_explanation
                source_citations = (
                    verify_res.matched_citations or socratic_res.source_citations
                )
                grounding_score = verify_res.grounding_score

            profile, newly_unlocked = self._build_profile(state)

            answer_resp = AnswerResponse(
                question_id=question_id,
                is_correct=is_correct,
                correct=is_correct,
                selected_option_id=selected_option_id,
                correct_option_id=payload.correct_option_id,
                correct_option_text=correct_opt_text,
                plate=payload.plate,
                province_name=payload.province_name,
                region_id=payload.region_id,
                region_name=payload.region_name,
                explanation=payload.explanation,
                feedback_message=feedback_msg,
                encouragement=feedback_msg,
                stars_earned=stars_earned,
                total_stars=profile.stars,
                streak=profile.streak,
                shield_used=shield_used,
                explorer_rank=profile.rank,
                region_mastery=profile.region_mastery,
                mastery_before=round(prior_region, 4),
                mastery_after=round(posterior_region, 4),
                newly_unlocked_badges=newly_unlocked,
                socratic_explanation=socratic_explanation,
                source_citations=source_citations,
                grounding_score=grounding_score,
                prompt_version=payload.prompt_version,
                profile=profile,
            )
            record.cached_answer = answer_resp
            # Bound active questions memory to 2,000 entries (FIFO eviction)
            while len(self._active_questions) > 2000:
                self._active_questions.pop(next(iter(self._active_questions)), None)
            return answer_resp

    def get_hint(
        self,
        *,
        student_id: str,
        question_id: str,
        tier: int,
    ) -> HintResponse:
        """Generate a 1..3 tiered Socratic hint from Kaşif Baykuş without leaking province name."""
        with self._lock:
            record = self._active_questions.get(question_id)
            if record is None or record.student_id != student_id:
                raise KeyError(
                    f"Active question '{question_id}' not found for student '{student_id}'."
                )

            province = self._repo.get_province(record.payload.plate)
            if province is None:
                raise KeyError(f"Province {record.payload.plate} not found.")

            active_prompt_version = record.payload.prompt_version
            t0 = time.perf_counter()
            sem_query = f"{province.name} {province.region_name} ipucu kademe {tier}"
            cached_hint, cache_hit, _ = self._llmops.cache.get(
                operation="hint_gen",
                plate=province.plate,
                mode=f"tier_{tier}",
                prompt_version=active_prompt_version,
                semantic_query=sem_query,
            )
            if cache_hit and cached_hint is not None:
                hint_payload = dataclasses.replace(
                    cached_hint,
                    cache_hit=True,
                    latency_ms=round((time.perf_counter() - t0) * 1000.0, 3),
                )
            else:
                context = self._llmops.rag_retriever.retrieve_province_context(
                    province.plate, top_k=4
                )
                hint_payload = self._ai.generate_hint(
                    province=province,
                    tier=tier,
                    mode=record.payload.mode,
                    prompt_version=active_prompt_version,
                    context=context,
                    student_id=student_id,
                )
                self._llmops.cache.put(
                    operation="hint_gen",
                    plate=province.plate,
                    mode=f"tier_{tier}",
                    prompt_version=active_prompt_version,
                    value=hint_payload,
                    semantic_query=sem_query,
                    estimated_tokens=max(
                        90,
                        self._llmops.budget_limiter.estimate_tokens(
                            hint_payload.hint_text
                        )
                        * 3,
                    ),
                )

            self._llmops.prompt_router.record_call(
                hint_payload.prompt_version,
                latency_ms=hint_payload.latency_ms,
                guardrail_passed=hint_payload.guardrail_result.passed,
                grounding_score=hint_payload.grounding_score,
            )
            record_hint_telemetry(
                self._telemetry,
                hint_payload,
                region_id=province.region_id,
            )

            return HintResponse(
                question_id=question_id,
                tier=hint_payload.tier,
                hint_level=hint_payload.tier,
                hint_text=hint_payload.hint_text,
                mascot_name="Kaşif Baykuş",
                provider=hint_payload.provider,
                prompt_version=hint_payload.prompt_version,
                guardrail_passed=hint_payload.guardrail_result.passed,
                cache_hit=hint_payload.cache_hit,
                grounding_score=hint_payload.grounding_score,
                source_citations=list(hint_payload.source_citations),
            )

    def generate_micro_story(
        self,
        *,
        student_id: str,
        plate: int,
        prompt_version: Optional[str] = None,
    ) -> MicroStoryResponse:
        """Generate or serve cached MEB-grounded 3-sentence explorer micro-story for a province."""
        province = self._repo.get_province(plate)
        if province is None:
            raise KeyError(f"Province with plate {plate} not found.")

        active_version = self._llmops.prompt_router.select_version(
            student_id,
            counter=plate,
            requested_version=prompt_version,
        )
        t0 = time.perf_counter()
        sem_query = f"{province.name} {province.region_name} kesif hikayesi"
        cached_story, cache_hit, _ = self._llmops.cache.get(
            operation="micro_story",
            plate=province.plate,
            mode="story",
            prompt_version=active_version,
            semantic_query=sem_query,
        )

        if cache_hit and cached_story is not None:
            story_payload = dataclasses.replace(
                cached_story,
                cache_hit=True,
                latency_ms=round((time.perf_counter() - t0) * 1000.0, 3),
            )
        else:
            context = self._llmops.rag_retriever.retrieve_province_context(
                province.plate, top_k=4
            )
            story_payload = self._ai.generate_micro_story(
                province=province,
                context=context,
                prompt_version=active_version,
                student_id=student_id,
            )
            verify_res = self._llmops.rag_retriever.verify(
                story_payload.story_text, context
            )
            story_payload.grounding_score = verify_res.grounding_score
            story_payload.grounding_passed = verify_res.passed
            if verify_res.matched_citations:
                story_payload.source_citations = verify_res.matched_citations
            self._llmops.cache.put(
                operation="micro_story",
                plate=province.plate,
                mode="story",
                prompt_version=active_version,
                value=story_payload,
                semantic_query=sem_query,
                estimated_tokens=max(
                    160,
                    self._llmops.budget_limiter.estimate_tokens(
                        story_payload.title + " " + story_payload.story_text
                    )
                    * 3,
                ),
            )

        self._llmops.prompt_router.record_call(
            story_payload.prompt_version,
            latency_ms=story_payload.latency_ms,
            guardrail_passed=story_payload.guardrail_result.passed,
            grounding_score=story_payload.grounding_score,
        )
        record_micro_story_telemetry(self._telemetry, story_payload)

        all_prov_facts = {
            f.source_id: f.label
            for f in self._llmops.rag_retriever.get_all_facts(province.plate)
        }
        source_labels = [
            all_prov_facts.get(cid, cid) for cid in story_payload.source_citations
        ]
        meb_list = list(story_payload.meb_outcomes or province.meb_outcomes)
        primary_meb = meb_list[0] if meb_list else "MEB-2018-SB.4.3.1"

        return MicroStoryResponse(
            plate=story_payload.plate,
            province_name=story_payload.province_name,
            region_id=story_payload.region_id,
            region_name=story_payload.region_name,
            title=story_payload.title,
            story_text=story_payload.story_text,
            mascot_name="Kaşif Baykuş",
            meb_outcomes=meb_list,
            meb_outcome=primary_meb,
            source_citations=list(story_payload.source_citations),
            source_labels=source_labels,
            cited_facts=list(story_payload.cited_facts),
            grounding_score=story_payload.grounding_score,
            grounding_passed=story_payload.grounding_passed,
            guardrail_passed=story_payload.guardrail_result.passed,
            cache_hit=story_payload.cache_hit,
            provider=story_payload.provider,
            prompt_version=story_payload.prompt_version,
            latency_ms=round(story_payload.latency_ms, 3),
            ai_metadata=AIMetadata(
                provider=story_payload.provider,
                prompt_version=story_payload.prompt_version,
                latency_ms=round(story_payload.latency_ms, 3),
                guardrail_passed=story_payload.guardrail_result.passed,
                cache_hit=story_payload.cache_hit,
                grounding_score=story_payload.grounding_score,
                source_citations=list(story_payload.source_citations),
            ),
        )

    # --- v1.1.0: Khanmigo-Style Safe Bounded "Kaşif Baykuş'a Sor" Curiosity API ---

    def _get_physical_layers(self) -> Optional[PhysicalLayersResponse]:
        if self._physical_layers is None:
            try:
                self._physical_layers = load_physical_layers()
            except FileNotFoundError:
                return None
        return self._physical_layers

    @staticmethod
    def _mask_province_name_for_riddle(text: str, province_name: str) -> str:
        """Mask any mention of the target province name inside a riddle stem (anti-spoiler)."""
        cleaned = (text or "").strip()
        if not cleaned or not province_name.strip():
            return cleaned
        if not check_anti_spoiler(cleaned, province_name):
            return cleaned

        # Build Turkish-aware character-class regex matching province name + optional Turkish suffix
        tr_equiv: dict[str, str] = {
            "a": "[aAâÂ]",
            "â": "[aAâÂ]",
            "c": "[cCçÇ]",
            "ç": "[cCçÇ]",
            "g": "[gGğĞ]",
            "ğ": "[gGğĞ]",
            "i": "[iİıIîÎ]",
            "ı": "[iİıIîÎ]",
            "î": "[iİıIîÎ]",
            "o": "[oOöÖ]",
            "ö": "[oOöÖ]",
            "s": "[sSşŞ]",
            "ş": "[sSşŞ]",
            "u": "[uUüÜûÛ]",
            "ü": "[uUüÜûÛ]",
            "û": "[uUüÜûÛ]",
        }
        lowered_name = turkish_lower(province_name.strip())
        name_regex = "".join(
            tr_equiv.get(ch, re.escape(ch)) for ch in lowered_name
        )
        tr_letters = r"A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû"
        if len(lowered_name) >= 5:
            pattern = rf"(?<![{tr_letters}]){name_regex}(?:['’]?[{tr_letters}]*)?"
        else:
            pattern = rf"(?<![{tr_letters}]){name_regex}(?:['’][{tr_letters}]+|(?![{tr_letters}]))"

        masked = re.sub(pattern, "bu güzel ilimiz", cleaned, flags=re.IGNORECASE)
        return re.sub(r"\s+", " ", masked).strip()

    def ask_owl(
        self,
        *,
        student_id: str = "default",
        plate: int,
        topic: AskOwlTopic,
    ) -> AskOwlResponse:
        """Serve a 100% MEB-grounded, child-safe, cached answer to a bounded curiosity topic."""
        province = self._repo.get_province(plate)
        if province is None:
            raise KeyError(f"Province with plate {plate} not found.")

        question_label = ASK_OWL_QUESTION_LABELS[topic]
        active_version = self._llmops.prompt_router.select_version(
            student_id, counter=plate
        )
        t0 = time.perf_counter()
        sem_query = f"{province.name} {province.region_name} {topic} {question_label}"

        cached_resp, cache_hit, _ = self._llmops.cache.get(
            operation="ask_owl",
            plate=province.plate,
            mode=topic,
            prompt_version=active_version,
            semantic_query=sem_query,
        )

        if cache_hit and cached_resp is not None:
            latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)
            response = cached_resp.model_copy(
                update={"cache_hit": True, "latency_ms": latency_ms}
            )
            self._telemetry.record(
                operation=f"ask_owl:{topic}",
                provider="deterministic",
                prompt_version=active_version,
                latency_ms=latency_ms,
                guardrail_passed=response.guardrail_passed,
                region_id=province.region_id,
            )
            return response

        context = self._llmops.rag_retriever.retrieve_province_context(
            province.plate, top_k=6
        )
        extra_facts: list[GroundedFact] = []
        plate_code = province.plate_code or f"{province.plate:02d}"

        if topic == "food":
            regional_items = list(province.features.regional[:2])
            parts: list[str] = []
            if province.short_intro:
                parts.append(province.short_intro.strip())
            parts.extend(item.strip() for item in regional_items if item.strip())
            answer_text = " ".join(parts) or (
                f"{province.name}, {province.region_name} içinde yöresel kültürüyle tanınır."
            )
            follow_up_hint = (
                f"🦉 Kaşif Notu: {province.name} ({province.region_name}) lezzetlerini "
                "Keşfet kartından da inceleyebilirsin!"
            )

        elif topic == "neighbors":
            neighbors = self._llmops.rag_retriever.get_neighbor_names(province.plate)
            nb_count = len(neighbors)
            if neighbors:
                nb_list = ", ".join(neighbors)
                answer_text = (
                    f"{province.name}, {province.region_name} sınırları içinde yer alır "
                    f"ve {nb_count} sınır komşusu vardır: {nb_list}."
                )
                follow_up_hint = (
                    f"🧭 Komşu İl Rotası modunda {province.name} ilinden komşusu "
                    f"{neighbors[0]} iline tek adımda geçebilirsin!"
                )
            else:
                answer_text = (
                    f"{province.name}, {province.region_name} sınırları içinde yer alır."
                )
                follow_up_hint = (
                    f"🧭 Haritada {province.name} ilinin çevresindeki komşuları incele!"
                )
            neighbor_fact = GroundedFact(
                source_id=f"neighbors:{plate_code}:0",
                plate=province.plate,
                province_name=province.name,
                region_id=province.region_id,
                region_name=province.region_name,
                category="neighbors",
                label="MEB Sınır Komşuları Haritası",
                text=answer_text,
            )
            extra_facts.append(neighbor_fact)

        elif topic == "climate":
            geo_items = [g.strip() for g in province.features.geographical[:2] if g.strip()]
            geo_text = " ".join(geo_items)
            layers = self._get_physical_layers()
            cz = (
                next(
                    (c for c in layers.climate_zones if c.region_id == province.region_id),
                    None,
                )
                if layers is not None
                else None
            )
            if cz is not None:
                climate_sentence = f"{cz.region_name}: {cz.climate_summary}. {cz.fact}"
                climate_fact = GroundedFact(
                    source_id=f"climate:{province.region_id}:0",
                    plate=province.plate,
                    province_name=province.name,
                    region_id=province.region_id,
                    region_name=province.region_name,
                    category="climate",
                    label=f"MEB İklim Katmanı ({cz.region_name})",
                    text=climate_sentence,
                )
                extra_facts.append(climate_fact)
                answer_text = f"{geo_text} {climate_sentence}".strip()
                crops_str = ", ".join(cz.crops)
                follow_up_hint = (
                    f"🌦️ Bu bölgede öne çıkan ürünler: {crops_str} ({cz.emoji}). "
                    "Fiziki Harita katmanından iklim bölgelerini inceleyebilirsin!"
                )
            else:
                answer_text = geo_text or (
                    f"{province.name}, {province.region_name} coğrafi özelliklerini taşır."
                )
                follow_up_hint = (
                    f"🌦️ Fiziki Harita katmanında {province.region_name} iklimini incele!"
                )

        else:  # topic == "riddle"
            # Build a delightful 2-sentence MEB-grounded riddle without spoiling province.name
            hint_sentence = ""
            hint_idx = 0
            for idx, h in enumerate(province.hints):
                cleaned_h = h.strip()
                if cleaned_h and not check_anti_spoiler(cleaned_h, province.name):
                    hint_sentence = cleaned_h
                    hint_idx = idx
                    break
            if not hint_sentence and province.hints:
                hint_sentence = self._mask_province_name_for_riddle(
                    province.hints[0], province.name
                )
                hint_idx = 0

            raw_fact_source = ""
            fact_label = "İlginç Bilgi"
            fact_short_cat = "fact"
            if province.fun_fact and province.fun_fact.strip():
                raw_fact_source = province.fun_fact.strip()
                fact_label = "İlginç Bilgi"
                fact_short_cat = "fact"
            elif province.features.historical:
                raw_fact_source = province.features.historical[0].strip()
                fact_label = "Tarihî Miras #1"
                fact_short_cat = "hist"

            # Prefer non-leaking fun_fact or historical; mask safely if province name appears
            if raw_fact_source and check_anti_spoiler(raw_fact_source, province.name):
                clean_hist = next(
                    (
                        h.strip()
                        for h in province.features.historical
                        if h.strip() and not check_anti_spoiler(h, province.name)
                    ),
                    None,
                )
                if clean_hist:
                    raw_fact_source = clean_hist
                    fact_label = "Tarihî Miras #1"
                    fact_short_cat = "hist"
                else:
                    raw_fact_source = self._mask_province_name_for_riddle(
                        raw_fact_source, province.name
                    )

            riddle_parts = [p for p in (hint_sentence, raw_fact_source) if p]
            if not riddle_parts:
                riddle_parts = [
                    f"{province.region_name} içinde yer alan bu güzel ilimizi tanıyor musun?"
                ]
            answer_text = f"{' '.join(riddle_parts)} Acaba bu güzel ilimiz hangisi?"

            if hint_sentence:
                extra_facts.append(
                    GroundedFact(
                        source_id=f"prov:{plate_code}:hint:{hint_idx}",
                        plate=province.plate,
                        province_name=province.name,
                        region_id=province.region_id,
                        region_name=province.region_name,
                        category="hint",
                        label=f"MEB İpucu #{hint_idx + 1}",
                        text=hint_sentence,
                    )
                )
            if raw_fact_source:
                extra_facts.append(
                    GroundedFact(
                        source_id=f"prov:{plate_code}:riddle_{fact_short_cat}:0",
                        plate=province.plate,
                        province_name=province.name,
                        region_id=province.region_id,
                        region_name=province.region_name,
                        category="riddle",
                        label=fact_label,
                        text=raw_fact_source,
                    )
                )

            follow_up_hint = (
                f"🦉 Cevap: {province.name} ({plate_code} — {province.region_name})! "
                "Şimdi Haritada Bul! modunda bu ili tek tıkta yakalayabilir misin?"
            )

        # Child-safety + anti-spoiler (riddle) guardrails + RAG grounding verification
        violations = check_child_safety(answer_text) + check_child_safety(follow_up_hint)
        if topic == "riddle":
            violations.extend(check_anti_spoiler(answer_text, province.name))
        guardrail_passed = len(violations) == 0

        verify_res = self._llmops.rag_retriever.verify(
            answer_text,
            context,
            extra_facts=extra_facts or None,
        )

        label_map = {
            f.source_id: f.label
            for f in self._llmops.rag_retriever.get_all_facts(province.plate)
        }
        for ef in extra_facts:
            label_map[ef.source_id] = ef.label

        source_labels: list[str] = []
        for cid in verify_res.matched_citations:
            lbl = label_map.get(cid, cid)
            if lbl not in source_labels:
                source_labels.append(lbl)
        if not source_labels:
            source_labels = [ef.label for ef in extra_facts] or ["MEB İl Bilgisi"]

        latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)
        response = AskOwlResponse(
            plate=province.plate,
            province_name=province.name,
            topic=topic,
            question_label=question_label,
            answer_text=answer_text,
            follow_up_hint=follow_up_hint,
            source_labels=source_labels,
            grounding_score=verify_res.grounding_score,
            cache_hit=False,
            guardrail_passed=guardrail_passed,
            latency_ms=latency_ms,
        )

        self._llmops.cache.put(
            operation="ask_owl",
            plate=province.plate,
            mode=topic,
            prompt_version=active_version,
            value=response,
            semantic_query=sem_query,
            estimated_tokens=max(
                100,
                self._llmops.budget_limiter.estimate_tokens(
                    answer_text + " " + follow_up_hint
                )
                * 3,
            ),
        )
        self._telemetry.record(
            operation=f"ask_owl:{topic}",
            provider="deterministic",
            prompt_version=active_version,
            latency_ms=latency_ms,
            guardrail_passed=guardrail_passed,
            region_id=province.region_id,
            violations=violations,
        )
        return response

    # --- Faz 2: Teacher Classroom Analytics & CSV Export ---

    def _collect_classroom_records(
        self, norm_code: str
    ) -> tuple[
        list[dict[str, object]],
        dict[str, dict[str, tuple[float, int, int]]],
        dict[str, set[int]],
        dict[int, list[int]],
    ]:
        """Load classroom student summaries, region masteries, explored plates & province stats."""
        students_data: list[dict[str, object]] = []
        region_by_student: dict[str, dict[str, tuple[float, int, int]]] = {}
        explored_by_student: dict[str, set[int]] = {}
        province_agg: dict[int, list[int]] = {}  # plate -> [attempts, correct]

        if self._db is not None:
            with self._db.read_session() as session:
                stmt = select(StudentORM)
                if norm_code != "ALL":
                    stmt = stmt.where(StudentORM.classroom_code == norm_code)
                student_rows = session.execute(stmt).scalars().all()
                student_ids = [s.student_id for s in student_rows]

                for s in student_rows:
                    students_data.append(
                        {
                            "student_id": s.student_id,
                            "nickname": s.nickname or "Minik Kaşif",
                            "classroom_code": s.classroom_code or "",
                            "stars": int(s.stars),
                            "best_streak": int(s.best_streak),
                            "questions_answered": int(s.questions_answered),
                            "correct_answers": int(s.correct_answers),
                            "routes_completed": int(s.routes_completed),
                            "regional_correct": int(s.regional_correct),
                            "geographical_correct": int(s.geographical_correct),
                        }
                    )
                    region_by_student[s.student_id] = {}
                    explored_by_student[s.student_id] = set()

                if student_ids:
                    if norm_code == "ALL":
                        reg_stmt = select(StudentRegionMasteryORM)
                        exp_stmt = select(StudentExploredORM)
                        pstat_stmt = select(StudentProvinceStatORM)
                    else:
                        subq = select(StudentORM.student_id).where(
                            StudentORM.classroom_code == norm_code
                        )
                        reg_stmt = select(StudentRegionMasteryORM).where(
                            StudentRegionMasteryORM.student_id.in_(subq)
                        )
                        exp_stmt = select(StudentExploredORM).where(
                            StudentExploredORM.student_id.in_(subq)
                        )
                        pstat_stmt = select(StudentProvinceStatORM).where(
                            StudentProvinceStatORM.student_id.in_(subq)
                        )

                    reg_rows = session.execute(reg_stmt).scalars().all()
                    for r in reg_rows:
                        if r.student_id in region_by_student:
                            region_by_student[r.student_id][r.region_id] = (
                                float(r.mastery),
                                int(r.attempts),
                                int(r.correct_count),
                            )

                    exp_rows = session.execute(exp_stmt).scalars().all()
                    for e in exp_rows:
                        if e.student_id in explored_by_student:
                            explored_by_student[e.student_id].add(int(e.plate))

                    pstat_rows = session.execute(pstat_stmt).scalars().all()
                    for p in pstat_rows:
                        bucket = province_agg.setdefault(int(p.plate), [0, 0])
                        bucket[0] += int(p.attempts)
                        bucket[1] += int(p.correct)
        else:
            for s in self._students.values():
                if norm_code != "ALL" and s.classroom_code != norm_code:
                    continue
                students_data.append(
                    {
                        "student_id": s.student_id,
                        "nickname": s.nickname,
                        "classroom_code": s.classroom_code or "",
                        "stars": s.stars,
                        "best_streak": s.best_streak,
                        "questions_answered": s.total_answered,
                        "correct_answers": s.total_correct,
                        "routes_completed": s.routes_completed,
                        "regional_correct": s.regional_correct,
                        "geographical_correct": s.geographical_correct,
                    }
                )
                region_by_student[s.student_id] = {
                    r_id: (
                        s.region_mastery.get(r_id, DEFAULT_BKT_PARAMS.p_init),
                        s.region_attempts.get(r_id, 0),
                        s.region_correct_counts.get(r_id, 0),
                    )
                    for r_id in s.region_mastery
                }
                explored_by_student[s.student_id] = set(s.explored_plates)
                for plate, pstat in s.province_stats.items():
                    bucket = province_agg.setdefault(plate, [0, 0])
                    bucket[0] += pstat.attempts
                    bucket[1] += pstat.correct

        return students_data, region_by_student, explored_by_student, province_agg

    def get_classroom_analytics(self, classroom_code: str) -> ClassroomAnalyticsResponse:
        """Aggregate classroom-level BKT heatmap, hardest provinces, top explorers & badge summary."""
        norm_code = classroom_code.strip().upper() or "ALL"
        if self._db is not None:
            (
                students_data,
                region_by_student,
                explored_by_student,
                province_agg,
            ) = self._collect_classroom_records(norm_code)
        else:
            with self._lock:
                (
                    students_data,
                    region_by_student,
                    explored_by_student,
                    province_agg,
                ) = self._collect_classroom_records(norm_code)

        student_count = len(students_data)
        total_questions = sum(int(s["questions_answered"]) for s in students_data)
        total_correct = sum(int(s["correct_answers"]) for s in students_data)
        total_routes = sum(int(s["routes_completed"]) for s in students_data)
        avg_accuracy = (
            round(total_correct / total_questions, 4) if total_questions > 0 else 0.0
        )
        avg_explored = (
            round(
                sum(
                    len(explored_by_student.get(str(s["student_id"]), set()))
                    for s in students_data
                )
                / student_count,
                2,
            )
            if student_count > 0
            else 0.0
        )

        # 1. Region mastery heatmap across all 7 geographical regions
        region_heatmap: list[ClassroomRegionHeatmapItem] = []
        for region in self._repo.regions:
            masteries: list[float] = []
            reg_attempts = 0
            reg_correct = 0
            for s in students_data:
                sid = str(s["student_id"])
                m, att, corr = region_by_student.get(sid, {}).get(
                    region.id, (DEFAULT_BKT_PARAMS.p_init, 0, 0)
                )
                masteries.append(m)
                reg_attempts += att
                reg_correct += corr
            avg_m = (
                round(sum(masteries) / len(masteries), 4) if masteries else 0.0
            )
            reg_acc = round(reg_correct / reg_attempts, 4) if reg_attempts > 0 else 0.0
            region_heatmap.append(
                ClassroomRegionHeatmapItem(
                    region_id=region.id,
                    region_name=region.name,
                    avg_mastery=avg_m,
                    total_attempts=reg_attempts,
                    total_correct=reg_correct,
                    accuracy=reg_acc,
                    student_count=student_count,
                )
            )

        # 2. Hardest provinces ranked by lowest accuracy (then highest attempts)
        hardest_provinces: list[HardestProvinceItem] = []
        for plate, (att, corr) in province_agg.items():
            if att <= 0:
                continue
            prov = self._repo.get_province(plate)
            if prov is None:
                continue
            hardest_provinces.append(
                HardestProvinceItem(
                    plate=plate,
                    name=prov.name,
                    region_id=prov.region_id,
                    region_name=prov.region_name,
                    attempts=att,
                    correct=corr,
                    accuracy=round(corr / att, 4),
                )
            )
        hardest_provinces.sort(key=lambda item: (item.accuracy, -item.attempts, item.plate))
        hardest_provinces = hardest_provinces[:10]

        # 3. Top explorers leaderboard (Zero-PII nickname only)
        top_explorers: list[TopExplorerItem] = []
        for s in students_data:
            sid = str(s["student_id"])
            q_ans = int(s["questions_answered"])
            q_cor = int(s["correct_answers"])
            stars = int(s["stars"])
            exp_cnt = len(explored_by_student.get(sid, set()))
            top_explorers.append(
                TopExplorerItem(
                    student_id=sid,
                    nickname=str(s["nickname"]),
                    stars=stars,
                    explored_count=exp_cnt,
                    routes_completed=int(s["routes_completed"]),
                    accuracy=round(q_cor / q_ans, 4) if q_ans > 0 else 0.0,
                    rank=compute_rank(stars),
                )
            )
        top_explorers.sort(
            key=lambda e: (-e.stars, -e.explored_count, -e.routes_completed, e.nickname)
        )
        top_explorers = top_explorers[:10]

        # 4. Thematic badge unlock summary
        unlock_counts = {str(spec["id"]): 0 for spec in THEMATIC_BADGE_SPECS}
        for s in students_data:
            sid = str(s["student_id"])
            explored = explored_by_student.get(sid, set())
            if len(explored & MILLI_MUCADELE_PLATES) >= 3:
                unlock_counts["milli-mucadele"] += 1
            if int(s["regional_correct"]) >= 3:
                unlock_counts["lezzet-kasifi"] += 1
            if int(s["geographical_correct"]) >= 3:
                unlock_counts["dogal-miras"] += 1
            if int(s["routes_completed"]) >= 1:
                unlock_counts["rota-ustasi"] += 1

        thematic_badge_summary: list[ThematicBadgeSummaryItem] = []
        for spec in THEMATIC_BADGE_SPECS:
            b_id = str(spec["id"])
            u_cnt = unlock_counts[b_id]
            thematic_badge_summary.append(
                ThematicBadgeSummaryItem(
                    id=b_id,
                    name=str(spec["name"]),
                    icon=str(spec["icon"]),
                    unlocked_count=u_cnt,
                    total_students=student_count,
                    unlock_rate=(
                        round(u_cnt / student_count, 4) if student_count > 0 else 0.0
                    ),
                )
            )

        return ClassroomAnalyticsResponse(
            classroom_code=norm_code,
            student_count=student_count,
            total_questions_answered=total_questions,
            total_routes_completed=total_routes,
            avg_accuracy=avg_accuracy,
            avg_explored_provinces=avg_explored,
            region_heatmap=region_heatmap,
            hardest_provinces=hardest_provinces,
            top_explorers=top_explorers,
            thematic_badge_summary=thematic_badge_summary,
        )

    def export_classroom_csv(self, classroom_code: str) -> str:
        """Export classroom student progression summary as UTF-8-BOM CSV with Turkish headers."""
        norm_code = classroom_code.strip().upper() or "ALL"
        if self._db is not None:
            (
                students_data,
                _,
                explored_by_student,
                _,
            ) = self._collect_classroom_records(norm_code)
        else:
            with self._lock:
                (
                    students_data,
                    _,
                    explored_by_student,
                    _,
                ) = self._collect_classroom_records(norm_code)

        students_data.sort(
            key=lambda s: (-int(s["stars"]), str(s["nickname"]).casefold())
        )

        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(
            [
                "Öğrenci ID",
                "Takma Ad",
                "Sınıf Kodu",
                "Yıldız",
                "Kaşif Rütbesi",
                "Keşfedilen İl",
                "Cevaplanan Soru",
                "Doğru Sayısı",
                "Başarı Oranı (%)",
                "Tamamlanan Rota",
                "En İyi Seri",
            ]
        )
        def _safe_csv_cell(val: object) -> str:
            text_val = str(val).replace("\r", " ").replace("\n", " ")
            stripped = text_val.lstrip(" \t")
            if stripped and stripped[0] in ("=", "+", "-", "@", "\t", "\r"):
                return f"'{text_val}"
            return text_val

        for s in students_data:
            sid = str(s["student_id"])
            stars = int(s["stars"])
            q_ans = int(s["questions_answered"])
            q_cor = int(s["correct_answers"])
            acc_pct = round((q_cor / q_ans) * 100.0, 1) if q_ans > 0 else 0.0
            writer.writerow(
                [
                    _safe_csv_cell(sid),
                    _safe_csv_cell(s["nickname"]),
                    _safe_csv_cell(s["classroom_code"]),
                    stars,
                    compute_rank(stars),
                    len(explored_by_student.get(sid, set())),
                    q_ans,
                    q_cor,
                    acc_pct,
                    int(s["routes_completed"]),
                    int(s["best_streak"]),
                ]
            )

        return "\ufeff" + buf.getvalue()
