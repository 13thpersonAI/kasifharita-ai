"""Tests for Teacher Classroom Analytics, multi-class filtering, and UTF-8-BOM CSV export."""

from __future__ import annotations

import csv
import io
from pathlib import Path

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.services.game_engine import GameEngine
from app.services.route_engine import RouteEngine


def _answer_question(
    client: TestClient,
    engine: GameEngine,
    *,
    student_id: str,
    plate: int,
    correct: bool,
) -> None:
    q_resp = client.post(
        "/api/v1/game/next-question",
        json={"student_id": student_id, "mode": "identify_province", "plate": plate},
    )
    assert q_resp.status_code == 200
    q = q_resp.json()
    active = engine._active_questions[q["question_id"]]
    if correct:
        selected = active.payload.correct_option_id
    else:
        selected = next(
            o["id"] for o in q["options"] if o["id"] != active.payload.correct_option_id
        )
    ans_resp = client.post(
        "/api/v1/game/answer",
        json={
            "student_id": student_id,
            "question_id": q["question_id"],
            "selected_option_id": selected,
        },
    )
    assert ans_resp.status_code == 200


def test_teacher_classroom_analytics_and_csv_export(tmp_path: Path) -> None:
    db_url = f"sqlite:///{(tmp_path / 'classroom.db').as_posix()}"
    app = create_app(
        settings=Settings(AI_PROVIDER="deterministic", PROMPT_VERSION="v1"),
        database_url=db_url,
    )
    client = TestClient(app)
    engine: GameEngine = app.state.game_engine
    router: RouteEngine = app.state.route_engine

    # Health check reports v0.4.0 and sqlite dialect
    health = client.get("/api/v1/health").json()
    assert health["version"] == "0.4.0"
    assert health["database"] == "sqlite"

    # Register 2 students in 4A-KESIF and 1 student in 4B-YILDIZ
    client.post(
        "/api/v1/student/session",
        json={"student_id": "s_ela", "nickname": "Ela", "classroom_code": "4a-kesif"},
    )
    client.post(
        "/api/v1/student/session",
        json={"student_id": "s_mert", "nickname": "Mert", "classroom_code": "4A-KESIF"},
    )
    client.post(
        "/api/v1/student/session",
        json={"student_id": "s_can", "nickname": "Can", "classroom_code": "4B-YILDIZ"},
    )

    # Ela: explores 3 Millî Mücadele plates, gets Ankara(6) right, Bayburt(69) wrong, completes a route
    for plate in (5, 6, 55):
        client.post(f"/api/v1/student/s_ela/explore/{plate}")
    _answer_question(client, engine, student_id="s_ela", plate=6, correct=True)
    _answer_question(client, engine, student_id="s_ela", plate=69, correct=False)

    route = client.post(
        "/api/v1/route/start", json={"student_id": "s_ela", "difficulty": 1}
    ).json()
    for p in router.shortest_path(route["start_plate"], route["target_plate"])[1:]:
        client.post(
            "/api/v1/route/step",
            json={"student_id": "s_ela", "route_id": route["route_id"], "clicked_plate": p},
        )

    # Mert: gets Bayburt(69) wrong too (0/2 -> hardest province!) and İzmir(35) right
    _answer_question(client, engine, student_id="s_mert", plate=69, correct=False)
    _answer_question(client, engine, student_id="s_mert", plate=35, correct=True)

    # Can (4B-YILDIZ): answers Adana(1) right
    _answer_question(client, engine, student_id="s_can", plate=1, correct=True)

    # 1. Analytics for 4A-KESIF only (case-insensitive code)
    resp_4a = client.get("/api/v1/teacher/classroom/4a-kesif/analytics")
    assert resp_4a.status_code == 200
    data_4a = resp_4a.json()

    assert data_4a["classroom_code"] == "4A-KESIF"
    assert data_4a["student_count"] == 2
    assert data_4a["total_questions_answered"] == 4
    assert data_4a["total_routes_completed"] == 1
    assert data_4a["avg_accuracy"] == 0.5
    assert len(data_4a["region_heatmap"]) == 7

    # Bayburt (plate 69) has 0/2 = 0.0 accuracy -> must be ranked #1 hardest province!
    assert data_4a["hardest_provinces"][0]["plate"] == 69
    assert data_4a["hardest_provinces"][0]["attempts"] == 2
    assert data_4a["hardest_provinces"][0]["correct"] == 0
    assert data_4a["hardest_provinces"][0]["accuracy"] == 0.0

    # Top explorers: Ela should be #1 with highest stars
    assert data_4a["top_explorers"][0]["nickname"] == "Ela"
    assert len(data_4a["top_explorers"]) == 2

    # Thematic badge summary: Ela unlocked milli-mucadele & rota-ustasi -> 1/2 = 0.5
    badge_map = {b["id"]: b for b in data_4a["thematic_badge_summary"]}
    assert set(badge_map.keys()) == {
        "milli-mucadele",
        "lezzet-kasifi",
        "dogal-miras",
        "rota-ustasi",
    }
    assert badge_map["milli-mucadele"]["unlocked_count"] == 1
    assert badge_map["milli-mucadele"]["unlock_rate"] == 0.5
    assert badge_map["rota-ustasi"]["unlocked_count"] == 1
    assert badge_map["rota-ustasi"]["unlock_rate"] == 0.5

    # 2. Analytics for ALL classrooms includes all 3 students
    resp_all = client.get("/api/v1/teacher/classroom/ALL/analytics")
    assert resp_all.status_code == 200
    data_all = resp_all.json()
    assert data_all["classroom_code"] == "ALL"
    assert data_all["student_count"] == 3
    assert data_all["total_questions_answered"] == 5

    # 3. UTF-8-BOM CSV export for 4A-KESIF
    csv_resp = client.get("/api/v1/teacher/classroom/4A-KESIF/export.csv")
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp.headers["content-type"]
    assert "attachment" in csv_resp.headers["content-disposition"]
    assert "kasifharita_4A-KESIF.csv" in csv_resp.headers["content-disposition"]

    raw_bytes = csv_resp.content
    assert raw_bytes.startswith(b"\xef\xbb\xbf")  # UTF-8 BOM for Excel Turkish compatibility!

    decoded = raw_bytes.decode("utf-8-sig")
    rows = list(csv.reader(io.StringIO(decoded)))
    assert rows[0][0] == "Öğrenci ID"
    assert rows[0][1] == "Takma Ad"
    assert rows[0][2] == "Sınıf Kodu"
    assert len(rows) == 3  # header + 2 students in 4A-KESIF
    nicknames = {row[1] for row in rows[1:]}
    assert nicknames == {"Ela", "Mert"}

    app.state.db.dispose()
