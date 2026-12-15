"""Unit and integration tests for GameEngine, AI Providers, and Gemini fallback."""

from __future__ import annotations

import pytest

from app.ai.guardrails import validate_hint, validate_question
from app.ai.providers import DeterministicPedagogicalProvider, GeminiProvider
from app.ai.telemetry import TelemetryManager
from app.services.data_loader import ProvinceRepository
from app.services.game_engine import GameEngine


@pytest.fixture()
def engine() -> GameEngine:
    repo = ProvinceRepository()
    repo.load()
    telemetry = TelemetryManager()
    provider = DeterministicPedagogicalProvider()
    return GameEngine(
        repository=repo,
        ai_provider=provider,
        telemetry=telemetry,
        prompt_version="v1",
        seed=123,
    )


def test_identify_province_masks_name_and_has_4_unique_options(engine: GameEngine) -> None:
    q = engine.next_question(student_id="s1", mode="identify_province", plate=34)
    assert q.plate == 34
    assert q.mode == "identify_province"
    assert q.province_name is None
    assert len(q.options) == 4
    option_texts = [o.text for o in q.options]
    assert "İstanbul" in option_texts
    assert len(set(option_texts)) == 4
    assert "istanbul" not in q.prompt.lower()


def test_select_true_feature_explicit_plate(engine: GameEngine) -> None:
    q = engine.next_question(student_id="s2", mode="select_true_feature", plate=6)
    assert q.plate == 6
    assert q.mode == "select_true_feature"
    assert q.province_name == "Ankara"
    assert q.prompt == (
        "Haritada seçtiğin Ankara ilimizle ilgili aşağıdaki özelliklerden hangisi DOĞRUDUR?"
    )
    assert len(q.options) == 4
    assert len({o.text for o in q.options}) == 4

    # Verify exactly 1 option belongs to Ankara
    ankara = engine._repo.get_province(6)
    assert ankara is not None
    ankara_facts = {txt for _, txt in ankara.features.all_tagged()}
    matching = [o for o in q.options if o.text in ankara_facts]
    assert len(matching) == 1


def test_select_false_feature_explicit_plate(engine: GameEngine) -> None:
    q = engine.next_question(student_id="s3", mode="select_false_feature", plate=35)
    assert q.plate == 35
    assert q.mode == "select_false_feature"
    assert q.province_name == "İzmir"
    assert q.prompt == "Aşağıdaki özelliklerden hangisi İzmir ilimize AİT DEĞİLDİR?"
    assert len(q.options) == 4
    assert len({o.text for o in q.options}) == 4

    izmir = engine._repo.get_province(35)
    assert izmir is not None
    izmir_facts = {txt for _, txt in izmir.features.all_tagged()}
    non_matching = [o for o in q.options if o.text not in izmir_facts]
    assert len(non_matching) == 1


def test_adaptive_mix_rotates_modes_and_updates_bkt(engine: GameEngine) -> None:
    seen_modes: set[str] = set()
    for _ in range(6):
        q = engine.next_question(student_id="s4", mode="adaptive_mix")
        seen_modes.add(q.mode)
        active = engine._active_questions[q.question_id]
        ans = engine.submit_answer(
            student_id="s4",
            question_id=q.question_id,
            selected_option_id=active.payload.correct_option_id,
        )
        assert ans.is_correct is True
        assert ans.mastery_after > ans.mastery_before
        assert ans.stars_earned >= 15

    assert seen_modes == {
        "identify_province",
        "select_true_feature",
        "select_false_feature",
    }


def test_hints_tiers_1_to_3_never_leak_province_name_across_all_81_provinces(
    engine: GameEngine,
) -> None:
    # Check tricky provinces (Van, Ağrı, Muş, İstanbul, Şanlıurfa, Hakkâri) + full 81 sweep
    provider = DeterministicPedagogicalProvider()
    for prov in engine._repo.provinces:
        for tier in (1, 2, 3):
            hint_payload = provider.generate_hint(
                province=prov,
                tier=tier,
                mode="identify_province",
                prompt_version="v1",
            )
            res = validate_hint(hint_payload.hint_text, forbidden_province_name=prov.name)
            assert res.passed, (
                f"Hint failed guardrail for {prov.name} (plate {prov.plate}) tier {tier}: "
                f"{res.violations} | text={hint_payload.hint_text!r}"
            )


def test_all_81_provinces_generate_guardrail_passing_questions(engine: GameEngine) -> None:
    provider = DeterministicPedagogicalProvider()
    provinces = engine._repo.provinces
    assert len(provinces) == 81

    for prov in provinces:
        for mode in ("identify_province", "select_true_feature", "select_false_feature"):
            payload = provider.generate_question(
                province=prov,
                mode=mode,
                all_provinces=provinces,
                prompt_version="v1",
            )
            res = validate_question(
                prompt=payload.prompt,
                options=payload.options,
                correct_option_id=payload.correct_option_id,
                mode=mode,
                province_name=prov.name,
                explanation=payload.explanation,
                encouragement_correct=payload.encouragement_correct,
                encouragement_wrong=payload.encouragement_wrong,
            )
            assert res.passed, (
                f"Question failed guardrails for {prov.name} ({mode}): {res.violations}"
            )


def test_explore_mode_awards_stars_once_and_updates_passport(engine: GameEngine) -> None:
    first = engine.mark_explored("explorer_1", 1)
    assert first.newly_explored is True
    assert first.stars_earned == 5
    assert first.profile.stars == 5
    assert 1 in first.profile.explored_plates

    second = engine.mark_explored("explorer_1", 1)
    assert second.newly_explored is False
    assert second.stars_earned == 0
    assert second.profile.stars == 5


def test_gemini_provider_falls_back_on_error_and_guardrail_violation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    repo = ProvinceRepository()
    repo.load()
    van = repo.get_province(65)
    assert van is not None

    provider = GeminiProvider(api_key="fake-test-key", model="gemini-2.5-flash")

    # Case 1: Gemini returns a spoiler hint mentioning "Van" -> guardrail rejects -> fallback triggers
    monkeypatch.setattr(
        provider,
        "_call_gemini_json",
        lambda sys_i, usr_p: {"hint_text": "Bu ilimiz Van Gölü ile meşhurdur."},
    )
    hint_res = provider.generate_hint(
        province=van, tier=2, mode="identify_province", prompt_version="v1"
    )
    assert hint_res.fallback_used is True
    assert hint_res.provider == "deterministic"
    assert hint_res.guardrail_result.passed is True
    assert "guardrail_violation" in (hint_res.fallback_reason or "")

    # Case 2: Gemini raises network timeout -> fallback triggers cleanly
    def _raise_timeout(*args, **kwargs):
        raise TimeoutError("simulated timeout")

    monkeypatch.setattr(provider, "_call_gemini_json", _raise_timeout)
    q_res = provider.generate_question(
        province=van,
        mode="identify_province",
        all_provinces=repo.provinces,
        prompt_version="v1",
    )
    assert q_res.fallback_used is True
    assert q_res.provider == "deterministic"
    assert q_res.guardrail_result.passed is True
    assert "TimeoutError" in (q_res.fallback_reason or "")
