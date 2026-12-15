"""Bayesian Knowledge Tracing (BKT) and Vygotsky ZPD adaptive province selector."""

from __future__ import annotations

import random
from dataclasses import dataclass
from typing import Any, Mapping, Sequence


@dataclass(frozen=True)
class BKTParams:
    """Standard 4-parameter Bayesian Knowledge Tracing configuration.

    Parameters match Corbett & Anderson (1994) tuned for primary school geography:
    - p_init: Initial probability a learner already knows a region/province skill.
    - p_transit: Probability of transitioning from unmastered to mastered per step.
    - p_slip: Probability of answering incorrectly despite knowing the skill.
    - p_guess: Probability of answering correctly by guessing (4-option MCQ = 0.25).
    """

    p_init: float = 0.25
    p_transit: float = 0.18
    p_slip: float = 0.10
    p_guess: float = 0.25


DEFAULT_BKT_PARAMS = BKTParams()

# Bounds to prevent numerical underflow / degenerate probabilities
MIN_MASTERY = 0.001
MAX_MASTERY = 0.999


def update_mastery(
    prior: float,
    is_correct: bool,
    params: BKTParams = DEFAULT_BKT_PARAMS,
) -> float:
    """Update learner mastery probability P(L) via exact Bayes' theorem + transition.

    - If correct:
        P(L | obs=1) = [P(L) * (1 - P(S))] / [P(L) * (1 - P(S)) + (1 - P(L)) * P(G)]
    - If wrong:
        P(L | obs=0) = [P(L) * P(S)] / [P(L) * P(S) + (1 - P(L)) * (1 - P(G))]
    - Learning transition:
        P(L_{t+1}) = P(L | obs) + (1 - P(L | obs)) * P(T)
    """
    p_l = min(max(float(prior), MIN_MASTERY), MAX_MASTERY)

    if is_correct:
        numerator = p_l * (1.0 - params.p_slip)
        denominator = numerator + (1.0 - p_l) * params.p_guess
    else:
        numerator = p_l * params.p_slip
        denominator = numerator + (1.0 - p_l) * (1.0 - params.p_guess)

    p_given_obs = numerator / denominator if denominator > 0 else p_l
    posterior = p_given_obs + (1.0 - p_given_obs) * params.p_transit
    return round(min(max(posterior, MIN_MASTERY), MAX_MASTERY), 6)


def target_difficulty_tier(mastery: float) -> int:
    """Map BKT mastery probability to Vygotsky ZPD difficulty tier (1, 2, or 3).

    - Tier 1 (Foundational / iconic provinces): mastery < 0.45
    - Tier 2 (Intermediate provinces): 0.45 <= mastery <= 0.72
    - Tier 3 (Challenge / mastery provinces): mastery > 0.72
    """
    if mastery < 0.45:
        return 1
    if mastery <= 0.72:
        return 2
    return 3


def recommend_adaptive_mode(mastery: float, question_index: int = 0) -> str:
    """Select an appropriate quiz mode for adaptive_mix based on learner mastery & rotation."""
    if mastery < 0.45:
        rotation = (
            "identify_province",
            "select_true_feature",
            "identify_province",
            "select_true_feature",
            "select_false_feature",
        )
    elif mastery <= 0.72:
        rotation = (
            "identify_province",
            "select_true_feature",
            "select_false_feature",
        )
    else:
        rotation = (
            "select_false_feature",
            "select_true_feature",
            "identify_province",
            "select_false_feature",
        )
    return rotation[question_index % len(rotation)]


def _get_field(item: Any, key: str, default: Any = None) -> Any:
    if isinstance(item, Mapping):
        return item.get(key, default)
    return getattr(item, key, default)


def select_zpd_province(
    provinces: Sequence[Any],
    region_mastery: Mapping[str, float],
    province_mastery: Mapping[int, float] | None = None,
    recent_plates: Sequence[int] | None = None,
    explored_plates: Sequence[int] | None = None,
    region_id: str | None = None,
    rng: random.Random | None = None,
) -> Any:
    """Select the next optimal province within the learner's Zone of Proximal Development.

    Selection priorities:
    1. Respect explicit region filter when requested.
    2. Prioritize under-explored regions and regions with lower mastery (spaced coverage).
    3. Match the province's `difficulty_tier` to `target_difficulty_tier(region_mastery)`.
    4. Apply spaced repetition: avoid recently presented plates and revisit low-mastery plates.
    """
    if not provinces:
        raise ValueError("Cannot select ZPD province from an empty province collection.")

    candidates = list(provinces)
    if region_id:
        filtered = [p for p in candidates if _get_field(p, "region_id") == region_id]
        if filtered:
            candidates = filtered

    province_mastery = province_mastery or {}
    recent_list = list(recent_plates or [])
    recent_window = set(recent_list[-6:])
    immediate_last = recent_list[-1] if recent_list else None
    explored_set = set(explored_plates or [])
    selector_rng = rng or random

    # Compute regional exploration ratios to encourage balanced coverage across all 7 regions
    region_totals: dict[str, int] = {}
    region_explored: dict[str, int] = {}
    for p in candidates:
        rid = str(_get_field(p, "region_id", ""))
        plate = int(_get_field(p, "plate"))
        region_totals[rid] = region_totals.get(rid, 0) + 1
        if plate in explored_set:
            region_explored[rid] = region_explored.get(rid, 0) + 1

    scored: list[tuple[float, Any]] = []
    for prov in candidates:
        plate = int(_get_field(prov, "plate"))
        rid = str(_get_field(prov, "region_id", ""))
        prov_tier = int(_get_field(prov, "difficulty_tier", 1))

        r_mastery = float(region_mastery.get(rid, DEFAULT_BKT_PARAMS.p_init))
        p_mastery = float(province_mastery.get(plate, r_mastery))
        desired_tier = target_difficulty_tier(r_mastery)

        # 1. ZPD difficulty match (strongest pedagogical signal)
        tier_gap = abs(prov_tier - desired_tier)
        if tier_gap == 0:
            score = 4.0
        elif tier_gap == 1:
            score = 1.8
        else:
            score = 0.2

        # 2. Under-explored region boost
        total_in_region = max(region_totals.get(rid, 1), 1)
        explored_ratio = region_explored.get(rid, 0) / total_in_region
        score += (1.0 - explored_ratio) * 1.5

        # 3. Regions not yet mastered (< 0.72) get priority over fully mastered regions
        if r_mastery < 0.65:
            score += (0.75 - r_mastery) * 1.2

        # 4. Spaced repetition: prioritize low-mastery provinces & penalize very recent repeats
        score += (1.0 - p_mastery) * 1.0
        if plate == immediate_last:
            score -= 6.0
        elif plate in recent_window:
            # More recent -> higher penalty
            recency_rank = recent_list[-6:].index(plate) + 1
            score -= 1.2 + 0.4 * recency_rank

        # Small jitter to avoid rigid repetition among equally optimal provinces
        score += selector_rng.uniform(0.0, 0.35)
        scored.append((score, prov))

    scored.sort(key=lambda item: item[0], reverse=True)
    return scored[0][1]
