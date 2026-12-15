"""Unit tests for Child-Safety, Readability, Anti-Spoiler & Structural Guardrails."""

from __future__ import annotations

from app.ai.guardrails import (
    check_anti_spoiler,
    check_child_safety,
    check_readability,
    validate_hint,
    validate_question,
)


def test_child_safety_catches_banned_words_and_phrases() -> None:
    unsafe_samples = [
        "Yanlış yaptın kaybettin, bir daha dene.",
        "Bu cevabı nasıl bilemedin aptal!",
        "Bölgede büyük bir savaş ve şiddet yaşandı.",
        "Çok kötü bir tahmin oldu.",
        "Bu hikâyede korkunç bir ölüm var.",
    ]
    for sample in unsafe_samples:
        violations = check_child_safety(sample)
        assert violations, f"Expected child-safety violation for: {sample}"


def test_child_safety_allows_benign_geographical_turkish_words() -> None:
    safe_samples = [
        "Hasan Dağı sönmüş bir volkan olarak İç Anadolu'da yükselir.",
        "Marmara Bölgesi Balkan coğrafyasıyla kültürel köprü kurar.",
        "Harika gözlem! Çanakkale Boğazı iki kıtayı birbirine bağlar.",
    ]
    for sample in safe_samples:
        assert check_child_safety(sample) == []


def test_anti_spoiler_catches_province_name_leaks_with_turkish_casing() -> None:
    assert check_anti_spoiler("İstanbul'da boğaz çok güzeldir.", "İstanbul")
    assert check_anti_spoiler("Bu il istanbul şehridir.", "İstanbul")
    assert check_anti_spoiler("Ünlü Van Gölü bu ilimizdedir.", "Van")
    assert check_anti_spoiler("Hakkari yüksek dağlarıyla tanınır.", "Hakkâri")
    assert check_anti_spoiler("Şanlıurfa'da Göbeklitepe bulunur.", "Şanlıurfa")


def test_anti_spoiler_avoids_substring_false_positives() -> None:
    # "hayvan" contains "van", "olmuş" contains "muş" — must NOT falsely flag
    assert check_anti_spoiler("Bu bölgede sevimli evcil hayvan türleri yaşar.", "Van") == []
    assert check_anti_spoiler("Doğal güzelliklerle dolu kurulmuş bir şehirdir.", "Muş") == []


def test_readability_rejects_empty_and_overly_long_sentences() -> None:
    assert check_readability("   ")
    long_sentence = " ".join(["kelime"] * 32) + "."
    violations = check_readability(long_sentence)
    assert any("too_long" in v for v in violations)


def test_validate_hint_and_question_valid_content_passes() -> None:
    hint_res = validate_hint(
        "Akdeniz Bölgesi'nde güneşli kıyıları ve turunçgil bahçeleriyle tanınan bir ilimizdir.",
        forbidden_province_name="Antalya",
    )
    assert hint_res.passed
    assert hint_res.violations == []

    options = [
        {"id": "A", "text": "Antalya"},
        {"id": "B", "text": "Mersin"},
        {"id": "C", "text": "Adana"},
        {"id": "D", "text": "Isparta"},
    ]
    q_res = validate_question(
        prompt="Haritada parlayan bu ilimiz Akdeniz Bölgesi içindedir. Adı nedir?",
        options=options,
        correct_option_id="A",
        mode="identify_province",
        province_name="Antalya",
        explanation="Antalya, şelaleleri ve antik kentleriyle Akdeniz'in incisi bir ilimizdir.",
        encouragement_correct="Harika gözlem! Doğru ili buldun.",
        encouragement_wrong="Güzel bir deneme! Şimdi doğru bilgiyi keşfedelim.",
    )
    assert q_res.passed
    assert q_res.violations == []


def test_validate_question_catches_structural_and_spoiler_errors() -> None:
    duplicate_options = [
        {"id": "A", "text": "İzmir"},
        {"id": "B", "text": "İzmir"},
        {"id": "C", "text": "Aydın"},
        {"id": "D", "text": "Muğla"},
    ]
    res = validate_question(
        prompt="Haritada parlayan İzmir ilimizin adı nedir?",
        options=duplicate_options,
        correct_option_id="A",
        mode="identify_province",
        province_name="İzmir",
    )
    assert not res.passed
    assert any("anti_spoiler" in v for v in res.violations)
    assert any("duplicate_option_text" in v for v in res.violations)
