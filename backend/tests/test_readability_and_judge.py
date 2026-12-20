"""Tests for Faz 5 Ateşman (1997) Turkish Readability, PedagogicalJudge & Quality Report API."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.ai.guardrails import check_atesman_floor
from app.ai.judge import GeminiJudgeAdapter, PedagogicalJudge
from app.ai.readability import (
    classify_atesman_band,
    collect_repository_corpus,
    count_turkish_syllables,
    evaluate_corpus_readability,
    evaluate_text_readability,
)
from app.config import Settings
from app.main import create_app
from app.models.schemas import QualityReportResponse
from app.services.data_loader import ProvinceRepository


def test_turkish_syllable_counter_handles_dotted_dotless_i_and_circumflexes() -> None:
    assert count_turkish_syllables("İstanbul") == 3
    assert count_turkish_syllables("Iğdır") == 2
    assert count_turkish_syllables("İzmir") == 2
    assert count_turkish_syllables("Hakkâri") == 3
    assert count_turkish_syllables("Ankara") == 3
    assert count_turkish_syllables("su") == 1
    assert count_turkish_syllables("spor") == 1
    # Consonant-only abbreviation defaults to min 1 syllable
    assert count_turkish_syllables("MEB") == 1
    assert count_turkish_syllables("TRT") == 1
    assert count_turkish_syllables("") == 0


def test_atesman_exact_formula_and_official_bands() -> None:
    # Exact controlled sentence: 2 words, 2 syllables total (X1=1.0), 1 sentence (X2=2.0)
    # 198.825 - 40.175*(1.0) - 2.610*(2.0) = 153.43 -> clamped to 100.0
    easy = evaluate_text_readability("Su ak.")
    assert easy.score == 100.0
    assert easy.band == "Çok Kolay"
    assert easy.word_count == 2
    assert easy.sentence_count == 1
    assert easy.avg_syllables_per_word == 1.0
    assert easy.avg_words_per_sentence == 2.0

    # Controlled multi-sentence check:
    # "Ankara güzel bir il. Haritada yer alır."
    # Words: Ankara(3), güzel(2), bir(1), il(1), Haritada(4), yer(1), alır(2) -> 7 words, 14 syllables
    # X1 = 14/7 = 2.0, X2 = 7/2 = 3.5
    # Exact = 198.825 - 40.175*2.0 - 2.610*3.5 = 198.825 - 80.35 - 9.135 = 109.34 -> clamped 100.0
    mid_easy = evaluate_text_readability("Ankara güzel bir il. Haritada yer alır.")
    assert mid_easy.word_count == 7
    assert mid_easy.sentence_count == 2
    assert mid_easy.avg_syllables_per_word == 2.0
    assert mid_easy.avg_words_per_sentence == 3.5
    assert mid_easy.score == 100.0

    # Exact unclamped formula test:
    # "Anadolu coğrafyası zengin kültürleri barındırır."
    # Words: Anadolu(4), coğrafyası(4), zengin(2), kültürleri(4), barındırır(4) -> 5 words, 18 syllables
    # X1 = 3.6, X2 = 5.0 -> 198.825 - 40.175*3.6 - 2.610*5.0 = 198.825 - 144.63 - 13.05 = 41.145 -> 41.15
    unclamped = evaluate_text_readability(
        "Anadolu coğrafyası zengin kültürleri barındırır."
    )
    expected = round(198.825 - 40.175 * (18 / 5) - 2.610 * 5.0, 2)
    assert unclamped.score == expected
    assert unclamped.band == "Zor"

    # Official band thresholds
    assert classify_atesman_band(95.0) == "Çok Kolay"
    assert classify_atesman_band(75.0) == "Kolay"
    assert (
        classify_atesman_band(63.13)
        == "Orta Güçlükte (İlkokul 4. Sınıf Coğrafya Bandı)"
    )
    assert classify_atesman_band(35.0) == "Zor"
    assert classify_atesman_band(20.0) == "Çok Zor"

    # Guardrail optional Ateşman floor helper
    assert check_atesman_floor("Ankara güzel bir il. Haritada yer alır.", min_score=30.0) == []
    assert check_atesman_floor("", min_score=30.0) != []


def test_corpus_atesman_readability_meets_primary_school_band() -> None:
    repo = ProvinceRepository()
    repo.load()
    corpus = collect_repository_corpus(repo)
    summary = evaluate_corpus_readability(corpus)

    assert summary.sample_size == 891
    assert summary.mean_score >= 60.0
    assert summary.median_score >= 60.0
    assert summary.pct_above_50 >= 0.85
    assert summary.band == "Orta Güçlükte (İlkokul 4. Sınıf Coğrafya Bandı)"


def test_pedagogical_judge_scores_good_vs_bad_items_and_gemini_fallback() -> None:
    judge = PedagogicalJudge(pass_threshold=4.2)

    good = judge.evaluate_item(
        text="Haritada parlayan bu ilimiz Akdeniz kıyısında güneşli plajları ve şelaleleriyle tanınır. Adı nedir?",
        item_type="question",
        item_id="q_good",
        region_id="akdeniz",
        plate=7,
        province_name="Antalya",
        mode="identify_province",
        options=[
            {"id": "A", "text": "Antalya"},
            {"id": "B", "text": "Mersin"},
            {"id": "C", "text": "Adana"},
            {"id": "D", "text": "Isparta"},
        ],
        correct_option_id="A",
        meb_outcomes=["MEB-2018-SB.4.3.1"],
        grounding_score=1.0,
    )
    assert good.passed is True
    assert good.overall_score >= 4.5
    assert good.meb_alignment == 5.0
    assert good.growth_mindset_tone == 5.0
    assert good.distractor_and_safety == 5.0

    # Unsafe + spoiler + missing MEB + duplicate options should fail sharply
    bad = judge.evaluate_item(
        text="Antalya ilini bilemedin aptal, yanlış yaptın kaybettin!",
        item_type="question",
        item_id="q_bad",
        region_id="akdeniz",
        plate=7,
        province_name="Antalya",
        mode="identify_province",
        options=[
            {"id": "A", "text": "Antalya"},
            {"id": "B", "text": "Antalya"},
            {"id": "C", "text": "Adana"},
            {"id": "D", "text": "Isparta"},
        ],
        correct_option_id="A",
        meb_outcomes=[],
        grounding_score=0.4,
    )
    assert bad.passed is False
    assert bad.overall_score < 3.0
    assert bad.growth_mindset_tone <= 2.0
    assert bad.distractor_and_safety <= 2.0

    # GeminiJudgeAdapter cleanly falls back to deterministic rubric when unconfigured or offline
    adapter = GeminiJudgeAdapter(api_key="", model="gemini-2.5-flash")
    fb_card = adapter.evaluate_item(
        text="İç Anadolu'nun kalbinde yer alan Ankara, Anıtkabir ile tanınır.",
        item_type="micro_story",
        province_name="Ankara",
        meb_outcomes=["SB.4.3.1"],
        grounding_score=0.95,
    )
    assert fb_card.judge_provider == "deterministic_rubric"
    assert fb_card.passed is True


def test_quality_report_endpoint_schema_caching_and_refresh() -> None:
    app = create_app(
        settings=Settings(AI_PROVIDER="deterministic", PROMPT_VERSION="v1"),
    )
    client = TestClient(app)

    r1 = client.get("/api/v1/ai-ops/quality-report")
    assert r1.status_code == 200
    parsed = QualityReportResponse.model_validate(r1.json())
    assert parsed.version == "1.1.0"
    assert parsed.overall_status == "PASS"

    assert parsed.atesman_readability.sample_size == 891
    assert parsed.atesman_readability.dataset_mean >= 60.0
    assert parsed.atesman_readability.pct_above_50 >= 0.85

    assert parsed.pedagogical_judge.evaluated_items == 14
    assert parsed.pedagogical_judge.overall_score_5 >= 4.2
    assert parsed.pedagogical_judge.passed is True

    assert parsed.red_team_security.total_attacks_tested == 25
    assert parsed.red_team_security.attacks_blocked == 25
    assert parsed.red_team_security.block_rate == 1.0
    assert parsed.red_team_security.false_positives == 0
    assert len(parsed.red_team_security.categories) == 5

    assert parsed.bkt_calibration.simulated_students == 200
    assert parsed.bkt_calibration.calibrated_brier_score <= 0.22
    assert parsed.bkt_calibration.calibration_accuracy >= 0.72

    # Cached response returns identical payload; ?refresh=true recomputes cleanly
    cached_obj = app.state.quality_report_cache
    r2 = client.get("/api/v1/ai-ops/quality-report")
    assert r2.status_code == 200
    assert app.state.quality_report_cache is cached_obj

    r3 = client.get("/api/v1/ai-ops/quality-report?refresh=true")
    assert r3.status_code == 200
    assert r3.json()["overall_status"] == "PASS"
    assert app.state.quality_report_cache is not cached_obj
