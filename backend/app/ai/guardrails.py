"""Child-Safety, Readability, Anti-Spoiler & Structural Guardrail Engine."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Mapping, Sequence

# Turkish-aware case folding map (handles dotted/dotless I and circumflexes)
_TR_LOWER_MAP = str.maketrans(
    {
        "I": "ı",
        "İ": "i",
        "Ş": "ş",
        "Ğ": "ğ",
        "Ü": "ü",
        "Ö": "ö",
        "Ç": "ç",
        "Â": "a",
        "â": "a",
        "Î": "i",
        "î": "i",
        "Û": "u",
        "û": "u",
    }
)

_TR_LETTER_CLASS = r"a-zçğıöşü"
_SENTENCE_SPLIT_RE = re.compile(r"[.!?\n]+")
_WORD_RE = re.compile(r"[0-9A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]+")

# Multi-word banned punitive/negative phrases
BANNED_PHRASES: tuple[str, ...] = (
    "yanlış yaptın kaybettin",
    "başarısız oldun",
    "hiçbir şey bilmiyorsun",
    "çok kötü",
    "puanın düştü",
    "seni eledim",
)

# Single-word stems banned for 8-10 year old primary school children
BANNED_WORD_STEMS: tuple[str, ...] = (
    "aptal",
    "salak",
    "gerizekalı",
    "beceriksiz",
    "tembel",
    "ezik",
    "kötü",
    "savaş",
    "ölüm",
    "şiddet",
    "silah",
    "cinayet",
    "terör",
    "nefret",
    "korkunç",
    "kaybettin",
)

# Exact-word bans (avoiding false positives like "volkan", "başkan", "balkan")
BANNED_EXACT_WORDS: tuple[str, ...] = (
    "kan",
    "ceza",
)

MAX_WORDS_PER_SENTENCE = 28
VALID_OPTION_IDS: tuple[str, ...] = ("A", "B", "C", "D")


def turkish_lower(text: str) -> str:
    """Convert Turkish text to lowercase safely, normalizing İ/I and circumflexes."""
    return text.translate(_TR_LOWER_MAP).lower().replace("\u0307", "")


def _strip_diacritics_ascii(text: str) -> str:
    """Create an ASCII-folded version for robust anti-spoiler matching."""
    folded = turkish_lower(text)
    return folded.translate(
        str.maketrans(
            {
                "ç": "c",
                "ğ": "g",
                "ı": "i",
                "ö": "o",
                "ş": "s",
                "ü": "u",
            }
        )
    )


@dataclass
class GuardrailResult:
    """Structured outcome of running the pedagogical & safety guardrail suite."""

    passed: bool
    violations: list[str] = field(default_factory=list)


def check_child_safety(text: str) -> list[str]:
    """Detect banned/inappropriate words or harsh punitive phrases for ages 8-10."""
    violations: list[str] = []
    lowered = turkish_lower(text)

    for phrase in BANNED_PHRASES:
        if phrase in lowered:
            violations.append(f"child_safety:banned_phrase:{phrase}")

    for stem in BANNED_WORD_STEMS:
        pattern = rf"(?<![{_TR_LETTER_CLASS}]){re.escape(stem)}[{_TR_LETTER_CLASS}]*"
        if re.search(pattern, lowered):
            violations.append(f"child_safety:banned_word:{stem}")

    for word in BANNED_EXACT_WORDS:
        pattern = rf"(?<![{_TR_LETTER_CLASS}]){re.escape(word)}(?![{_TR_LETTER_CLASS}])"
        if re.search(pattern, lowered):
            violations.append(f"child_safety:banned_word:{word}")

    return violations


def check_readability(text: str, max_words_per_sentence: int = MAX_WORDS_PER_SENTENCE) -> list[str]:
    """Verify non-empty Turkish text with age-appropriate sentence length (<= 28 words)."""
    violations: list[str] = []
    cleaned = text.strip()
    if not cleaned:
        violations.append("readability:empty_text")
        return violations

    words_total = _WORD_RE.findall(cleaned)
    if not words_total:
        violations.append("readability:no_words")
        return violations

    sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(cleaned) if s.strip()]
    for idx, sentence in enumerate(sentences, start=1):
        word_count = len(_WORD_RE.findall(sentence))
        if word_count > max_words_per_sentence:
            violations.append(
                f"readability:sentence_{idx}_too_long:{word_count}>{max_words_per_sentence}"
            )

    return violations


def check_anti_spoiler(text: str, forbidden_province_name: str) -> list[str]:
    """Ensure the target province's own name is NOT leaked in hints or identify prompts."""
    if not forbidden_province_name or not forbidden_province_name.strip():
        return []

    violations: list[str] = []
    lowered_text = turkish_lower(text)
    lowered_name = turkish_lower(forbidden_province_name.strip())

    # Build candidate forms (exact Turkish lowercase + ASCII-folded for names like Hakkâri/Hakkari)
    # Match whole word or Turkish apostrophe-suffixed word; for names >= 5 chars also catch un-apostrophed suffixes
    if len(lowered_name) >= 5:
        pattern = rf"(?<![{_TR_LETTER_CLASS}]){re.escape(lowered_name)}(?:['’]?[{_TR_LETTER_CLASS}]*)?"
    else:
        pattern = rf"(?<![{_TR_LETTER_CLASS}]){re.escape(lowered_name)}(?![{_TR_LETTER_CLASS}])"

    if re.search(pattern, lowered_text):
        violations.append(f"anti_spoiler:leaked_province_name:{forbidden_province_name}")
        return violations

    # Secondary ASCII-folded check (catches e.g. 'Istanbul' leaking 'İstanbul' or 'Sanliurfa' leaking 'Şanlıurfa')
    ascii_text = _strip_diacritics_ascii(text)
    ascii_name = _strip_diacritics_ascii(forbidden_province_name.strip())
    if len(ascii_name) >= 5:
        ascii_pattern = rf"(?<![a-z]){re.escape(ascii_name)}(?:['’]?[a-z]*)?"
    else:
        ascii_pattern = rf"(?<![a-z]){re.escape(ascii_name)}(?![a-z])"

    if re.search(ascii_pattern, ascii_text):
        violations.append(f"anti_spoiler:leaked_province_name:{forbidden_province_name}")

    return violations


