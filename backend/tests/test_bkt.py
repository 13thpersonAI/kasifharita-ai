"""Unit tests for Bayesian Knowledge Tracing (BKT) and Vygotsky ZPD selection."""

from __future__ import annotations

import random

import pytest

from app.ai.bkt import (
    DEFAULT_BKT_PARAMS,
    recommend_adaptive_mode,
    select_zpd_province,
    target_difficulty_tier,
    update_mastery,
)
from app.services.data_loader import ProvinceRepository


def test_bkt_exact_bayes_formula_correct_and_wrong() -> None:
    p = DEFAULT_BKT_PARAMS
    prior = 0.40

    # Exact manual Bayes computation for correct observation
    p_obs_correct = (prior * (1 - p.p_slip)) / (
        prior * (1 - p.p_slip) + (1 - prior) * p.p_guess
    )
    expected_correct = round(p_obs_correct + (1 - p_obs_correct) * p.p_transit, 6)
    actual_correct = update_mastery(prior, is_correct=True)
    assert actual_correct == pytest.approx(expected_correct, abs=1e-6)
    assert actual_correct > prior

    # Exact manual Bayes computation for wrong observation
    p_obs_wrong = (prior * p.p_slip) / (
        prior * p.p_slip + (1 - prior) * (1 - p.p_guess)
    )
    expected_wrong = round(p_obs_wrong + (1 - p_obs_wrong) * p.p_transit, 6)
    actual_wrong = update_mastery(prior, is_correct=False)
    assert actual_wrong == pytest.approx(expected_wrong, abs=1e-6)
    assert actual_wrong < prior


def test_bkt_rises_on_correct_drops_on_wrong_from_initial() -> None:
    prior = DEFAULT_BKT_PARAMS.p_init
    after_correct = update_mastery(prior, True)
    after_wrong = update_mastery(prior, False)

    assert after_correct > prior
    assert after_wrong < prior


def test_bkt_stays_strictly_bounded_in_unit_interval() -> None:
    m_high = DEFAULT_BKT_PARAMS.p_init
    m_low = DEFAULT_BKT_PARAMS.p_init
    for _ in range(60):
        m_high = update_mastery(m_high, True)
        m_low = update_mastery(m_low, False)
        assert 0.0 < m_high < 1.0
        assert 0.0 < m_low < 1.0

    assert m_high > 0.95
    assert m_low < 0.30


def test_zpd_difficulty_tier_thresholds() -> None:
    assert target_difficulty_tier(0.10) == 1
    assert target_difficulty_tier(0.44) == 1
    assert target_difficulty_tier(0.45) == 2
    assert target_difficulty_tier(0.72) == 2
    assert target_difficulty_tier(0.73) == 3
    assert target_difficulty_tier(0.95) == 3


def test_select_zpd_province_matches_mastery_band_and_avoids_immediate_repeat() -> None:
    repo = ProvinceRepository()
    repo.load()
    provinces = repo.provinces

    # Novice in Karadeniz -> should pick Tier 1 province
    low_mastery = {r.id: 0.25 for r in repo.regions}
    chosen_novice = select_zpd_province(
        provinces=provinces,
        region_mastery=low_mastery,
        region_id="karadeniz",
        rng=random.Random(42),
    )
    assert chosen_novice.region_id == "karadeniz"
    assert chosen_novice.difficulty_tier == 1

    # Intermediate in Karadeniz -> should pick Tier 2 province
    mid_mastery = {r.id: 0.60 for r in repo.regions}
    chosen_mid = select_zpd_province(
        provinces=provinces,
        region_mastery=mid_mastery,
        region_id="karadeniz",
        rng=random.Random(42),
    )
    assert chosen_mid.region_id == "karadeniz"
    assert chosen_mid.difficulty_tier == 2

    # Expert in Karadeniz -> should pick Tier 3 province
    high_mastery = {r.id: 0.85 for r in repo.regions}
    chosen_high = select_zpd_province(
        provinces=provinces,
        region_mastery=high_mastery,
        region_id="karadeniz",
        rng=random.Random(42),
    )
    assert chosen_high.region_id == "karadeniz"
    assert chosen_high.difficulty_tier == 3

    # Passing immediate recent plate avoids repeating the exact same province
    next_pick = select_zpd_province(
        provinces=provinces,
        region_mastery=high_mastery,
        recent_plates=[chosen_high.plate],
        region_id="karadeniz",
        rng=random.Random(42),
    )
    assert next_pick.plate != chosen_high.plate


def test_recommend_adaptive_mode_rotates_all_three_modes() -> None:
    modes_low = {recommend_adaptive_mode(0.25, i) for i in range(6)}
    modes_mid = {recommend_adaptive_mode(0.60, i) for i in range(6)}
    modes_high = {recommend_adaptive_mode(0.85, i) for i in range(6)}
    expected = {"identify_province", "select_true_feature", "select_false_feature"}

    assert modes_low == expected
    assert modes_mid == expected
    assert modes_high == expected
