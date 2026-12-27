#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Validation script for KaşifHarita AI 81-province Turkish educational dataset.
Verifies schema integrity, official plate-to-province mapping, region consistency,
pedagogical quality, anti-leakage rules, uniqueness, readability, and child safety.
"""

from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Dict, List, Set, Tuple

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATASET_PATH = Path(__file__).resolve().parent.parent / "data" / "provinces_tr.json"
PHYSICAL_LAYERS_PATH = Path(__file__).resolve().parent.parent / "data" / "turkey_physical_layers.json"

OFFICIAL_PROVINCES: Dict[int, Tuple[str, str]] = {
    1: ("Adana", "akdeniz"),
    2: ("Adıyaman", "guneydogu-anadolu"),
    3: ("Afyonkarahisar", "ege"),
    4: ("Ağrı", "dogu-anadolu"),
    5: ("Amasya", "karadeniz"),
    6: ("Ankara", "ic-anadolu"),
    7: ("Antalya", "akdeniz"),
    8: ("Artvin", "karadeniz"),
    9: ("Aydın", "ege"),
    10: ("Balıkesir", "marmara"),
    11: ("Bilecik", "marmara"),
    12: ("Bingöl", "dogu-anadolu"),
    13: ("Bitlis", "dogu-anadolu"),
    14: ("Bolu", "karadeniz"),
    15: ("Burdur", "akdeniz"),
    16: ("Bursa", "marmara"),
    17: ("Çanakkale", "marmara"),
    18: ("Çankırı", "ic-anadolu"),
    19: ("Çorum", "karadeniz"),
    20: ("Denizli", "ege"),
    21: ("Diyarbakır", "guneydogu-anadolu"),
    22: ("Edirne", "marmara"),
    23: ("Elazığ", "dogu-anadolu"),
    24: ("Erzincan", "dogu-anadolu"),
    25: ("Erzurum", "dogu-anadolu"),
    26: ("Eskişehir", "ic-anadolu"),
    27: ("Gaziantep", "guneydogu-anadolu"),
    28: ("Giresun", "karadeniz"),
    29: ("Gümüşhane", "karadeniz"),
    30: ("Hakkari", "dogu-anadolu"),
    31: ("Hatay", "akdeniz"),
    32: ("Isparta", "akdeniz"),
    33: ("Mersin", "akdeniz"),
    34: ("İstanbul", "marmara"),
    35: ("İzmir", "ege"),
    36: ("Kars", "dogu-anadolu"),
    37: ("Kastamonu", "karadeniz"),
    38: ("Kayseri", "ic-anadolu"),
    39: ("Kırklareli", "marmara"),
    40: ("Kırşehir", "ic-anadolu"),
    41: ("Kocaeli", "marmara"),
    42: ("Konya", "ic-anadolu"),
    43: ("Kütahya", "ege"),
    44: ("Malatya", "dogu-anadolu"),
    45: ("Manisa", "ege"),
    46: ("Kahramanmaraş", "akdeniz"),
    47: ("Mardin", "guneydogu-anadolu"),
    48: ("Muğla", "ege"),
    49: ("Muş", "dogu-anadolu"),
    50: ("Nevşehir", "ic-anadolu"),
    51: ("Niğde", "ic-anadolu"),
    52: ("Ordu", "karadeniz"),
    53: ("Rize", "karadeniz"),
    54: ("Sakarya", "marmara"),
    55: ("Samsun", "karadeniz"),
    56: ("Siirt", "guneydogu-anadolu"),
    57: ("Sinop", "karadeniz"),
    58: ("Sivas", "ic-anadolu"),
    59: ("Tekirdağ", "marmara"),
    60: ("Tokat", "karadeniz"),
    61: ("Trabzon", "karadeniz"),
    62: ("Tunceli", "dogu-anadolu"),
    63: ("Şanlıurfa", "guneydogu-anadolu"),
    64: ("Uşak", "ege"),
    65: ("Van", "dogu-anadolu"),
    66: ("Yozgat", "ic-anadolu"),
    67: ("Zonguldak", "karadeniz"),
    68: ("Aksaray", "ic-anadolu"),
    69: ("Bayburt", "karadeniz"),
    70: ("Karaman", "ic-anadolu"),
    71: ("Kırıkkale", "ic-anadolu"),
    72: ("Batman", "guneydogu-anadolu"),
    73: ("Şırnak", "guneydogu-anadolu"),
    74: ("Bartın", "karadeniz"),
    75: ("Ardahan", "dogu-anadolu"),
    76: ("Iğdır", "dogu-anadolu"),
    77: ("Yalova", "marmara"),
    78: ("Karabük", "karadeniz"),
    79: ("Kilis", "guneydogu-anadolu"),
    80: ("Osmaniye", "akdeniz"),
    81: ("Düzce", "karadeniz"),
}

PROVINCE_ALIASES: Dict[str, List[str]] = {
    "Afyonkarahisar": ["afyon"],
    "Gaziantep": ["antep"],
    "Kahramanmaraş": ["maraş"],
    "Şanlıurfa": ["urfa"],
    "Mersin": ["içel"],
}

BANNED_WORDS: Set[str] = {
    "kanlı",
    "katliam",
    "terör",
    "cinayet",
    "ölüm",
    "öldür",
    "bomba",
    "silah",
    "şiddet",
    "korkunç",
    "işkence",
    "vahşi",
    "darbe",
    "infaz",
    "savaş",
    "ceset",
    "soykırım",
    "intihar",
    "siyasi",
    "parti",
}

TR_LETTERS = "a-zçğıöşü"


def turkish_lower(text: str) -> str:
    """Case-fold Turkish text accurately (İ -> i, I -> ı)."""
    return text.replace("İ", "i").replace("I", "ı").lower()


def count_words(text: str) -> int:
    return len(re.findall(r"[^\s]+", text.strip()))


def contains_province_leak(text: str, province_name: str) -> List[str]:
    """Check if text leaks the province's own name or short alias (Turkish case-insensitive)."""
    lowered_text = turkish_lower(text)
    candidates = [turkish_lower(province_name)] + PROVINCE_ALIASES.get(province_name, [])
    leaks: List[str] = []

    for term in candidates:
        # Match whole word or word with Turkish suffix (e.g. adana'nın, adanalı, van'da)
        pattern = rf"(?<![{TR_LETTERS}]){re.escape(term)}(?=$|[^a-zçğıöşü]|['’]|[lndtysc])"
        if re.search(pattern, lowered_text):
            leaks.append(term)
        elif len(term) >= 5 and term in lowered_text:
            leaks.append(term)
    return leaks


