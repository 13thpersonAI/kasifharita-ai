"""Adaptive Game Engine: BKT mastery tracking, ZPD selection, 4 quiz modes, explorer passport."""

from __future__ import annotations

import random
import threading
import uuid
from dataclasses import dataclass, field
from typing import Optional

from app.ai.bkt import (
    DEFAULT_BKT_PARAMS,
    recommend_adaptive_mode,
    select_zpd_province,
    target_difficulty_tier,
    update_mastery,
)
from app.ai.providers import (
    BaseAIProvider,
    GeneratedQuestionPayload,
    record_hint_telemetry,
    record_question_telemetry,
)
from app.ai.telemetry import TelemetryManager
from app.models.schemas import (
    AnswerResponse,
    ExploreResponse,
    GameMode,
    HintResponse,
    OptionId,
    QuestionResponse,
    RegionBadgeStatus,
    ResolvedGameMode,
    StudentProfileResponse,
)
from app.services.data_loader import ProvinceRepository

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


@dataclass
class ActiveQuestionRecord:
    """In-memory active question tracked until the student submits an answer."""

    question_id: str
    student_id: str
    requested_mode: GameMode
    payload: GeneratedQuestionPayload
    answered: bool = False


@dataclass
class StudentState:
    """Per-student adaptive learning state (Zero-PII anonymous session ID)."""

    student_id: str
    stars: int = 0
    streak: int = 0
    best_streak: int = 0
    total_answered: int = 0
    total_correct: int = 0
    question_counter: int = 0
    explored_plates: set[int] = field(default_factory=set)
    recent_plates: list[int] = field(default_factory=list)
    region_mastery: dict[str, float] = field(default_factory=dict)
    province_mastery: dict[int, float] = field(default_factory=dict)
    region_correct_counts: dict[str, int] = field(default_factory=dict)
    unlocked_badge_region_ids: set[str] = field(default_factory=set)


class GameEngine:
    """Coordinates BKT, ZPD selection, AI generation, guardrails, and student sessions."""

    def __init__(
        self,
        *,
        repository: ProvinceRepository,
        ai_provider: BaseAIProvider,
        telemetry: TelemetryManager,
        prompt_version: str = "v1",
        seed: Optional[int] = None,
    ) -> None:
        self._repo = repository
        self._ai = ai_provider
        self._telemetry = telemetry
        self._prompt_version = prompt_version
        self._rng = random.Random(seed) if seed is not None else random.Random()
        self._lock = threading.Lock()
        self._students: dict[str, StudentState] = {}
        self._active_questions: dict[str, ActiveQuestionRecord] = {}

    def _get_or_create_student(self, student_id: str) -> StudentState:
        state = self._students.get(student_id)
        if state is None:
            initial_mastery = {r.id: DEFAULT_BKT_PARAMS.p_init for r in self._repo.regions}
            initial_correct = {r.id: 0 for r in self._repo.regions}
            state = StudentState(
                student_id=student_id,
                region_mastery=initial_mastery,
                region_correct_counts=initial_correct,
            )
            self._students[student_id] = state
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
        rank = compute_rank(state.stars)
        accuracy = (
            round(state.total_correct / state.total_answered, 4)
            if state.total_answered > 0
            else 0.0
        )
        rec_id, rec_name = self._recommended_region(state)
        unlocked_badge_names = [b.badge_name for b in badges if b.unlocked]

        profile = StudentProfileResponse(
            student_id=state.student_id,
            stars=state.stars,
            streak=state.streak,
            best_streak=state.best_streak,
            rank=rank,
            explorer_rank=rank,
            total_answered=state.total_answered,
            answered_count=state.total_answered,
            total_correct=state.total_correct,
            correct_count=state.total_correct,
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
            recommended_region=rec_id,
            recommended_region_name=rec_name,
        )
        return profile, newly_unlocked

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
                stars_earned = EXPLORE_STAR_REWARD
                state.stars += stars_earned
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
                zpd_reason = f"Haritadan seçtiğin {province.name} ({province.region_name}) için özel soru oluşturuldu."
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

            payload = self._ai.generate_question(
                province=province,
                mode=resolved_mode,
                all_provinces=self._repo.provinces,
                prompt_version=self._prompt_version,
                rng=self._rng,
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
            )

    def submit_answer(
        self,
        *,
        student_id: str,
        question_id: str,
        selected_option_id: OptionId,
    ) -> AnswerResponse:
        """Evaluate student answer, update BKT mastery & rewards, and return growth-mindset feedback."""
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

            # Prevent double-scoring if submitted twice; update state only on first submission
            stars_earned = 0
            if not record.answered:
                record.answered = True
                posterior_region = update_mastery(prior_region, is_correct)
                posterior_province = update_mastery(prior_province, is_correct)

                state.region_mastery[payload.region_id] = posterior_region
                state.province_mastery[payload.plate] = posterior_province
                state.total_answered += 1
                state.explored_plates.add(payload.plate)

                if is_correct:
                    state.total_correct += 1
                    state.streak += 1
                    state.best_streak = max(state.best_streak, state.streak)
                    state.region_correct_counts[payload.region_id] = (
                        state.region_correct_counts.get(payload.region_id, 0) + 1
                    )
                    stars_earned = CORRECT_STAR_REWARD + (
                        STREAK_BONUS_STARS if state.streak >= 3 else 0
                    )
                    state.stars += stars_earned
                else:
                    # Growth mindset: reset streak gently, NEVER subtract earned stars!
                    state.streak = 0
            else:
                posterior_region = state.region_mastery.get(
                    payload.region_id, prior_region
                )

            correct_opt_text = next(
                (o.text for o in payload.options if o.id == payload.correct_option_id),
                "",
            )
            feedback_msg = (
                payload.encouragement_correct
                if is_correct
                else payload.encouragement_wrong
            )
            profile, newly_unlocked = self._build_profile(state)

            return AnswerResponse(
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
                explorer_rank=profile.rank,
                region_mastery=profile.region_mastery,
                mastery_before=round(prior_region, 4),
                mastery_after=round(posterior_region, 4),
                newly_unlocked_badges=newly_unlocked,
                profile=profile,
            )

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

            hint_payload = self._ai.generate_hint(
                province=province,
                tier=tier,
                mode=record.payload.mode,
                prompt_version=self._prompt_version,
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
            )
