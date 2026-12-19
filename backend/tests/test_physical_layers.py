"""Tests for Faz 4 (v0.4.0) Physical Layers API, loader caching, and child-safety guardrails."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.ai.guardrails import check_child_safety, check_readability
from app.config import Settings
from app.main import create_app
from app.models.schemas import PhysicalLayersResponse
from app.services.data_loader import load_physical_layers

EXPECTED_REGIONS = {
    "marmara",
    "ege",
    "akdeniz",
    "karadeniz",
    "ic-anadolu",
    "dogu-anadolu",
    "guneydogu-anadolu",
}

VALID_MEB_OUTCOMES = {"SB.4.3.3", "SB.4.3.5"}

VIEWBOX_MIN_X = 0.0
VIEWBOX_MAX_X = 1050.0
VIEWBOX_MIN_Y = 80.0
VIEWBOX_MAX_Y = 665.0


@pytest.fixture()
def client() -> TestClient:
    settings = Settings(AI_PROVIDER="deterministic", PROMPT_VERSION="v1")
    app = create_app(settings=settings)
    return TestClient(app)


def test_health_reports_v040(client: TestClient) -> None:
    resp = client.get("/api/v1/health")
    assert resp.status_code == 200
    payload = resp.json()
    assert payload["status"] == "ok"
    assert payload["version"] == "0.4.0"


def test_physical_layers_endpoint_schema_counts_and_bounds(client: TestClient) -> None:
    resp = client.get("/api/v1/physical-layers")
    assert resp.status_code == 200
    data = resp.json()

    # Validate verbatim against Pydantic v2 schema
    parsed = PhysicalLayersResponse.model_validate(data)
    assert parsed.schema_version == "1.0.0"
    assert parsed.svg_viewbox == "0 80 1050 585"

    # Expected feature counts
    assert len(parsed.mountains) == 8
    assert len(parsed.lakes) == 6
    assert len(parsed.rivers) == 6
    assert len(parsed.climate_zones) == 7

    # All 7 official geographical regions present in elevation_palette and climate_zones
    assert set(parsed.elevation_palette.keys()) == EXPECTED_REGIONS
    assert {cz.region_id for cz in parsed.climate_zones} == EXPECTED_REGIONS

    # Validate mountain coordinates, regions, plates, MEB outcomes
    for m in parsed.mountains:
        assert VIEWBOX_MIN_X <= m.x <= VIEWBOX_MAX_X, f"Mountain {m.id} x={m.x} out of bounds"
        assert VIEWBOX_MIN_Y <= m.y <= VIEWBOX_MAX_Y, f"Mountain {m.id} y={m.y} out of bounds"
        assert m.region_id in EXPECTED_REGIONS
        assert m.meb_outcome in VALID_MEB_OUTCOMES
        assert m.elevation_m > 0
        assert len(m.province_plates) >= 1
        assert all(1 <= p <= 81 for p in m.province_plates)

    # Validate lake coordinates, regions, plates, MEB outcomes
    for lake in parsed.lakes:
        assert VIEWBOX_MIN_X <= lake.x <= VIEWBOX_MAX_X, f"Lake {lake.id} x={lake.x} out of bounds"
        assert VIEWBOX_MIN_Y <= lake.y <= VIEWBOX_MAX_Y, f"Lake {lake.id} y={lake.y} out of bounds"
        assert lake.region_id in EXPECTED_REGIONS
        assert lake.meb_outcome in VALID_MEB_OUTCOMES
        assert lake.area_km2 > 0
        assert len(lake.province_plates) >= 1
        assert all(1 <= p <= 81 for p in lake.province_plates)

    # Validate river polylines, label coordinates, regions, MEB outcomes
    for river in parsed.rivers:
        assert len(river.points) >= 2
        for px, py in river.points:
            assert VIEWBOX_MIN_X <= px <= VIEWBOX_MAX_X, f"River {river.id} point x={px} out of bounds"
            assert VIEWBOX_MIN_Y <= py <= VIEWBOX_MAX_Y, f"River {river.id} point y={py} out of bounds"
        assert VIEWBOX_MIN_X <= river.label_x <= VIEWBOX_MAX_X
        assert VIEWBOX_MIN_Y <= river.label_y <= VIEWBOX_MAX_Y
        assert river.region_id in EXPECTED_REGIONS
        assert river.meb_outcome in VALID_MEB_OUTCOMES
        assert river.length_km > 0

    # Validate climate zone coordinates and crops
    for cz in parsed.climate_zones:
        assert VIEWBOX_MIN_X <= cz.x <= VIEWBOX_MAX_X, f"Climate zone {cz.region_id} x={cz.x} out of bounds"
        assert VIEWBOX_MIN_Y <= cz.y <= VIEWBOX_MAX_Y, f"Climate zone {cz.region_id} y={cz.y} out of bounds"
        assert len(cz.crops) >= 2
        assert cz.emoji.strip() != ""


def test_physical_layers_child_safety_and_readability(client: TestClient) -> None:
    resp = client.get("/api/v1/physical-layers")
    assert resp.status_code == 200
    parsed = PhysicalLayersResponse.model_validate(resp.json())

    text_entries: list[tuple[str, str]] = []
    for region_id, item in parsed.elevation_palette.items():
        text_entries.append((f"elevation_palette[{region_id}].label", item.label))
    for m in parsed.mountains:
        text_entries.append((f"mountain[{m.id}].fact", m.fact))
    for lake in parsed.lakes:
        text_entries.append((f"lake[{lake.id}].fact", lake.fact))
    for river in parsed.rivers:
        text_entries.append((f"river[{river.id}].fact", river.fact))
    for cz in parsed.climate_zones:
        text_entries.append((f"climate[{cz.region_id}].summary", cz.climate_summary))
        text_entries.append((f"climate[{cz.region_id}].fact", cz.fact))

    for label, text in text_entries:
        safety_violations = check_child_safety(text)
        assert safety_violations == [], f"{label} failed child safety: {safety_violations}"
        readability_violations = check_readability(text, max_words_per_sentence=25)
        assert readability_violations == [], f"{label} failed readability: {readability_violations}"


def test_load_physical_layers_caching_and_missing_path(tmp_path: Path) -> None:
    settings = Settings()
    first = load_physical_layers(settings.resolved_physical_layers_path)
    second = load_physical_layers(settings.resolved_physical_layers_path)
    assert first is second  # Cached instance returned on repeated calls

    missing_path = tmp_path / "does_not_exist.json"
    with pytest.raises(FileNotFoundError):
        load_physical_layers(missing_path)
