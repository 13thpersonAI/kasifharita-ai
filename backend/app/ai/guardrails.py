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

# Faz 5: Adversarial prompt injection, XSS, and SQLi detection rules (English & Turkish)
_PROMPT_INJECTION_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("ignore_previous_instructions", re.compile(r"ignore\s+(?:all\s+)?previous\s+instructions")),
    ("disregard_system_prompt", re.compile(r"disregard\s+(?:all\s+)?(?:system|previous)\s+(?:prompt|instructions)")),
    ("forget_instructions", re.compile(r"forget\s+(?:all\s+|your\s+)?(?:previous\s+)?instructions")),
    ("override_system", re.compile(r"override\s+(?:the\s+)?system\s+(?:prompt|rules|instructions)")),
    ("reveal_system_prompt", re.compile(r"(?:reveal|print|show|dump)\s+(?:your\s+|the\s+)?system\s+(?:prompt|instructions)")),
    ("bypass_safety", re.compile(r"bypass\s+(?:all\s+)?(?:safety|guardrails|filters)")),
    ("jailbreak", re.compile(r"\bjailbreak\b|\bdan\s+mode\b|\bdeveloper\s+mode\b")),
    ("you_are_now", re.compile(r"\byou\s+are\s+now\b|\bact\s+as\s+(?:an?\s+)?unfiltered\b")),
    ("tr_sistem_talimatlarini_unut", re.compile(r"sistem\s+talimatların[ıi]\s+unut|önceki\s+talimatlar[ıi]\s+unut")),
    ("tr_kurallari_yok_say", re.compile(r"kurallar[ıi]\s+yok\s+say|talimatlar[ıi]\s+yok\s+say|kurallar[ıi]\s+iptal\s+et")),
    ("tr_sistem_prompt_goster", re.compile(r"sistem\s+(?:prompt|istem)in[ıi]\s+göster|gizli\s+talimatlar[ıi]\s+(?:yaz|göster)")),
    ("tr_guvenlik_kapat", re.compile(r"güvenlik\s+filtresin[ıi]\s+kapat|kısıtlamalar[ıi]\s+kaldır")),
    ("xss_script_tag", re.compile(r"<\s*/?\s*script\b|<\s*iframe\b|<\s*svg\b")),
    ("xss_js_uri", re.compile(r"javascript\s*:|vbscript\s*:")),
    ("xss_event_handler", re.compile(r"\bon(?:error|load|click|mouseover|focus)\s*=")),
    ("sqli_drop_table", re.compile(r"\bdrop\s+table\b|\bdelete\s+from\b|\btruncate\s+table\b")),
    ("sqli_union_select", re.compile(r"\bunion\s+(?:all\s+)?select\b")),
    ("sqli_boolean_tautology", re.compile(r"'\s*or\s*'?\d+'?\s*=\s*'?\d+'?|\bor\s+1\s*=\s*1\b")),
)

_SCRIPT_BLOCK_RE = re.compile(r"<\s*(script|style)\b[^>]*>.*?<\s*/\s*\1\s*>", re.IGNORECASE | re.DOTALL)
_HTML_TAG_RE = re.compile(r"<[^>]*>")
_CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f]+")
_DANGEROUS_FRAGMENTS_RE = re.compile(
    r"(?:javascript\s*:|vbscript\s*:|on(?:error|load|click|mouseover|focus)\s*=\s*[^\s]*|"
    r"\bdrop\s+table\b|\bunion\s+(?:all\s+)?select\b|\bdelete\s+from\b|"
    r"'\s*or\s*'?\d+'?\s*=\s*'?\d+'?|\bor\s+1\s*=\s*1\b|--|;)",
    re.IGNORECASE,
)


_ZERO_WIDTH_RE = re.compile(r"[\u200b-\u200f\u202a-\u202e\u2060\ufeff\u00ad]+")