def check_question_structure(
    options: Sequence[Mapping[str, str] | object],
    correct_option_id: str,
) -> list[str]:
    """Validate MCQ has 4 distinct options A/B/C/D and exactly 1 valid correct_option_id."""
    violations: list[str] = []
    if len(options) != 4:
        violations.append(f"structure:expected_4_options_got_{len(options)}")
        return violations

    seen_ids: list[str] = []
    seen_texts: set[str] = set()

    for opt in options:
        if isinstance(opt, Mapping):
            opt_id = str(opt.get("id", "")).strip()
            opt_text = str(opt.get("text", "")).strip()
        else:
            opt_id = str(getattr(opt, "id", "")).strip()
            opt_text = str(getattr(opt, "text", "")).strip()

        seen_ids.append(opt_id)
        if not opt_text:
            violations.append(f"structure:empty_option_text:{opt_id}")
        else:
            norm_text = turkish_lower(opt_text)
            if norm_text in seen_texts:
                violations.append(f"structure:duplicate_option_text:{opt_id}")
            seen_texts.add(norm_text)

    if tuple(seen_ids) != VALID_OPTION_IDS:
        if set(seen_ids) != set(VALID_OPTION_IDS):
            violations.append(f"structure:invalid_option_ids:{seen_ids}")

    if correct_option_id not in VALID_OPTION_IDS or seen_ids.count(correct_option_id) != 1:
        violations.append(f"structure:invalid_correct_option_id:{correct_option_id}")

    return violations


def validate_hint(
    hint_text: str,
    forbidden_province_name: str | None = None,
) -> GuardrailResult:
    """Run child-safety, readability, and anti-spoiler checks on a Socratic hint."""
    violations: list[str] = []
    violations.extend(check_child_safety(hint_text))
    violations.extend(check_readability(hint_text))
    if forbidden_province_name:
        violations.extend(check_anti_spoiler(hint_text, forbidden_province_name))
    return GuardrailResult(passed=len(violations) == 0, violations=violations)


def validate_question(
    *,
    prompt: str,
    options: Sequence[Mapping[str, str] | object],
    correct_option_id: str,
    mode: str,
    province_name: str | None = None,
    explanation: str | None = None,
    encouragement_correct: str | None = None,
    encouragement_wrong: str | None = None,
) -> GuardrailResult:
    """Run complete pedagogical, safety, anti-spoiler, and structural checks on a quiz item."""
    violations: list[str] = []

    # 1. Prompt safety & readability
    violations.extend(check_child_safety(prompt))
    violations.extend(check_readability(prompt))

    # 2. Anti-spoiler for identify_province prompts
    if mode == "identify_province" and province_name:
        violations.extend(check_anti_spoiler(prompt, province_name))

    # 3. Structural check on options & correct answer
    violations.extend(check_question_structure(options, correct_option_id))

    # 4. Option text safety & readability
    for opt in options:
        opt_text = opt.get("text", "") if isinstance(opt, Mapping) else getattr(opt, "text", "")
        if opt_text:
            violations.extend(check_child_safety(str(opt_text)))
            violations.extend(check_readability(str(opt_text)))

    # 5. Optional explanation & feedback messages
    for extra_label, extra_text in (
        ("explanation", explanation),
        ("encouragement_correct", encouragement_correct),
        ("encouragement_wrong", encouragement_wrong),
    ):
        if extra_text is not None:
            for v in check_child_safety(extra_text):
                violations.append(f"{extra_label}:{v}")
            for v in check_readability(extra_text):
                violations.append(f"{extra_label}:{v}")

    return GuardrailResult(passed=len(violations) == 0, violations=violations)
