"""FastAPI endpoint tests for Faz 3 Micro-Story, Contextual Socratic Feedback & LLMOps APIs."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def _make_client(tmp_path: Path, prompt_ab_mode: str = "ab_test") -> TestClient:
    db_url = f"sqlite:///{(tmp_path / 'faz3_api.db').as_posix()}"
    settings = Settings(
        AI_PROVIDER="deterministic",
        PROMPT_VERSION="v1",
        PROMPT_AB_MODE=prompt_ab_mode,
    )
    app = create_app(settings=settings, database_url=db_url)
    return TestClient(app)


def test_micro_story_cold_miss_warm_cache_hit_and_version_override(
    tmp_path: Path,
) -> None:
    client = _make_client(tmp_path)

    # 1. Cold request (explicit v2) -> cache_hit=False, grounded MEB citations
    resp1 = client.post(
        "/api/v1/ai/micro-story",
        json={"student_id": "story_stu_1", "plate": 6, "prompt_version": "v2"},
    )
    assert resp1.status_code == 200
    data1 = resp1.json()
    assert data1["plate"] == 6
    assert data1["province_name"] == "Ankara"
    assert data1["prompt_version"] == "v2"
    assert data1["cache_hit"] is False
    assert data1["guardrail_passed"] is True
    assert data1["grounding_passed"] is True
    assert data1["grounding_score"] >= 0.90
    assert len(data1["source_citations"]) >= 1
    assert data1["ai_metadata"]["cache_hit"] is False
    assert data1["ai_metadata"]["prompt_version"] == "v2"
    assert "Kaşif Baykuş" in data1["story_text"]

    # 2. Second request for same plate & version -> warm semantic cache HIT!
    resp2 = client.post(
        "/api/v1/ai/micro-story",
        json={"student_id": "story_stu_2", "plate": 6, "prompt_version": "v2"},
    )
    assert resp2.status_code == 200
    data2 = resp2.json()
    assert data2["cache_hit"] is True
    assert data2["ai_metadata"]["cache_hit"] is True
    assert data2["story_text"] == data1["story_text"]

    # 3. Explicit v1 produces distinct v1 classic story style
    resp_v1 = client.post(
        "/api/v1/ai/micro-story",
        json={"student_id": "story_stu_1", "plate": 6, "prompt_version": "v1"},
    )
    assert resp_v1.status_code == 200
    data_v1 = resp_v1.json()
    assert data_v1["prompt_version"] == "v1"
    assert data_v1["cache_hit"] is False
    assert data_v1["title"] == "Ankara Keşif Hikâyesi"
    assert data_v1["grounding_score"] >= 0.90

    # 4. Invalid plate returns 422
    bad_resp = client.post(
        "/api/v1/ai/micro-story",
        json={"student_id": "story_stu_1", "plate": 99},
    )
    assert bad_resp.status_code == 422

    client.app.state.db.dispose()


def test_contextual_socratic_wrong_answer_feedback_identifies_distractor_owner(
    tmp_path: Path,
) -> None:
    client = _make_client(tmp_path, prompt_ab_mode="v2")
    engine = client.app.state.game_engine

    # Request select_true_feature on Adana (plate 1)
    q_resp = client.post(
        "/api/v1/game/next-question",
        json={"student_id": "socratic_stu", "mode": "select_true_feature", "plate": 1},
    )
    assert q_resp.status_code == 200
    q = q_resp.json()
    active = engine._active_questions[q["question_id"]]

    # Pick a wrong option (distractor belonging to another province!)
    wrong_opt = next(
        o for o in q["options"] if o["id"] != active.payload.correct_option_id
    )
    owner_fact = client.app.state.llmops.rag_retriever.find_fact_owner(wrong_opt["text"])
    assert owner_fact is not None
    assert owner_fact.plate != 1

    ans_resp = client.post(
        "/api/v1/game/answer",
        json={
            "student_id": "socratic_stu",
            "question_id": q["question_id"],
            "selected_option_id": wrong_opt["id"],
        },
    )
    assert ans_resp.status_code == 200
    ans = ans_resp.json()
    assert ans["is_correct"] is False
    assert ans["prompt_version"] == "v2"
    assert ans["socratic_explanation"] is not None
    assert owner_fact.province_name in ans["socratic_explanation"]
    assert "Adana" in ans["socratic_explanation"]
    assert ans["grounding_score"] >= 0.65
    assert len(ans["source_citations"]) >= 1

    # Also test identify_province wrong answer contrasts chosen province gently
    q2_resp = client.post(
        "/api/v1/game/next-question",
        json={"student_id": "socratic_stu", "mode": "identify_province", "plate": 34},
    )
    q2 = q2_resp.json()
    active2 = engine._active_questions[q2["question_id"]]
    wrong_prov_opt = next(
        o for o in q2["options"] if o["id"] != active2.payload.correct_option_id
    )
    ans2 = client.post(
        "/api/v1/game/answer",
        json={
            "student_id": "socratic_stu",
            "question_id": q2["question_id"],
            "selected_option_id": wrong_prov_opt["id"],
        },
    ).json()
    assert ans2["is_correct"] is False
    assert wrong_prov_opt["text"] in ans2["socratic_explanation"]
    assert "İstanbul" in ans2["socratic_explanation"]
    assert ans2["grounding_score"] >= 0.65

    client.app.state.db.dispose()


def test_llmops_status_prompt_experiment_and_cache_clear_endpoints(
    tmp_path: Path,
) -> None:
    client = _make_client(tmp_path, prompt_ab_mode="ab_test")

    # Exercise both v1 & v2 via micro-stories and gameplay
    client.post(
        "/api/v1/ai/micro-story",
        json={"student_id": "ops_stu", "plate": 34, "prompt_version": "v1"},
    )
    client.post(
        "/api/v1/ai/micro-story",
        json={"student_id": "ops_stu", "plate": 34, "prompt_version": "v1"},
    )  # cache hit
    client.post(
        "/api/v1/ai/micro-story",
        json={"student_id": "ops_stu", "plate": 35, "prompt_version": "v2"},
    )

    # 1. GET /api/v1/ai-ops/llmops
    status_resp = client.get("/api/v1/ai-ops/llmops")
    assert status_resp.status_code == 200
    ops = status_resp.json()
    assert ops["version"] == "1.0.0"
    assert ops["active_provider"] == "deterministic"
    assert ops["prompt_ab"]["mode"] == "ab_test"
    assert ops["prompt_ab"]["variants"]["v1"]["calls"] >= 2
    assert ops["prompt_ab"]["variants"]["v2"]["calls"] >= 1
    assert ops["semantic_cache"]["hits"] >= 1
    assert ops["semantic_cache"]["entries"] >= 2
    assert ops["circuit_breaker"]["state"] == "CLOSED"
    assert ops["rag_grounding"]["indexed_provinces"] == 81
    assert ops["rag_grounding"]["grounding_pass_rate"] == 1.0

    # 2. POST /api/v1/ai-ops/prompt-experiment -> switch mode dynamically
    exp_resp = client.post(
        "/api/v1/ai-ops/prompt-experiment",
        json={"mode": "v2"},
    )
    assert exp_resp.status_code == 200
    assert exp_resp.json()["mode"] == "v2"

    # Next question now forced to v2
    q_v2 = client.post(
        "/api/v1/game/next-question",
        json={"student_id": "ops_stu", "mode": "identify_province", "plate": 16},
    ).json()
    assert q_v2["prompt_version"] == "v2"

    # 3. POST /api/v1/ai-ops/cache/clear -> evicts cached entries
    clear_resp = client.post("/api/v1/ai-ops/cache/clear")
    assert clear_resp.status_code == 200
    clear_data = clear_resp.json()
    assert clear_data["status"] == "ok"
    assert clear_data["cleared_entries"] >= 2

    ops_after = client.get("/api/v1/ai-ops/llmops").json()
    assert ops_after["semantic_cache"]["entries"] == 0

    client.app.state.db.dispose()
