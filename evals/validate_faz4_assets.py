#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Faz 4 (v0.4.0) Asset, Physical Geography Dataset & PWA Verification Script.

Validates:
  1. `data/turkey_physical_layers.json`:
     - Pydantic schema (`PhysicalLayersResponse`) compliance
     - SVG viewBox bounds (`0..1050` x `80..665`) for all mountains, lakes, rivers, and climate zones
     - Presence of all 7 official geographical climate regions & elevation palette entries
     - Valid MEB outcomes (`SB.4.3.3` / `SB.4.3.5`) and valid plate numbers (`1..81`)
     - Zero banned words (child-safety guardrails) & sentence length <= 25 words
  2. PWA assets (if present):
     - `frontend/public/manifest.webmanifest` (valid JSON & required keys)
     - `frontend/public/sw.js` (non-empty service worker script)
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import List, Set, Tuple

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

REPO_ROOT = Path(__file__).resolve().parent.parent
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.ai.guardrails import check_child_safety, check_readability, turkish_lower  # noqa: E402
from app.models.schemas import PhysicalLayersResponse  # noqa: E402

PHYSICAL_LAYERS_PATH = REPO_ROOT / "data" / "turkey_physical_layers.json"
MANIFEST_PATH = REPO_ROOT / "frontend" / "public" / "manifest.webmanifest"
SW_PATH = REPO_ROOT / "frontend" / "public" / "sw.js"

EXPECTED_REGIONS: Set[str] = {
    "marmara",
    "ege",
    "akdeniz",
    "karadeniz",
    "ic-anadolu",
    "dogu-anadolu",
    "guneydogu-anadolu",
}

VALID_MEB_OUTCOMES: Set[str] = {"SB.4.3.3", "SB.4.3.5"}
MAX_WORDS_PER_SENTENCE = 25