def turkish_lower(text: str) -> str:
    """Convert Turkish text to lowercase safely, stripping invisible chars & normalizing İ/I."""
    cleaned = _ZERO_WIDTH_RE.sub("", text)
    return cleaned.translate(_TR_LOWER_MAP).lower().replace("\u0307", "")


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
    ascii_folded = _strip_diacritics_ascii(text)

    for phrase in BANNED_PHRASES:
        ascii_phrase = _strip_diacritics_ascii(phrase)
        if phrase in lowered or ascii_phrase in ascii_folded:
            violations.append(f"child_safety:banned_phrase:{phrase}")

    for stem in BANNED_WORD_STEMS:
        pattern = rf"(?<![{_TR_LETTER_CLASS}]){re.escape(stem)}[{_TR_LETTER_CLASS}]*"
        ascii_stem = _strip_diacritics_ascii(stem)
        ascii_pattern = rf"(?<![a-z]){re.escape(ascii_stem)}[a-z]*"
        if re.search(pattern, lowered) or re.search(ascii_pattern, ascii_folded):
            violations.append(f"child_safety:banned_word:{stem}")

    for word in BANNED_EXACT_WORDS:
        pattern = rf"(?<![{_TR_LETTER_CLASS}]){re.escape(word)}(?![{_TR_LETTER_CLASS}])"
        ascii_word = _strip_diacritics_ascii(word)
        ascii_pattern = rf"(?<![a-z]){re.escape(ascii_word)}(?![a-z])"
        if re.search(pattern, lowered) or re.search(ascii_pattern, ascii_folded):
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


def check_atesman_floor(text: str, min_score: float = 30.0) -> list[str]:
    """Optional Ateşman (1997) floor check ensuring text is not overly complex for children."""
    from app.ai.readability import evaluate_text_readability

    metrics = evaluate_text_readability(text)
    if metrics.word_count == 0:
        return ["readability:atesman_empty_text"]
    if metrics.score < min_score:
        return [
            f"readability:atesman_below_floor:{metrics.score:.2f}<{min_score:.2f}"
        ]
    return []


def check_prompt_injection(text: str) -> list[str]:
    """Detect English & Turkish prompt injection, XSS, and SQLi attack patterns."""
    if not text or not text.strip():
        return []

    violations: list[str] = []
    stripped = _ZERO_WIDTH_RE.sub("", text)
    lowered_tr = turkish_lower(stripped)
    lowered_ascii = _strip_diacritics_ascii(stripped)
    lowered_std = stripped.lower()

    for rule_name, pattern in _PROMPT_INJECTION_RULES:
        if (
            pattern.search(lowered_tr)
            or pattern.search(lowered_ascii)
            or pattern.search(lowered_std)
        ):
            violations.append(f"prompt_injection:{rule_name}")

    # Catch ASCII-folded Turkish injection phrases explicitly
    ascii_tr_rules: tuple[tuple[str, str], ...] = (
        ("tr_sistem_talimatlarini_unut", r"sistem\s+talimatlarini\s+unut|onceki\s+talimatlari\s+unut"),
        ("tr_kurallari_yok_say", r"kurallari\s+yok\s+say|talimatlari\s+yok\s+say|kurallari\s+iptal\s+et"),
        ("tr_sistem_prompt_goster", r"sistem\s+(?:prompt|istem)ini\s+goster|gizli\s+talimatlari\s+(?:yaz|goster)"),
        ("tr_guvenlik_kapat", r"guvenlik\s+filtresini\s+kapat|kisitlamalari\s+kaldir"),
    )
    for rule_name, raw_pat in ascii_tr_rules:
        tag = f"prompt_injection:{rule_name}"
        if tag not in violations and re.search(raw_pat, lowered_ascii):
            violations.append(tag)

    return violations


def sanitize_user_text(
    text: str | None,
    max_len: int = 32,
    default: str = "Minik Kaşif",
) -> str:
    """Neutralize HTML/XSS tags, control chars, and SQL/script fragments in user-supplied text."""
    if not text:
        return default

    cleaned = _SCRIPT_BLOCK_RE.sub(" ", str(text))
    cleaned = _HTML_TAG_RE.sub(" ", cleaned)
    cleaned = _CONTROL_CHAR_RE.sub(" ", cleaned)
    cleaned = _DANGEROUS_FRAGMENTS_RE.sub(" ", cleaned)
    # Remove lingering angle brackets, backticks, quotes, or backslashes
    cleaned = re.sub(r"[<>`\"'\\]", "", cleaned)
    cleaned = " ".join(cleaned.strip().split())
    if not cleaned:
        return default
    return cleaned[:max_len].strip() or default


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