def find_banned_words(text: str) -> List[str]:
    lowered = turkish_lower(text)
    found: List[str] = []
    for bad in BANNED_WORDS:
        pattern = rf"(?<![{TR_LETTERS}]){re.escape(bad)}"
        if re.search(pattern, lowered):
            found.append(bad)
    return found


def find_tts_awkward_tokens(text: str) -> List[str]:
    """Detect dotted Roman numerals, mid-sentence dotted ordinals, dotted thousands, or dotted abbrs."""
    issues: List[str] = []
    for match in re.finditer(r"\b[IVX]+\.", text):
        issues.append(f"roman_numeral:{match.group(0)}")
    for match in re.finditer(r"\b\d+\.(?!\s*$)", text):
        issues.append(f"mid_sentence_ordinal:{match.group(0)}")
    for match in re.finditer(r"\d\.\d+", text):
        issues.append(f"dotted_number:{match.group(0)}")
    for match in re.finditer(r"\b(?:St|vb|vs|Prof|Dr)\.", text):
        issues.append(f"dotted_abbr:{match.group(0)}")
    return issues


def validate_dataset(path: Path = DATASET_PATH) -> int:
    errors: List[str] = []
    warnings: List[str] = []

    if not path.exists():
        print(f"[FAIL] Dataset file not found: {path}")
        return 1

    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        print(f"[FAIL] Invalid JSON syntax: {exc}")
        return 1

    # 1. Top-level keys
    required_top = {"schema_version", "curriculum_alignment", "regions", "provinces"}
    missing_top = required_top - set(data.keys())
    if missing_top:
        errors.append(f"Missing top-level keys: {sorted(missing_top)}")

    curriculum: Set[str] = set(data.get("curriculum_alignment", []))
    if not curriculum:
        errors.append("curriculum_alignment must be a non-empty list.")

    regions = data.get("regions", [])
    region_map: Dict[str, str] = {}
    if len(regions) != 7:
        errors.append(f"Expected 7 regions, found {len(regions)}.")
    for reg in regions:
        for req_key in ("id", "name", "color", "badge_name"):
            if req_key not in reg or not str(reg[req_key]).strip():
                errors.append(f"Region missing field '{req_key}': {reg}")
        if "id" in reg and "name" in reg:
            region_map[reg["id"]] = reg["name"]

    provinces = data.get("provinces", [])
    if len(provinces) != 81:
        errors.append(f"Expected exactly 81 provinces, found {len(provinces)}.")

    seen_plates: Set[int] = set()
    seen_regions: Counter = Counter()
    tier_counts: Counter = Counter()
    seen_features: Dict[str, Tuple[int, str]] = {}
    seen_hints: Dict[str, Tuple[int, str]] = {}
    max_words_observed = 0
    total_sentences = 0

    for idx, prov in enumerate(provinces):
        plate = prov.get("plate")
        plate_code = prov.get("plate_code")
        name = prov.get("name", f"<unknown@{idx}>")
        label = f"[{plate_code or plate} {name}]"

        # Plate continuity & uniqueness
        if not isinstance(plate, int) or not (1 <= plate <= 81):
            errors.append(f"{label} Invalid plate integer: {plate}")
            continue
        if plate in seen_plates:
            errors.append(f"{label} Duplicate plate number: {plate}")
        seen_plates.add(plate)

        expected_plate = idx + 1
        if plate != expected_plate:
            errors.append(f"{label} Expected plate {expected_plate} at index {idx}, got {plate}.")

        expected_code = f"{plate:02d}"
        if plate_code != expected_code:
            errors.append(f"{label} plate_code '{plate_code}' != expected '{expected_code}'.")

        # Official name & region verification
        official_name, official_region = OFFICIAL_PROVINCES[plate]
        if name != official_name:
            errors.append(f"{label} Province name '{name}' != official '{official_name}'.")

        reg_id = prov.get("region_id")
        reg_name = prov.get("region_name")
        if reg_id not in region_map:
            errors.append(f"{label} Invalid region_id: '{reg_id}'.")
        else:
            seen_regions[reg_id] += 1
            if reg_name != region_map[reg_id]:
                errors.append(f"{label} region_name '{reg_name}' != '{region_map[reg_id]}'.")
        if reg_id != official_region:
            errors.append(f"{label} region_id '{reg_id}' != official region '{official_region}'.")

        # Difficulty tier
        tier = prov.get("difficulty_tier")
        if tier not in (1, 2, 3):
            errors.append(f"{label} Invalid difficulty_tier: {tier}")
        else:
            tier_counts[tier] += 1

        # MEB outcomes
        outcomes = prov.get("meb_outcomes")
        if not isinstance(outcomes, list) or not (2 <= len(outcomes) <= 3):
            errors.append(f"{label} meb_outcomes must contain 2-3 codes, got {outcomes}.")
        else:
            for code in outcomes:
                if code not in curriculum:
                    errors.append(f"{label} Unknown MEB outcome code '{code}'.")

        # Required string fields
        short_intro = prov.get("short_intro", "")
        if not isinstance(short_intro, str) or not short_intro.strip():
            errors.append(f"{label} Missing or empty short_intro.")
        else:
            w = count_words(short_intro)
            total_sentences += 1
            max_words_observed = max(max_words_observed, w)
            if not (8 <= w <= 22):
                warnings.append(f"{label} short_intro word count {w} outside 8-22: {short_intro}")
            if w > 26:
                errors.append(f"{label} short_intro exceeds 26 words ({w}).")
            bad = find_banned_words(short_intro)
            if bad:
                errors.append(f"{label} short_intro contains banned word(s) {bad}: {short_intro}")
            tts_bad = find_tts_awkward_tokens(short_intro)
            if tts_bad:
                errors.append(f"{label} short_intro contains TTS-awkward token(s) {tts_bad}: {short_intro}")

        fun_fact = prov.get("fun_fact", "")
        if not isinstance(fun_fact, str) or not fun_fact.strip():
            errors.append(f"{label} Missing or empty fun_fact.")
        else:
            w = count_words(fun_fact)
            total_sentences += 1
            max_words_observed = max(max_words_observed, w)
            if w > 26:
                errors.append(f"{label} fun_fact exceeds 26 words ({w}): {fun_fact}")
            elif w > 22:
                warnings.append(f"{label} fun_fact is slightly long ({w} words): {fun_fact}")
            bad = find_banned_words(fun_fact)
            if bad:
                errors.append(f"{label} fun_fact contains banned word(s) {bad}: {fun_fact}")
            tts_bad = find_tts_awkward_tokens(fun_fact)
            if tts_bad:
                errors.append(f"{label} fun_fact contains TTS-awkward token(s) {tts_bad}: {fun_fact}")
            if plate == 17:
                low_ff = turkish_lower(fun_fact)
                if "1915 yılında yapılan" in low_ff or "1915 çanakkale köprüsü" not in low_ff:
                    errors.append(f"{label} fun_fact fails Çanakkale bridge factual guardrail: {fun_fact}")

        # Feature arrays (2 each, unique globally, leak-free, readable, child-safe)
        for field in ("geographical", "historical", "regional"):
            items = prov.get(field)
            if not isinstance(items, list) or len(items) != 2:
                errors.append(f"{label} '{field}' must have exactly 2 statements.")
                continue
            for i, stmt in enumerate(items):
                if not isinstance(stmt, str) or not stmt.strip():
                    errors.append(f"{label} {field}[{i}] is empty.")
                    continue
                total_sentences += 1
                w = count_words(stmt)
                max_words_observed = max(max_words_observed, w)
                if w > 26:
                    errors.append(f"{label} {field}[{i}] exceeds 26 words ({w}): {stmt}")
                elif w > 22:
                    warnings.append(f"{label} {field}[{i}] is slightly long ({w} words): {stmt}")

                norm = turkish_lower(stmt.strip())
                if norm in seen_features:
                    prev_plate, prev_field = seen_features[norm]
                    errors.append(
                        f"{label} Duplicate statement in {field}[{i}] (also in plate {prev_plate} {prev_field}): {stmt}"
                    )
                else:
                    seen_features[norm] = (plate, f"{field}[{i}]")

                leaks = contains_province_leak(stmt, name)
                if leaks:
                    errors.append(f"{label} {field}[{i}] leaks province name {leaks}: {stmt}")

                bad = find_banned_words(stmt)
                if bad:
                    errors.append(f"{label} {field}[{i}] contains banned word(s) {bad}: {stmt}")
                tts_bad = find_tts_awkward_tokens(stmt)
                if tts_bad:
                    errors.append(f"{label} {field}[{i}] contains TTS-awkward token(s) {tts_bad}: {stmt}")
                if plate == 64 and "dünyanın en uzun ikinci kanyonu" in turkish_lower(stmt):
                    errors.append(f"{label} {field}[{i}] contains disputed Ulubey Canyon claim: {stmt}")

        # Progressive hints (3 items, NEVER leak province name, unique, hint[2] has plate_code)
        hints = prov.get("hints")
        if not isinstance(hints, list) or len(hints) != 3:
            errors.append(f"{label} 'hints' must have exactly 3 items.")
        else:
            for i, hint in enumerate(hints):
                if not isinstance(hint, str) or not hint.strip():
                    errors.append(f"{label} hints[{i}] is empty.")
                    continue
                total_sentences += 1
                w = count_words(hint)
                max_words_observed = max(max_words_observed, w)
                if w > 26:
                    errors.append(f"{label} hints[{i}] exceeds 26 words ({w}): {hint}")
                elif w > 22:
                    warnings.append(f"{label} hints[{i}] is slightly long ({w} words): {hint}")

                leaks = contains_province_leak(hint, name)
                if leaks:
                    errors.append(f"{label} hints[{i}] LEAKS province name {leaks}: {hint}")

                norm = turkish_lower(hint.strip())
                if norm in seen_hints:
                    prev_plate, prev_h = seen_hints[norm]
                    errors.append(f"{label} Duplicate hint in hints[{i}] (also plate {prev_plate} {prev_h}).")
                else:
                    seen_hints[norm] = (plate, f"hints[{i}]")
                if norm in seen_features:
                    warnings.append(f"{label} hints[{i}] duplicates a feature statement.")

                bad = find_banned_words(hint)
                if bad:
                    errors.append(f"{label} hints[{i}] contains banned word(s) {bad}: {hint}")
                tts_bad = find_tts_awkward_tokens(hint)
                if tts_bad:
                    errors.append(f"{label} hints[{i}] contains TTS-awkward token(s) {tts_bad}: {hint}")
                if plate == 64 and "dünyanın en uzun ikinci kanyonu" in turkish_lower(hint):
                    errors.append(f"{label} hints[{i}] contains disputed Ulubey Canyon claim: {hint}")

            if isinstance(hints[2], str) and expected_code not in hints[2]:
                warnings.append(f"{label} hints[2] does not include plate_code '{expected_code}'.")

    # Verify all 81 plates present
    missing_plates = set(range(1, 82)) - seen_plates
    if missing_plates:
        errors.append(f"Missing plate numbers: {sorted(missing_plates)}")

    # Verify all 7 regions represented
    missing_regions = set(region_map.keys()) - set(seen_regions.keys())
    if missing_regions:
        errors.append(f"Regions with 0 provinces: {sorted(missing_regions)}")

    # Validate turkey_physical_layers.json for TTS-awkward tokens & child-safety if present alongside dataset
    physical_path = path.parent / "turkey_physical_layers.json"
    if physical_path.exists():
        try:
            phys_data = json.loads(physical_path.read_text(encoding="utf-8"))
            for section in ("mountains", "lakes", "rivers", "climate_zones"):
                for item in phys_data.get(section, []):
                    ident = item.get("id") or item.get("region_id") or "<unknown>"
                    fact = item.get("fact", "")
                    if not isinstance(fact, str) or not fact.strip():
                        errors.append(f"[physical:{section}/{ident}] Missing or empty fact.")
                        continue
                    w = count_words(fact)
                    if w > 26:
                        errors.append(f"[physical:{section}/{ident}] fact exceeds 26 words ({w}): {fact}")
                    bad = find_banned_words(fact)
                    if bad:
                        errors.append(f"[physical:{section}/{ident}] fact contains banned word(s) {bad}: {fact}")
                    tts_bad = find_tts_awkward_tokens(fact)
                    if tts_bad:
                        errors.append(
                            f"[physical:{section}/{ident}] fact contains TTS-awkward token(s) {tts_bad}: {fact}"
                        )
        except json.JSONDecodeError as exc:
            errors.append(f"Invalid JSON syntax in {physical_path}: {exc}")

    # Print summary report
    print("=" * 68)
    print("KaşifHarita AI — 81 İl Eğitim Veri Seti Doğrulama Raporu")
    print("=" * 68)
    print(f"Dosya               : {path}")
    print(f"Şema Sürümü         : {data.get('schema_version')}")
    print(f"Toplam İl Sayısı    : {len(provinces)} / 81")
    print(f"Toplam Cümle Sayısı : {total_sentences}")
    print(f"Benzersiz Özellik   : {len(seen_features)} / {81 * 6}")
    print(f"En Uzun Cümle       : {max_words_observed} kelime (limit: 26)")
    print("\nBölge Dağılımı:")
    for reg in regions:
        rid = reg["id"]
        print(f"  - {reg['name']:<28}: {seen_regions.get(rid, 0):>2} il")
    print("\nZorluk Seviyesi Dağılımı:")
    for t in (1, 2, 3):
        print(f"  - Seviye {t}: {tier_counts.get(t, 0):>2} il")

    print(f"\nUyarı Sayısı        : {len(warnings)}")
    for w_msg in warnings:
        print(f"  [WARN] {w_msg}")

    print(f"Hata Sayısı         : {len(errors)}")
    for e_msg in errors:
        print(f"  [ERROR] {e_msg}")

    print("=" * 68)
    if errors:
        print("SONUÇ: BAŞARISIZ (FAIL)")
        return 1

    print("SONUÇ: TÜM KONTROLLERDEN BAŞARIYLA GEÇTİ (PASS)")
    return 0


if __name__ == "__main__":
    sys.exit(validate_dataset())