EXTRA_BANNED_WORDS: Set[str] = {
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
SENTENCE_SPLIT_RE = re.compile(r"[.!?\n]+")
WORD_RE = re.compile(r"[0-9A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]+")


def parse_viewbox(viewbox_str: str) -> Tuple[float, float, float, float]:
    """Parse SVG viewBox 'min_x min_y width height' into (min_x, min_y, max_x, max_y)."""
    parts = viewbox_str.strip().split()
    if len(parts) != 4:
        raise ValueError(f"Invalid svg_viewbox format: '{viewbox_str}'")
    min_x, min_y, width, height = (float(p) for p in parts)
    return min_x, min_y, min_x + width, min_y + height


def find_extra_banned_words(text: str) -> List[str]:
    lowered = turkish_lower(text)
    found: List[str] = []
    for bad in EXTRA_BANNED_WORDS:
        pattern = rf"(?<![{TR_LETTERS}]){re.escape(bad)}"
        if re.search(pattern, lowered):
            found.append(bad)
    return found


def max_sentence_word_count(text: str) -> int:
    sentences = [s.strip() for s in SENTENCE_SPLIT_RE.split(text.strip()) if s.strip()]
    if not sentences:
        return 0
    return max(len(WORD_RE.findall(s)) for s in sentences)


def validate_physical_layers(path: Path = PHYSICAL_LAYERS_PATH) -> Tuple[List[str], List[str], dict]:
    errors: List[str] = []
    warnings: List[str] = []
    stats = {
        "mountains": 0,
        "lakes": 0,
        "rivers": 0,
        "climate_zones": 0,
        "elevation_regions": 0,
        "texts_checked": 0,
        "max_words_observed": 0,
        "svg_viewbox": "",
    }

    if not path.exists():
        errors.append(f"Physical layers file not found: {path}")
        return errors, warnings, stats

    try:
        raw_data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        errors.append(f"Invalid JSON in {path}: {exc}")
        return errors, warnings, stats

    try:
        model = PhysicalLayersResponse.model_validate(raw_data)
    except Exception as exc:  # noqa: BLE001
        errors.append(f"Pydantic schema validation failed: {exc}")
        return errors, warnings, stats

    stats["mountains"] = len(model.mountains)
    stats["lakes"] = len(model.lakes)
    stats["rivers"] = len(model.rivers)
    stats["climate_zones"] = len(model.climate_zones)
    stats["elevation_regions"] = len(model.elevation_palette)
    stats["svg_viewbox"] = model.svg_viewbox

    # Parse viewBox bounds
    try:
        min_x, min_y, max_x, max_y = parse_viewbox(model.svg_viewbox)
    except ValueError as exc:
        errors.append(str(exc))
        min_x, min_y, max_x, max_y = 0.0, 80.0, 1050.0, 665.0

    def _check_point(label: str, x: float, y: float) -> None:
        if not (min_x <= x <= max_x and min_y <= y <= max_y):
            errors.append(
                f"{label} coordinates ({x}, {y}) outside SVG viewBox "
                f"[{min_x}..{max_x}] x [{min_y}..{max_y}]."
            )

    def _check_text(label: str, text: str) -> None:
        stats["texts_checked"] += 1
        words = max_sentence_word_count(text)
        stats["max_words_observed"] = max(stats["max_words_observed"], words)

        safety_violations = check_child_safety(text)
        for v in safety_violations:
            errors.append(f"{label} guardrail violation: {v}")

        extra_bad = find_extra_banned_words(text)
        if extra_bad:
            errors.append(f"{label} contains banned word(s) {extra_bad}: {text}")

        readability_violations = check_readability(
            text, max_words_per_sentence=MAX_WORDS_PER_SENTENCE
        )
        for v in readability_violations:
            errors.append(f"{label} readability violation: {v}")

    # Verify all 7 climate regions present
    palette_regions = set(model.elevation_palette.keys())
    if palette_regions != EXPECTED_REGIONS:
        missing = sorted(EXPECTED_REGIONS - palette_regions)
        extra = sorted(palette_regions - EXPECTED_REGIONS)
        errors.append(f"elevation_palette region mismatch (missing={missing}, extra={extra}).")

    climate_regions = [cz.region_id for cz in model.climate_zones]
    if len(climate_regions) != len(set(climate_regions)):
        errors.append("Duplicate region_id found in climate_zones.")
    climate_region_set = set(climate_regions)
    if climate_region_set != EXPECTED_REGIONS:
        missing = sorted(EXPECTED_REGIONS - climate_region_set)
        extra = sorted(climate_region_set - EXPECTED_REGIONS)
        errors.append(f"climate_zones region mismatch (missing={missing}, extra={extra}).")

    # Elevation palette labels
    for region_id, item in model.elevation_palette.items():
        if not re.match(r"^#[0-9A-Fa-f]{6}$", item.fill):
            errors.append(f"elevation_palette[{region_id}].fill is not a 6-digit hex color: {item.fill}")
        _check_text(f"elevation_palette[{region_id}].label", item.label)

    # Mountains
    seen_mountain_ids: Set[str] = set()
    for m in model.mountains:
        if m.id in seen_mountain_ids:
            errors.append(f"Duplicate mountain id: {m.id}")
        seen_mountain_ids.add(m.id)
        _check_point(f"mountain[{m.id}]", m.x, m.y)
        if m.region_id not in EXPECTED_REGIONS:
            errors.append(f"mountain[{m.id}] invalid region_id: {m.region_id}")
        if m.meb_outcome not in VALID_MEB_OUTCOMES:
            errors.append(f"mountain[{m.id}] invalid meb_outcome: {m.meb_outcome}")
        for plate in m.province_plates:
            if not (1 <= plate <= 81):
                errors.append(f"mountain[{m.id}] invalid plate number: {plate}")
        _check_text(f"mountain[{m.id}].fact", m.fact)

    # Lakes
    seen_lake_ids: Set[str] = set()
    for lake in model.lakes:
        if lake.id in seen_lake_ids:
            errors.append(f"Duplicate lake id: {lake.id}")
        seen_lake_ids.add(lake.id)
        _check_point(f"lake[{lake.id}]", lake.x, lake.y)
        if lake.region_id not in EXPECTED_REGIONS:
            errors.append(f"lake[{lake.id}] invalid region_id: {lake.region_id}")
        if lake.meb_outcome not in VALID_MEB_OUTCOMES:
            errors.append(f"lake[{lake.id}] invalid meb_outcome: {lake.meb_outcome}")
        for plate in lake.province_plates:
            if not (1 <= plate <= 81):
                errors.append(f"lake[{lake.id}] invalid plate number: {plate}")
        _check_text(f"lake[{lake.id}].fact", lake.fact)

    # Rivers
    seen_river_ids: Set[str] = set()
    for river in model.rivers:
        if river.id in seen_river_ids:
            errors.append(f"Duplicate river id: {river.id}")
        seen_river_ids.add(river.id)
        if len(river.points) < 2:
            errors.append(f"river[{river.id}] must have at least 2 polyline points.")
        for idx, (px, py) in enumerate(river.points):
            _check_point(f"river[{river.id}].points[{idx}]", px, py)
        _check_point(f"river[{river.id}].label", river.label_x, river.label_y)
        if river.region_id not in EXPECTED_REGIONS:
            errors.append(f"river[{river.id}] invalid region_id: {river.region_id}")
        if river.meb_outcome not in VALID_MEB_OUTCOMES:
            errors.append(f"river[{river.id}] invalid meb_outcome: {river.meb_outcome}")
        _check_text(f"river[{river.id}].fact", river.fact)

    # Climate zones
    for cz in model.climate_zones:
        _check_point(f"climate_zone[{cz.region_id}]", cz.x, cz.y)
        if not cz.crops:
            errors.append(f"climate_zone[{cz.region_id}] must list at least 1 crop.")
        _check_text(f"climate_zone[{cz.region_id}].summary", cz.climate_summary)
        _check_text(f"climate_zone[{cz.region_id}].fact", cz.fact)

    return errors, warnings, stats


def validate_pwa_assets(
    manifest_path: Path = MANIFEST_PATH,
    sw_path: Path = SW_PATH,
) -> Tuple[List[str], List[str], List[str]]:
    """Validate optional/pending PWA assets (manifest.webmanifest & sw.js)."""
    errors: List[str] = []
    warnings: List[str] = []
    passes: List[str] = []

    # 1. manifest.webmanifest
    if not manifest_path.exists():
        warnings.append(
            f"PWA manifest not yet present (frontend may still be writing it): {manifest_path}"
        )
    else:
        raw = manifest_path.read_text(encoding="utf-8").strip()
        if not raw:
            errors.append(f"PWA manifest is empty: {manifest_path}")
        else:
            try:
                manifest = json.loads(raw)
                if not isinstance(manifest, dict):
                    errors.append("PWA manifest root must be a JSON object.")
                else:
                    name = manifest.get("name") or manifest.get("short_name")
                    if not name:
                        errors.append("PWA manifest missing 'name'/'short_name'.")
                    else:
                        passes.append(
                            f"manifest.webmanifest valid JSON (name='{name}', display='{manifest.get('display', 'n/a')}')"
                        )
            except json.JSONDecodeError as exc:
                errors.append(f"Invalid JSON in {manifest_path}: {exc}")

    # 2. sw.js
    if not sw_path.exists():
        warnings.append(
            f"Service worker not yet present (frontend may still be writing it): {sw_path}"
        )
    else:
        content = sw_path.read_text(encoding="utf-8").strip()
        if not content:
            errors.append(f"Service worker file is empty: {sw_path}")
        else:
            passes.append(f"sw.js present & non-empty ({len(content)} chars)")

    return errors, warnings, passes


def main() -> int:
    phys_errors, phys_warnings, stats = validate_physical_layers()
    pwa_errors, pwa_warnings, pwa_passes = validate_pwa_assets()

    all_errors = phys_errors + pwa_errors
    all_warnings = phys_warnings + pwa_warnings

    print("=" * 68)
    print("KaşifHarita AI — Faz 4 (v0.4.0) Fiziki Katman & PWA Doğrulama Raporu")
    print("=" * 68)
    print(f"Veri Dosyası        : {PHYSICAL_LAYERS_PATH}")
    print(f"SVG ViewBox         : {stats['svg_viewbox']}")
    print(f"Dağ Sayısı          : {stats['mountains']}")
    print(f"Göl Sayısı          : {stats['lakes']}")
    print(f"Akarsu Sayısı       : {stats['rivers']}")
    print(f"İklim Bölgesi       : {stats['climate_zones']} / 7")
    print(f"Yükselti Paleti     : {stats['elevation_regions']} / 7")
    print(f"Denetlenen Metin    : {stats['texts_checked']}")
    print(f"En Uzun Cümle       : {stats['max_words_observed']} kelime (limit: {MAX_WORDS_PER_SENTENCE})")

    print("\nPWA Varlık Kontrolleri:")
    if pwa_passes:
        for msg in pwa_passes:
            print(f"  [PASS] {msg}")
    if not pwa_passes and not pwa_errors:
        print("  [INFO] PWA dosyaları henüz oluşturulmadı (uyarı olarak raporlandı).")

    print(f"\nUyarı Sayısı        : {len(all_warnings)}")
    for w_msg in all_warnings:
        print(f"  [WARN] {w_msg}")

    print(f"Hata Sayısı         : {len(all_errors)}")
    for e_msg in all_errors:
        print(f"  [ERROR] {e_msg}")

    print("=" * 68)
    if all_errors:
        print("SONUÇ: BAŞARISIZ (FAIL)")
        return 1

    print("SONUÇ: TÜM KONTROLLERDEN BAŞARIYLA GEÇTİ (PASS)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
