"""Tests for Komşu İl Rotası (RouteEngine) BFS graph, steps, hints, and API endpoints."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.ai.providers import DeterministicPedagogicalProvider
from app.ai.telemetry import TelemetryManager
from app.config import DEFAULT_NEIGHBORS_PATH, Settings
from app.db.database import DatabaseManager
from app.main import create_app
from app.services.data_loader import ProvinceRepository
from app.services.game_engine import GameEngine
from app.services.route_engine import DIFFICULTY_HOP_RANGES, RouteEngine


@pytest.fixture()
def route_fixture(tmp_path: Path):
    db = DatabaseManager(f"sqlite:///{(tmp_path / 'route.db').as_posix()}")
    db.init_db()
    repo = ProvinceRepository()
    repo.load()
    tel = TelemetryManager(db=db)
    game = GameEngine(
        repository=repo,
        ai_provider=DeterministicPedagogicalProvider(),
        telemetry=tel,
        seed=7,
        db=db,
    )
    router = RouteEngine(
        repository=repo,
        game_engine=game,
        telemetry=tel,
        neighbors_path=DEFAULT_NEIGHBORS_PATH,
        seed=7,
    )
    yield router, game, tel, repo
    db.dispose()


def test_bfs_shortest_path_and_81_province_connectivity(route_fixture) -> None:
    router, _, _, _ = route_fixture
    assert router.province_count == 81

    # Verify every province (1..81) is reachable from Ankara (6)
    for plate in range(1, 82):
        path = router.shortest_path(6, plate)
        assert path[0] == 6
        assert path[-1] == plate
        for a, b in zip(path, path[1:]):
            assert router.are_neighbors(a, b)
            assert router.are_neighbors(b, a)

    # Known geographical checks: Ankara(6) -> Eskişehir(26) is 1 hop
    assert router.shortest_path(6, 26) == [6, 26]
    # Ankara(6) -> İstanbul(34): 6 -> 14(Bolu) -> 54(Sakarya) -> 41(Kocaeli) -> 34(İstanbul) = 4 hops
    ank_ist = router.shortest_path(6, 34)
    assert len(ank_ist) - 1 == 4


def test_start_route_matches_difficulty_hop_bands(route_fixture) -> None:
    router, _, _, _ = route_fixture
    for diff, (min_hops, max_hops) in DIFFICULTY_HOP_RANGES.items():
        for _ in range(5):
            state = router.start_route(student_id="diff_tester", difficulty=diff)
            assert min_hops <= state.optimal_hops <= max_hops
            assert state.current_plate == state.start_plate
            assert state.visited_plates == [state.start_plate]
            assert state.completed is False
            assert state.steps_taken == 0


def test_route_gameplay_invalid_step_hint_completion_and_rewards(tmp_path: Path) -> None:
    db_url = f"sqlite:///{(tmp_path / 'route_api.db').as_posix()}"
    app = create_app(
        settings=Settings(AI_PROVIDER="deterministic", PROMPT_VERSION="v1"),
        database_url=db_url,
    )
    client = TestClient(app)
    router: RouteEngine = app.state.route_engine

    student_id = "route_explorer_1"
    start_resp = client.post(
        "/api/v1/route/start",
        json={"student_id": student_id, "difficulty": 1},
    )
    assert start_resp.status_code == 200
    route = start_resp.json()
    route_id = route["route_id"]
    assert 2 <= route["optimal_hops"] <= 3
    assert route["meb_outcome"] == "SB.4.3.1"

    # 1. Click a non-neighbor province -> must reject gently without advancing
    non_neighbors = [
        p
        for p in range(1, 82)
        if p != route["current_plate"]
        and not router.are_neighbors(route["current_plate"], p)
    ]
    bad_step_resp = client.post(
        "/api/v1/route/step",
        json={
            "student_id": student_id,
            "route_id": route_id,
            "clicked_plate": non_neighbors[0],
        },
    )
    assert bad_step_resp.status_code == 200
    bad_step = bad_step_resp.json()
    assert bad_step["is_valid_step"] is False
    assert bad_step["completed"] is False
    assert bad_step["steps_taken"] == 0
    assert "sınır komşusu" in bad_step["feedback_message"]

    # 2. Follow BFS hints all the way to the target province!
    hints_used = 0
    while True:
        hint_resp = client.post(
            "/api/v1/route/hint",
            json={"student_id": student_id, "route_id": route_id},
        )
        assert hint_resp.status_code == 200
        hint = hint_resp.json()
        hints_used += 1
        assert "Kaşif Baykuş İpucu" in hint["hint_text"]
        assert hint["remaining_hops"] >= 1

        step_resp = client.post(
            "/api/v1/route/step",
            json={
                "student_id": student_id,
                "route_id": route_id,
                "clicked_plate": hint["hint_plate"],
            },
        )
        assert step_resp.status_code == 200
        step = step_resp.json()
        assert step["is_valid_step"] is True
        if step["completed"]:
            break

    # 3. Verify completion rewards, rota-ustasi badge, route_1 quest & telemetry!
    assert step["completed"] is True
    assert step["current_plate"] == route["target_plate"]
    assert step["steps_taken"] == route["optimal_hops"]
    assert step["points_earned"] == 45  # 30 base + 15 optimal efficiency bonus
    profile = step["profile"]
    assert profile["routes_completed"] == 1
    assert profile["stars"] >= 45 + 30  # route points + route_1 daily quest (+30)

    rota_badge = next(b for b in profile["thematic_badges"] if b["id"] == "rota-ustasi")
    assert rota_badge["unlocked"] is True
    assert rota_badge["current"] == 1

    route_quest = next(q for q in profile["daily_quests"] if q["id"] == "route_1")
    assert route_quest["completed"] is True

    # Telemetry logged both route_hint and route_completed events
    tel = client.get("/api/v1/ai-ops/telemetry").json()
    ops = [ev["operation"] for ev in tel["recent_events"]]
    assert "route_completed" in ops
    assert ops.count("route_hint") == hints_used

    app.state.db.dispose()
