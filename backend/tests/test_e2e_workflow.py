"""Full Multi-Mode End-to-End API Workflow Test (Faz 1 through Faz 5, v0.5.0)."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def test_complete_end_to_end_kasifharita_user_and_ops_journey() -> None:
    app = create_app(
        settings=Settings(AI_PROVIDER="deterministic", PROMPT_VERSION="v1"),
    )
    client = TestClient(app)

    # 1. Health & v0.5.0 verification
    health = client.get("/api/v1/health")
    assert health.status_code == 200
    h_data = health.json()
    assert h_data["status"] == "ok"
    assert h_data["version"] == "0.5.0"
    assert h_data["provinces_loaded"] == 81
    assert h_data["regions_loaded"] == 7

    # 2. Student Session (Zero-PII + Classroom)
    sess = client.post(
        "/api/v1/student/session",
        json={
            "student_id": "e2e_kasif_01",
            "nickname": "Zeynep Kaşif",
            "classroom_code": "4a-e2e",
        },
    )
    assert sess.status_code == 200
    s_data = sess.json()
    assert s_data["student_id"] == "e2e_kasif_01"
    assert s_data["nickname"] == "Zeynep Kaşif"
    assert s_data["classroom_code"] == "4A-E2E"

    # 3. Explore Mode (Provinces list + explore Ankara plate 6)
    provs = client.get("/api/v1/provinces")
    assert provs.status_code == 200
    assert len(provs.json()["provinces"]) == 81

    explore = client.post("/api/v1/student/e2e_kasif_01/explore/6")
    assert explore.status_code == 200
    e_data = explore.json()
    assert e_data["newly_explored"] is True
    assert e_data["stars_earned"] == 5
    assert 6 in e_data["explored_plates"]

    # 4. Grounded Micro-Story: Cold miss -> Warm semantic cache hit
    story_cold = client.post(
        "/api/v1/ai/micro-story",
        json={"student_id": "e2e_kasif_01", "plate": 6, "prompt_version": "v2"},
    )
    assert story_cold.status_code == 200
    sc = story_cold.json()
    assert sc["cache_hit"] is False
    assert sc["grounding_passed"] is True
    assert sc["guardrail_passed"] is True
    assert len(sc["source_citations"]) >= 1

    story_warm = client.post(
        "/api/v1/ai/micro-story",
        json={"student_id": "e2e_kasif_01", "plate": 6, "prompt_version": "v2"},
    )
    assert story_warm.status_code == 200
    assert story_warm.json()["cache_hit"] is True

    # 5. Adaptive Quiz -> Hint -> Wrong Answer (Socratic) -> Next Quiz -> Right Answer (BKT rise)
    q1 = client.post(
        "/api/v1/game/next-question",
        json={
            "student_id": "e2e_kasif_01",
            "mode": "select_true_feature",
            "plate": 6,
        },
    )
    assert q1.status_code == 200
    q1_data = q1.json()
    q1_id = q1_data["question_id"]

    hint1 = client.post(
        "/api/v1/game/hint",
        json={"student_id": "e2e_kasif_01", "question_id": q1_id, "tier": 1},
    )
    assert hint1.status_code == 200
    assert hint1.json()["guardrail_passed"] is True

    # Submit deliberate wrong answer
    active_q1 = app.state.game_engine._active_questions[q1_id]
    correct_id_1 = active_q1.payload.correct_option_id
    wrong_id_1 = next(o["id"] for o in q1_data["options"] if o["id"] != correct_id_1)
    ans_wrong = client.post(
        "/api/v1/game/answer",
        json={
            "student_id": "e2e_kasif_01",
            "question_id": q1_id,
            "selected_option_id": wrong_id_1,
        },
    )
    assert ans_wrong.status_code == 200
    aw = ans_wrong.json()
    assert aw["is_correct"] is False
    assert aw["socratic_explanation"]
    assert aw["grounding_score"] >= 0.65

    # Next question -> submit correct answer & verify BKT mastery rises
    q2 = client.post(
        "/api/v1/game/next-question",
        json={
            "student_id": "e2e_kasif_01",
            "mode": "identify_province",
            "plate": 34,
        },
    )
    assert q2.status_code == 200
    q2_id = q2.json()["question_id"]
    correct_id_2 = app.state.game_engine._active_questions[q2_id].payload.correct_option_id

    ans_right = client.post(
        "/api/v1/game/answer",
        json={
            "student_id": "e2e_kasif_01",
            "question_id": q2_id,
            "selected_option_id": correct_id_2,
        },
    )
    assert ans_right.status_code == 200
    ar = ans_right.json()
    assert ar["is_correct"] is True
    assert ar["mastery_after"] > ar["mastery_before"]
    assert ar["stars_earned"] >= 15

    # 6. Neighbor Route Mode (Start -> Hint -> Step until completion)
    route_start = client.post(
        "/api/v1/route/start",
        json={"student_id": "e2e_kasif_01", "difficulty": 1},
    )
    assert route_start.status_code == 200
    r_state = route_start.json()
    route_id = r_state["route_id"]
    steps_guard = 0
    while not r_state["completed"] and steps_guard < 10:
        rh = client.post(
            "/api/v1/route/hint",
            json={"student_id": "e2e_kasif_01", "route_id": route_id},
        )
        assert rh.status_code == 200
        next_plate = rh.json()["hint_plate"]
        step_resp = client.post(
            "/api/v1/route/step",
            json={
                "student_id": "e2e_kasif_01",
                "route_id": route_id,
                "clicked_plate": next_plate,
            },
        )
        assert step_resp.status_code == 200
        r_state = step_resp.json()
        steps_guard += 1

    assert r_state["completed"] is True
    assert r_state["points_earned"] > 0

    # 7. Faz 4 Physical Layers
    phys = client.get("/api/v1/physical-layers")
    assert phys.status_code == 200
    phys_data = phys.json()
    assert len(phys_data["mountains"]) == 8
    assert len(phys_data["lakes"]) == 6
    assert len(phys_data["rivers"]) == 6
    assert len(phys_data["climate_zones"]) == 7

    # 8. Teacher Classroom Analytics + CSV Export
    analytics = client.get("/api/v1/teacher/classroom/4A-E2E/analytics")
    assert analytics.status_code == 200
    an_data = analytics.json()
    assert an_data["student_count"] == 1
    assert an_data["total_questions_answered"] == 2
    assert an_data["total_routes_completed"] == 1

    csv_resp = client.get("/api/v1/teacher/classroom/4A-E2E/export.csv")
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp.headers["content-type"]
    assert "Zeynep Kaşif" in csv_resp.text

    # 9. LLMOps A/B Toggle + Cache Clear
    llmops_before = client.get("/api/v1/ai-ops/llmops")
    assert llmops_before.status_code == 200
    assert llmops_before.json()["version"] == "0.5.0"

    ab_toggle = client.post(
        "/api/v1/ai-ops/prompt-experiment",
        json={"mode": "v2"},
    )
    assert ab_toggle.status_code == 200
    assert ab_toggle.json()["mode"] == "v2"

    cache_clear = client.post("/api/v1/ai-ops/cache/clear")
    assert cache_clear.status_code == 200
    assert cache_clear.json()["status"] == "ok"

    # 10. Faz 5 Quality Report
    qr = client.get("/api/v1/ai-ops/quality-report")
    assert qr.status_code == 200
    qr_data = qr.json()
    assert qr_data["version"] == "0.5.0"
    assert qr_data["overall_status"] == "PASS"
    assert qr_data["red_team_security"]["block_rate"] == 1.0
    assert qr_data["pedagogical_judge"]["passed"] is True
