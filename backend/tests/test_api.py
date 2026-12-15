"""End-to-end FastAPI endpoint tests via TestClient."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


@pytest.fixture()
def client() -> TestClient:
    settings = Settings(AI_PROVIDER="deterministic", PROMPT_VERSION="v1")
    app = create_app(settings=settings)
    return TestClient(app)


def test_health_and_provinces_endpoints(client: TestClient) -> None:
    health_resp = client.get("/api/v1/health")
    assert health_resp.status_code == 200
    health = health_resp.json()
    assert health["status"] == "ok"
    assert health["provinces_loaded"] == 81
    assert health["regions_loaded"] == 7
    assert health["ai_provider"] == "deterministic"

    list_resp = client.get("/api/v1/provinces")
    assert list_resp.status_code == 200
    data = list_resp.json()
    assert len(data["regions"]) == 7
    assert len(data["provinces"]) == 81

    ankara_resp = client.get("/api/v1/provinces/6")
    assert ankara_resp.status_code == 200
    assert ankara_resp.json()["name"] == "Ankara"

    invalid_resp = client.get("/api/v1/provinces/99")
    assert invalid_resp.status_code == 422


def test_full_gameplay_loop_explore_hint_answer_reset_and_telemetry(
    client: TestClient,
) -> None:
    student_id = "e2e_student_1"

    # 1. Explore mode
    exp = client.post(f"/api/v1/student/{student_id}/explore/34")
    assert exp.status_code == 200
    exp_data = exp.json()
    assert exp_data["newly_explored"] is True
    assert exp_data["stars_earned"] == 5
    assert exp_data["profile"]["stars"] == 5

    # 2. Request a question (identify_province on explicit plate 35)
    q_resp = client.post(
        "/api/v1/game/next-question",
        json={"student_id": student_id, "mode": "identify_province", "plate": 35},
    )
    assert q_resp.status_code == 200
    question = q_resp.json()
    assert question["plate"] == 35
    assert question["province_name"] is None
    assert len(question["options"]) == 4

    # 3. Request tiered hints (1, 2, 3)
    for tier in (1, 2, 3):
        h_resp = client.post(
            "/api/v1/game/hint",
            json={
                "student_id": student_id,
                "question_id": question["question_id"],
                "tier": tier,
            },
        )
        assert h_resp.status_code == 200
        hint = h_resp.json()
        assert hint["tier"] == tier
        assert hint["guardrail_passed"] is True
        assert "izmir" not in hint["hint_text"].lower()

    # 4. Submit correct answer (find İzmir option)
    correct_opt = next(o["id"] for o in question["options"] if o["text"] == "İzmir")
    ans_resp = client.post(
        "/api/v1/game/answer",
        json={
            "student_id": student_id,
            "question_id": question["question_id"],
            "selected_option_id": correct_opt,
        },
    )
    assert ans_resp.status_code == 200
    ans = ans_resp.json()
    assert ans["is_correct"] is True
    assert ans["stars_earned"] == 15
    assert ans["mastery_after"] > ans["mastery_before"]
    assert ans["profile"]["stars"] == 20
    assert ans["profile"]["streak"] == 1

    # 5. Request select_true_feature & submit a wrong answer (verify no star deduction!)
    q2_resp = client.post(
        "/api/v1/game/next-question",
        json={"student_id": student_id, "mode": "select_true_feature", "plate": 1},
    )
    assert q2_resp.status_code == 200
    q2 = q2_resp.json()
    assert q2["province_name"] == "Adana"

    # Find a wrong option by checking active record on app.state
    active = client.app.state.game_engine._active_questions[q2["question_id"]]
    wrong_opt = next(
        o["id"] for o in q2["options"] if o["id"] != active.payload.correct_option_id
    )
    ans2_resp = client.post(
        "/api/v1/game/answer",
        json={
            "student_id": student_id,
            "question_id": q2["question_id"],
            "selected_option_id": wrong_opt,
        },
    )
    assert ans2_resp.status_code == 200
    ans2 = ans2_resp.json()
    assert ans2["is_correct"] is False
    assert ans2["stars_earned"] == 0
    assert ans2["profile"]["stars"] == 20  # No punitive star deduction!
    assert ans2["mastery_after"] < ans2["mastery_before"]

    # 6. Fetch student profile
    prof_resp = client.get(f"/api/v1/student/{student_id}/profile")
    assert prof_resp.status_code == 200
    prof = prof_resp.json()
    assert prof["total_answered"] == 2
    assert prof["total_correct"] == 1
    assert len(prof["badges"]) == 7

    # 7. Check Operational AI Telemetry
    tel_resp = client.get("/api/v1/ai-ops/telemetry")
    assert tel_resp.status_code == 200
    tel = tel_resp.json()
    assert tel["total_ai_calls"] == 5  # 2 questions + 3 hints
    assert tel["guardrail_pass_rate"] == 1.0
    assert tel["guardrail_violations"] == 0
    assert len(tel["recent_events"]) == 5

    # 8. Reset student profile
    reset_resp = client.post(f"/api/v1/student/{student_id}/reset")
    assert reset_resp.status_code == 200
    reset_prof = reset_resp.json()
    assert reset_prof["stars"] == 0
    assert reset_prof["total_answered"] == 0
    assert reset_prof["explored_plates"] == []
