"""Cached loader & indexed repository for Turkey's 81 provinces dataset."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Optional

from app.config import get_settings
from app.models.schemas import (
    PhysicalLayersResponse,
    ProvinceFeatures,
    ProvinceInfo,
    RegionInfo,
)


def _normalize_str_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        cleaned = value.strip()
        return [cleaned] if cleaned else []
    if isinstance(value, list):
        result: list[str] = []
        for item in value:
            if isinstance(item, str):
                cleaned = item.strip()
                if cleaned:
                    result.append(cleaned)
            elif isinstance(item, dict):
                text = str(item.get("text") or item.get("fact") or item.get("description") or "").strip()
                if text:
                    result.append(text)
        return result
    return []


def _extract_features(raw: dict[str, Any]) -> ProvinceFeatures:
    """Normalize multiple possible feature layouts into ProvinceFeatures."""
    features_raw = raw.get("features")
    geographical: list[str] = []
    historical: list[str] = []
    regional: list[str] = []

    if isinstance(features_raw, dict):
        geographical.extend(_normalize_str_list(features_raw.get("geographical") or features_raw.get("geographic")))
        historical.extend(_normalize_str_list(features_raw.get("historical") or features_raw.get("history")))
        regional.extend(
            _normalize_str_list(
                features_raw.get("regional")
                or features_raw.get("cultural")
                or features_raw.get("local")
            )
        )
    elif isinstance(features_raw, list):
        for item in features_raw:
            if isinstance(item, dict):
                cat = str(item.get("category") or item.get("type") or "regional").lower()
                text = str(item.get("text") or item.get("fact") or item.get("description") or "").strip()
                if not text:
                    continue
                if "geo" in cat or "cograf" in cat or "natural" in cat:
                    geographical.append(text)
                elif "hist" in cat or "tarih" in cat:
                    historical.append(text)
                else:
                    regional.append(text)
            elif isinstance(item, str) and item.strip():
                regional.append(item.strip())

    # Also inspect top-level category keys if present
    geographical.extend(_normalize_str_list(raw.get("geographical") or raw.get("geographical_features")))
    historical.extend(_normalize_str_list(raw.get("historical") or raw.get("historical_features")))
    regional.extend(
        _normalize_str_list(
            raw.get("regional")
            or raw.get("regional_features")
            or raw.get("cultural_features")
        )
    )

    # Deduplicate preserving order
    def _dedupe(items: list[str]) -> list[str]:
        seen: set[str] = set()
        out: list[str] = []
        for s in items:
            key = s.casefold()
            if key not in seen:
                seen.add(key)
                out.append(s)
        return out

    return ProvinceFeatures(
        geographical=_dedupe(geographical),
        historical=_dedupe(historical),
        regional=_dedupe(regional),
    )


def _extract_hints(raw: dict[str, Any]) -> list[str]:
    hints_raw = raw.get("hints")
    if isinstance(hints_raw, dict):
        ordered: list[str] = []
        for key in ("tier1", "tier_1", "1", "tier2", "tier_2", "2", "tier3", "tier_3", "3"):
            val = hints_raw.get(key)
            if isinstance(val, str) and val.strip():
                ordered.append(val.strip())
        return ordered
    return _normalize_str_list(hints_raw)


class ProvinceRepository:
    """In-memory indexed repository over `data/provinces_tr.json`."""

    def __init__(self, data_path: Optional[Path | str] = None) -> None:
        resolved = Path(data_path) if data_path else get_settings().resolved_data_path
        self._data_path = resolved
        self._regions: list[RegionInfo] = []
        self._regions_by_id: dict[str, RegionInfo] = {}
        self._provinces: list[ProvinceInfo] = []
        self._provinces_by_plate: dict[int, ProvinceInfo] = {}
        self._provinces_by_region: dict[str, list[ProvinceInfo]] = {}
        self._loaded: bool = False

    def load(self, force: bool = False) -> None:
        """Load and index regions and provinces from JSON."""
        if self._loaded and not force:
            return
        if not self._data_path.exists():
            raise FileNotFoundError(f"Provinces dataset not found at: {self._data_path}")

        with self._data_path.open("r", encoding="utf-8") as fp:
            payload = json.load(fp)

        regions_raw = payload.get("regions", [])
        provinces_raw = payload.get("provinces", [])

        regions: list[RegionInfo] = []
        regions_by_id: dict[str, RegionInfo] = {}
        for r in regions_raw:
            r_dict = dict(r)
            if "id" not in r_dict and "region_id" in r_dict:
                r_dict["id"] = r_dict["region_id"]
            region = RegionInfo(**r_dict)
            regions.append(region)
            regions_by_id[region.id] = region

        provinces: list[ProvinceInfo] = []
        provinces_by_plate: dict[int, ProvinceInfo] = {}
        provinces_by_region: dict[str, list[ProvinceInfo]] = {r.id: [] for r in regions}

        # First pass: collect plate -> name lookup for resolving neighbor plates
        plate_to_name: dict[int, str] = {}
        name_to_plate: dict[str, int] = {}
        for p in provinces_raw:
            pl = int(p.get("plate") or p.get("plate_code") or p.get("id"))
            nm = str(p.get("name"))
            plate_to_name[pl] = nm
            name_to_plate[nm.casefold()] = pl

        for p in provinces_raw:
            p_dict = dict(p)
            plate = int(p_dict.get("plate") or p_dict.get("plate_code") or p_dict.get("id"))
            region_id = str(p_dict.get("region_id") or p_dict.get("region"))
            region_obj = regions_by_id.get(region_id)
            region_name = str(
                p_dict.get("region_name") or (region_obj.name if region_obj else region_id)
            )
            features = _extract_features(p_dict)
            hints = _extract_hints(p_dict)

            # Resolve neighbors & neighbor_plates cleanly
            raw_neighbors = p_dict.get("neighbors", [])
            raw_neighbor_plates = p_dict.get("neighbor_plates", [])
            neighbor_names: list[str] = []
            neighbor_plates: list[int] = []

            if isinstance(raw_neighbor_plates, list):
                for item in raw_neighbor_plates:
                    try:
                        np_int = int(item)
                        neighbor_plates.append(np_int)
                        if np_int in plate_to_name:
                            neighbor_names.append(plate_to_name[np_int])
                    except (TypeError, ValueError):
                        continue

            if isinstance(raw_neighbors, list):
                for item in raw_neighbors:
                    if isinstance(item, int):
                        if item not in neighbor_plates:
                            neighbor_plates.append(item)
                        if item in plate_to_name and plate_to_name[item] not in neighbor_names:
                            neighbor_names.append(plate_to_name[item])
                    elif isinstance(item, str) and item.strip():
                        cleaned = item.strip()
                        if cleaned not in neighbor_names:
                            neighbor_names.append(cleaned)
                        mapped_plate = name_to_plate.get(cleaned.casefold())
                        if mapped_plate and mapped_plate not in neighbor_plates:
                            neighbor_plates.append(mapped_plate)

            difficulty = int(p_dict.get("difficulty_tier") or p_dict.get("difficulty") or 1)
            difficulty = min(max(difficulty, 1), 3)

            meb_outcomes = _normalize_str_list(
                p_dict.get("meb_outcomes") or p_dict.get("meb_tags") or p_dict.get("curriculum_tags")
            )

            normalized = {
                **p_dict,
                "plate": plate,
                "plate_code": str(p_dict.get("plate_code") or f"{plate:02d}"),
                "name": str(p_dict["name"]),
                "region_id": region_id,
                "region_name": region_name,
                "difficulty_tier": difficulty,
                "short_intro": str(p_dict.get("short_intro") or p_dict.get("summary") or ""),
                "geographical": list(features.geographical),
                "historical": list(features.historical),
                "regional": list(features.regional),
                "features": features,
                "neighbors": neighbor_names,
                "neighbor_plates": neighbor_plates,
                "hints": hints,
                "meb_outcomes": meb_outcomes,
            }
            province = ProvinceInfo(**normalized)
            provinces.append(province)
            provinces_by_plate[province.plate] = province
            provinces_by_region.setdefault(province.region_id, []).append(province)

        provinces.sort(key=lambda item: item.plate)

        self._regions = regions
        self._regions_by_id = regions_by_id
        self._provinces = provinces
        self._provinces_by_plate = provinces_by_plate
        self._provinces_by_region = provinces_by_region
        self._loaded = True

    def ensure_loaded(self) -> None:
        if not self._loaded:
            self.load()

    @property
    def regions(self) -> list[RegionInfo]:
        self.ensure_loaded()
        return list(self._regions)

    @property
    def provinces(self) -> list[ProvinceInfo]:
        self.ensure_loaded()
        return list(self._provinces)

    def get_region(self, region_id: str) -> Optional[RegionInfo]:
        self.ensure_loaded()
        return self._regions_by_id.get(region_id)

    def get_province(self, plate: int) -> Optional[ProvinceInfo]:
        self.ensure_loaded()
        return self._provinces_by_plate.get(int(plate))

    def get_provinces_by_region(self, region_id: str) -> list[ProvinceInfo]:
        self.ensure_loaded()
        return list(self._provinces_by_region.get(region_id, []))


_default_repo: Optional[ProvinceRepository] = None


def get_province_repository(data_path: Optional[Path | str] = None) -> ProvinceRepository:
    """Return cached default ProvinceRepository (or fresh one for a custom path)."""
    global _default_repo
    if data_path is not None:
        repo = ProvinceRepository(data_path=data_path)
        repo.load()
        return repo
    if _default_repo is None:
        _default_repo = ProvinceRepository()
        _default_repo.load()
    return _default_repo


@lru_cache(maxsize=8)
def _load_physical_layers_cached(resolved_path: Path) -> PhysicalLayersResponse:
    if not resolved_path.exists():
        raise FileNotFoundError(
            f"Physical layers dataset not found at: {resolved_path}"
        )
    with resolved_path.open("r", encoding="utf-8") as fp:
        payload = json.load(fp)
    return PhysicalLayersResponse.model_validate(payload)


def load_physical_layers(path: Optional[Path | str] = None) -> PhysicalLayersResponse:
    """Load and Pydantic-validate Turkey's physical map layers with LRU caching."""
    resolved = (
        Path(path).resolve()
        if path is not None
        else get_settings().resolved_physical_layers_path.resolve()
    )
    return _load_physical_layers_cached(resolved)
