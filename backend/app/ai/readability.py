"""Ateşman (1997) Turkish Readability Formula & Corpus Auditor (Faz 5).

Implements the exact Ateşman (1997) Turkish readability index:
    Score = 198.825 - 40.175 * X1 - 2.610 * X2   (clamped to [0.0, 100.0])

where:
- X1 = average number of Turkish syllables per word (vowel count, min 1 per word)
- X2 = average number of words per sentence

Official Ateşman bands:
- >= 90 : Çok Kolay
- >= 70 : Kolay
- >= 50 : Orta Güçlükte (İlkokul 4. Sınıf Coğrafya Bandı)
- >= 30 : Zor
- <  30 : Çok Zor
"""

from __future__ import annotations

import re
import statistics
from dataclasses import dataclass
from typing import TYPE_CHECKING, Sequence

if TYPE_CHECKING:
    from app.services.data_loader import ProvinceRepository

TURKISH_VOWELS: frozenset[str] = frozenset("aeıioöuüAEIİOÖUÜâîûÂÎÛ")
_WORD_RE = re.compile(r"[A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]+")
_SENTENCE_SPLIT_RE = re.compile(r"[.!?\n]+")

ATESMAN_TARGET_GRADE = "İlkokul 3-4. Sınıf (8–10 Yaş, MEB)"


@dataclass(frozen=True)
class ReadabilityMetrics:
    """Ateşman (1997) readability measurements for a single Turkish text."""

    score: float
    band: str
    avg_syllables_per_word: float
    avg_words_per_sentence: float
    word_count: int
    sentence_count: int


@dataclass(frozen=True)
class CorpusReadabilitySummary:
    """Aggregate Ateşman (1997) readability summary over a corpus of Turkish texts."""

    mean_score: float
    median_score: float
    min_score: float
    max_score: float
    pct_above_50: float
    pct_above_70: float
    band: str
    sample_size: int


def count_turkish_syllables(word: str) -> int:
    """Count Turkish syllables by counting Turkish vowels (min 1 for any non-empty word)."""
    if not word:
        return 0
    letters = _WORD_RE.findall(word)
    if not letters:
        return 0
    joined = "".join(letters)
    vowel_count = sum(1 for ch in joined if ch in TURKISH_VOWELS)
    return max(1, vowel_count)


def classify_atesman_band(score: float) -> str:
    """Map an Ateşman readability score [0, 100] to its official Turkish difficulty band."""
    if score >= 90.0:
        return "Çok Kolay"
    if score >= 70.0:
        return "Kolay"
    if score >= 50.0:
        return "Orta Güçlükte (İlkokul 4. Sınıf Coğrafya Bandı)"
    if score >= 30.0:
        return "Zor"
    return "Çok Zor"


def evaluate_text_readability(text: str) -> ReadabilityMetrics:
    """Compute exact Ateşman (1997) readability metrics for a Turkish text."""
    cleaned = (text or "").strip()
    if not cleaned:
        return ReadabilityMetrics(
            score=0.0,
            band=classify_atesman_band(0.0),
            avg_syllables_per_word=0.0,
            avg_words_per_sentence=0.0,
            word_count=0,
            sentence_count=0,
        )

    words = _WORD_RE.findall(cleaned)
    if not words:
        return ReadabilityMetrics(
            score=0.0,
            band=classify_atesman_band(0.0),
            avg_syllables_per_word=0.0,
            avg_words_per_sentence=0.0,
            word_count=0,
            sentence_count=0,
        )

    sentence_segments = [
        seg.strip()
        for seg in _SENTENCE_SPLIT_RE.split(cleaned)
        if _WORD_RE.findall(seg)
    ]
    sentence_count = max(1, len(sentence_segments))
    word_count = len(words)

    total_syllables = sum(count_turkish_syllables(w) for w in words)
    x1 = total_syllables / word_count
    x2 = word_count / sentence_count

    raw_score = 198.825 - 40.175 * x1 - 2.610 * x2
    clamped_score = min(max(raw_score, 0.0), 100.0)

    return ReadabilityMetrics(
        score=round(clamped_score, 2),
        band=classify_atesman_band(clamped_score),
        avg_syllables_per_word=round(x1, 4),
        avg_words_per_sentence=round(x2, 4),
        word_count=word_count,
        sentence_count=sentence_count,
    )


def evaluate_corpus_readability(texts: Sequence[str]) -> CorpusReadabilitySummary:
    """Evaluate Ateşman (1997) readability across a collection of Turkish texts."""
    valid_scores: list[float] = []
    for raw in texts:
        cleaned = (raw or "").strip()
        if not cleaned:
            continue
        metrics = evaluate_text_readability(cleaned)
        if metrics.word_count > 0:
            valid_scores.append(metrics.score)

    if not valid_scores:
        return CorpusReadabilitySummary(
            mean_score=0.0,
            median_score=0.0,
            min_score=0.0,
            max_score=0.0,
            pct_above_50=0.0,
            pct_above_70=0.0,
            band=classify_atesman_band(0.0),
            sample_size=0,
        )

    n = len(valid_scores)
    mean_val = statistics.mean(valid_scores)
    median_val = statistics.median(valid_scores)
    pct_50 = sum(1 for s in valid_scores if s >= 50.0) / n
    pct_70 = sum(1 for s in valid_scores if s >= 70.0) / n

    return CorpusReadabilitySummary(
        mean_score=round(mean_val, 2),
        median_score=round(median_val, 2),
        min_score=round(min(valid_scores), 2),
        max_score=round(max(valid_scores), 2),
        pct_above_50=round(pct_50, 4),
        pct_above_70=round(pct_70, 4),
        band=classify_atesman_band(mean_val),
        sample_size=n,
    )


def collect_repository_corpus(repo: ProvinceRepository) -> list[str]:
    """Collect all curated Turkish pedagogical texts from the 81-province repository."""
    repo.ensure_loaded()
    texts: list[str] = []
    for prov in repo.provinces:
        for item in prov.features.geographical:
            if item and item.strip():
                texts.append(item.strip())
        for item in prov.features.historical:
            if item and item.strip():
                texts.append(item.strip())
        for item in prov.features.regional:
            if item and item.strip():
                texts.append(item.strip())
        if prov.fun_fact and prov.fun_fact.strip():
            texts.append(prov.fun_fact.strip())
        if prov.short_intro and prov.short_intro.strip():
            texts.append(prov.short_intro.strip())
        for hint in prov.hints:
            if hint and hint.strip():
                texts.append(hint.strip())
    return texts
