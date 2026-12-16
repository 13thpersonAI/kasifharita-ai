"""SQLite persistence tests across full engine/telemetry restarts and selective resets."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app.ai.providers import DeterministicPedagogicalProvider
from app.ai.telemetry import TelemetryManager
from app.config import DEFAULT_NEIGHBORS_PATH, Settings
from app.db.database import DatabaseManager
from app.main import create_app
from app.services.data_loader import ProvinceRepository
from app.services.game_engine import GameEngine
from app.services.route_engine import RouteEngine


def test_full_state_and_telemetry_persist_across_restart(tmp_path: Path) -> None:
    db_file = tmp_path / "persist_restart.db"
    db_url = f"sqlite:///{db_file.as_posix()}"

    repo = ProvinceRepository()
    repo.load()

    # --- Process 1: create session, explore, answer questions, complete a route ---
    db1 = DatabaseManager(db_url)
    db1.init_db()
    tel1 = TelemetryManager(max_recent=20, db=db1)
    engine1 = GameEngine(
        repository=repo,
        ai_provider=DeterministicPedagogicalProvider(),
        telemetry=tel1,
        prompt_version="v1",
        seed=42,
        db=db1,
    )
    route1 = RouteEngine(
        repository=repo,
        game_engine=engine1,
        telemetry=tel1,
        neighbors_path=DEFAULT_NEIGHBORS_PATH,
        prompt_version="v1",
        seed=42,
    )

    session_profile = engine1.upsert_session(
        student_id="student_persist_1",
        nickname="  Deniz Kaşif  ",
        classroom_code="4a-kesif",
    )
    assert session_profile.nickname == "Deniz Kaşif"
    assert session_profile.classroom_code == "4A-KESIF"

    # Explore 3 Millî Mücadele provinces (Ankara=6, Samsun=55, Sivas=58) -> unlocks milli-mucadele & explore_3!
    for plate in (6, 55, 58):
        engine1.mark_explored("student_persist_1", plate)

    # Answer 2 questions correctly -> triggers BKT updates & correct_2 daily quest!
    for plate in (34, 35):
        q = engine1.next_question(
            student_id="student_persist_1",
            mode="identify_province",
            plate=plate,
        )
        active = engine1._active_questions[q.question_id]
        engine1.submit_answer(
            student_id="student_persist_1",
            question_id=q.question_id,
            selected_option_id=active.payload.correct_option_id,
        )

    # Start and complete a Komşu İl Rotası using BFS shortest path -> unlocks rota-ustasi & route_1!
    started = route1.start_route(student_id="student_persist_1", difficulty=1)
    path = route1.shortest_path(started.start_plate, started.target_plate)
    for nxt_plate in path[1:]:
        step_res = route1.step_route(
            student_id="student_persist_1",
            route_id=started.route_id,
            clicked_plate=nxt_plate,
        )
    assert step_res.completed is True

    profile_before = engine1.get_profile("student_persist_1")
    telemetry_before = tel1.snapshot()

    # Verify badges & daily quests earned before restart
    tb_before = {b.id: b for b in profile_before.thematic_badges}
    assert tb_before["milli-mucadele"].unlocked is True
    assert tb_before["rota-ustasi"].unlocked is True
    dq_before = {q.id: q for q in profile_before.daily_quests}
    assert dq_before["explore_3"].completed is True
    assert dq_before["correct_2"].completed is True
    assert dq_before["route_1"].completed is True
    assert telemetry_before["total_ai_calls"] == 3  # 2 questions + 1 route_completed

    db1.dispose()

    # --- Process 2: Brand-new DatabaseManager + GameEngine + TelemetryManager on SAME file ---
    db2 = DatabaseManager(db_url)
    db2.init_db()
    tel2 = TelemetryManager(max_recent=20, db=db2)
    engine2 = GameEngine(
        repository=repo,
        ai_provider=DeterministicPedagogicalProvider(),
        telemetry=tel2,
        prompt_version="v1",
        seed=99,
        db=db2,
    )

    profile_after = engine2.get_profile("student_persist_1")
    telemetry_after = tel2.snapshot()

    assert profile_after.nickname == "Deniz Kaşif"
    assert profile_after.classroom_code == "4A-KESIF"
    assert profile_after.stars == profile_before.stars
    assert profile_after.streak == profile_before.streak
    assert profile_after.best_streak == profile_before.best_streak
    assert profile_after.total_answered == profile_before.total_answered
    assert profile_after.total_correct == profile_before.total_correct
    assert profile_after.routes_completed == profile_before.routes_completed == 1
    assert profile_after.explored_plates == profile_before.explored_plates
    assert profile_after.region_mastery == profile_before.region_mastery
    assert profile_after.province_mastery == profile_before.province_mastery
    assert [b.model_dump() for b in profile_after.thematic_badges] == [
        b.model_dump() for b in profile_before.thematic_badges
    ]
    assert [q.model_dump() for q in profile_after.daily_quests] == [
        q.model_dump() for q in profile_before.daily_quests
    ]

    # Telemetry counts and recent events survive restart
    assert telemetry_after["total_ai_calls"] == telemetry_before["total_ai_calls"]
    assert telemetry_after["fallback_calls"] == telemetry_before["fallback_calls"]
    assert telemetry_after["guardrail_pass_rate"] == telemetry_before["guardrail_pass_rate"]
    assert len(telemetry_after["recent_events"]) == len(telemetry_before["recent_events"])
    assert any(
        ev["operation"] == "route_completed" for ev in telemetry_after["recent_events"]
    )

    db2.dispose()


def test_reset_student_wipes_only_target_student(tmp_path: Path) -> None:
    db_file = tmp_path / "selective_reset.db"
    db_url = f"sqlite:///{db_file.as_posix()}"

    settings = Settings(AI_PROVIDER="deterministic", PROMPT_VERSION="v1")
    app = create_app(settings=settings, database_url=db_url)
    client = TestClient(app)

    # Create two students in the same classroom
    r1 = client.post(
        "/api/v1/student/session",
        json={"student_id": "stu_a", "nickname": "Ali", "classroom_code": "4A-KESIF"},
    )
    r2 = client.post(
        "/api/v1/student/session",
        json={"student_id": "stu_b", "nickname": "Zeynep", "classroom_code": "4A-KESIF"},
    )
    assert r1.status_code == 200
    assert r2.status_code == 200

    client.post("/api/v1/student/stu_a/explore/6")
    client.post("/api/v1/student/stu_b/explore/34")
    client.post("/api/v1/student/stu_b/explore/35")

    # Reset only stu_a
    reset_resp = client.post("/api/v1/student/stu_a/reset")
    assert reset_resp.status_code == 200
    assert reset_resp.json()["stars"] == 0
    assert reset_resp.json()["explored_plates"] == []

    # Verify across a fresh app instance on the same DB that stu_b is untouched
    app.state.db.dispose()
    app2 = create_app(settings=settings, database_url=db_url)
    client2 = TestClient(app2)

    prof_a = client2.get("/api/v1/student/stu_a/profile").json()
    prof_b = client2.get("/api/v1/student/stu_b/profile").json()

    assert prof_a["stars"] == 0
    assert prof_a["explored_plates"] == []
    assert prof_b["nickname"] == "Zeynep"
    assert prof_b["classroom_code"] == "4A-KESIF"
    assert prof_b["stars"] == 10
    assert prof_b["explored_plates"] == [34, 35]

    app2.state.db.dispose()


def test_daily_quest_resets_when_date_changes(tmp_path: Path) -> None:
    db_file = tmp_path / "daily_rollover.db"
    db_url = f"sqlite:///{db_file.as_posix()}"

    repo = ProvinceRepository()
    repo.load()
    db = DatabaseManager(db_url)
    db.init_db()
    engine = GameEngine(
        repository=repo,
        ai_provider=DeterministicPedagogicalProvider(),
        telemetry=TelemetryManager(db=db),
        db=db,
    )

    for plate in (1, 2, 3):
        engine.mark_explored("daily_stu", plate)

    prof_day1 = engine.get_profile("daily_stu")
    assert prof_day1.stars == 15 + 25  # 3*5 explore + 25 explore_3 bonus
    assert next(q for q in prof_day1.daily_quests if q.id == "explore_3").completed is True

    # Simulate yesterday's date on the student's state
    engine._students["daily_stu"].daily_date = "2020-01-01"
    prof_day2 = engine.get_profile("daily_stu")

    # Stars remain intact, daily quests reset cleanly
    assert prof_day2.stars == 40
    assert next(q for q in prof_day2.daily_quests if q.id == "explore_3").completed is False
    assert next(q for q in prof_day2.daily_quests if q.id == "explore_3").current == 0

    db.dispose()


def test_session_auto_id_and_category_thematic_badges_persist(tmp_path: Path) -> None:
    db_file = tmp_path / "category_badges.db"
    db_url = f"sqlite:///{db_file.as_posix()}"

    settings = Settings(AI_PROVIDER="deterministic", PROMPT_VERSION="v1")
    app = create_app(settings=settings, database_url=db_url)
    client = TestClient(app)
    engine: GameEngine = app.state.game_engine

    # Omitting student_id generates a Zero-PII anonymous ID
    sess_resp = client.post(
        "/api/v1/student/session",
        json={"nickname": "Ece Kaşif", "classroom_code": "3c-doga"},
    )
    assert sess_resp.status_code == 200
    sess = sess_resp.json()
    sid = sess["student_id"]
    assert sid.startswith("kasif_")
    assert sess["classroom_code"] == "3C-DOGA"

    # Answer select_true_feature questions until both regional_correct >= 3 and geographical_correct >= 3
    regional_hits = 0
    geo_hits = 0
    for plate in range(1, 82):
        if regional_hits >= 3 and geo_hits >= 3:
            break
        q = engine.next_question(
            student_id=sid, mode="select_true_feature", plate=plate
        )
        active = engine._active_questions[q.question_id]
        correct_opt = next(
            o for o in active.payload.options if o.id == active.payload.correct_option_id
        )
        if correct_opt.category not in ("regional", "geographical"):
            continue
        engine.submit_answer(
            student_id=sid,
            question_id=q.question_id,
            selected_option_id=active.payload.correct_option_id,
        )
        if correct_opt.category == "regional":
            regional_hits += 1
        elif correct_opt.category == "geographical":
            geo_hits += 1

    assert regional_hits >= 3
    assert geo_hits >= 3
    app.state.db.dispose()

    # Reload in a brand-new app instance and verify lezzet-kasifi & dogal-miras badges persisted!
    app2 = create_app(settings=settings, database_url=db_url)
    client2 = TestClient(app2)
    prof = client2.get(f"/api/v1/student/{sid}/profile").json()
    badges = {b["id"]: b for b in prof["thematic_badges"]}
    assert badges["lezzet-kasifi"]["unlocked"] is True
    assert badges["dogal-miras"]["unlocked"] is True
    app2.state.db.dispose()

