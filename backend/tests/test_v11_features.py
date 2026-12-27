"""Comprehensive pytest coverage for KaşifHarita AI v1.1.0 World-Class EdTech Upgrades.

Covers:
1. Haritada Bul! (Pin-Drop Hot/Cold Radar): BFS hops, 8-point SVG compass bearing,
   tier scoring (+35/+25/+15), BKT region mastery update, max_attempts reveal & telemetry.
2. Kaşif Baykuş'a Sor (POST /api/v1/ai/ask-owl): all 4 bounded curiosity topics
   (food, neighbors, climate, riddle), anti-spoiler riddle check, RAG grounding >= 0.90,
   semantic cache hit on repeat calls, child-safety guardrails & telemetry.
3. Duolingo Streak Shield & Mistake Review Bank (review_plates): shield absorption,
   warm Turkish feedback, 5-streak shield regeneration (max 2), error-count sorting & persistence.
4. Safe SQLite schema migration adding `streak_shields` column to legacy v1.0.0 databases.
"""

from __future__ import annotations

import sqlite3
import sys
import threading
import time
import types
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.ai.guardrails import check_anti_spoiler, check_child_safety
from app.ai.local_gpu_tts import LocalGpuTtsEngine, TtsCancelledError
from app.config import Settings
from app.db.database import DatabaseManager
from app.main import create_app


def _make_client(tmp_path: Path, db_name: str = "v11_test.db") -> tuple[TestClient, str]:
    db_url = f"sqlite:///{(tmp_path / db_name).as_posix()}"
    app = create_app(
        settings=Settings(AI_PROVIDER="deterministic", PROMPT_VERSION="v1"),
        database_url=db_url,
    )
    return TestClient(app), db_url


def _answer_question(
    client: TestClient,
    *,
    student_id: str,
    plate: int,
    answer_correctly: bool,
) -> dict:
    q_resp = client.post(
        "/api/v1/game/next-question",
        json={
            "student_id": student_id,
            "mode": "select_true_feature",
            "plate": plate,
        },
    )
    assert q_resp.status_code == 200
    q = q_resp.json()
    active = client.app.state.game_engine._active_questions[q["question_id"]]
    correct_id = active.payload.correct_option_id
    chosen = (
        correct_id
        if answer_correctly
        else next(o["id"] for o in q["options"] if o["id"] != correct_id)
    )
    a_resp = client.post(
        "/api/v1/game/answer",
        json={
            "student_id": student_id,
            "question_id": q["question_id"],
            "selected_option_id": chosen,
        },
    )
    assert a_resp.status_code == 200
    return a_resp.json()


# --- 1. Haritada Bul! (Pin-Drop Hot/Cold Radar) Tests ---


def test_map_hunt_bullseye_first_try_bkt_and_telemetry(tmp_path: Path) -> None:
    client, _ = _make_client(tmp_path, "hunt_bullseye.db")
    student_id = "hunt_s1"

    before_prof = client.get(f"/api/v1/student/{student_id}/profile").json()
    before_mastery = before_prof["region_mastery"]["ic-anadolu"]

    start_resp = client.post(
        "/api/v1/map-hunt/start",
        json={"student_id": student_id, "region_id": "ic-anadolu"},
    )
    assert start_resp.status_code == 200
    hunt = start_resp.json()
    assert hunt["hunt_id"].startswith("mh_")
    assert hunt["region_id"] == "ic-anadolu"
    assert hunt["attempts"] == 0
    assert hunt["max_attempts"] == 4
    assert hunt["completed"] is False
    assert hunt["found"] is False
    assert hunt["guesses"] == []
    assert hunt["points_earned"] == 0
    assert hunt["clue_text"]
    assert check_child_safety(hunt["clue_text"]) == []

    # 1st try bullseye -> +35 stars + BKT region mastery increase + explored plate
    guess_resp = client.post(
        "/api/v1/map-hunt/guess",
        json={
            "student_id": student_id,
            "hunt_id": hunt["hunt_id"],
            "clicked_plate": hunt["target_plate"],
        },
    )
    assert guess_resp.status_code == 200
    res = guess_resp.json()
    assert res["found"] is True
    assert res["completed"] is True
    assert res["attempts"] == 1
    assert res["points_earned"] == 35
    assert res["warmth"] == "bullseye"
    assert res["hops"] == 0
    assert res["direction_tr"] == "Tam İsabet!"
    assert len(res["guesses"]) == 1
    assert hunt["target_plate"] in res["profile"]["explored_plates"]
    assert res["profile"]["stars"] >= 35
    assert res["profile"]["region_mastery"]["ic-anadolu"] > before_mastery

    # Verify telemetry logged map_hunt_found
    tel = client.get("/api/v1/ai-ops/telemetry").json()
    ops = [ev["operation"] for ev in tel["recent_events"]]
    assert "map_hunt_found" in ops


def test_map_hunt_warmth_tiers_compass_accuracy_and_scoring(tmp_path: Path) -> None:
    client, _ = _make_client(tmp_path, "hunt_radar.db")
    student_id = "hunt_compass"

    # Target: Ankara (plate 6)
    start_resp = client.post(
        "/api/v1/map-hunt/start",
        json={"student_id": student_id, "plate": 6},
    )
    assert start_resp.status_code == 200
    hunt = start_resp.json()
    assert hunt["target_plate"] == 6
    assert hunt["target_name"] == "Ankara"

    # 1st guess: Van (65) -> far east -> cool, must point Batı (West toward Ankara)
    g1 = client.post(
        "/api/v1/map-hunt/guess",
        json={"student_id": student_id, "hunt_id": hunt["hunt_id"], "clicked_plate": 65},
    ).json()
    assert g1["warmth"] == "cool"
    assert g1["hops"] >= 4
    assert g1["direction_tr"] == "Batı"
    assert "❄️ SOĞUK!" in g1["feedback_message"]
    assert g1["completed"] is False

    # 2nd guess: Antalya (7) -> southwest of Ankara -> hops in (2,3) -> warm, Kuzeydoğu
    g2 = client.post(
        "/api/v1/map-hunt/guess",
        json={"student_id": student_id, "hunt_id": hunt["hunt_id"], "clicked_plate": 7},
    ).json()
    assert g2["warmth"] == "warm"
    assert g2["hops"] in (2, 3)
    assert g2["direction_tr"] == "Kuzeydoğu"
    assert "🌤️ ILIK!" in g2["feedback_message"]
    assert g2["completed"] is False

    # 3rd guess: Konya (42) -> direct south border neighbor of Ankara -> very_hot (hops == 1)
    g3 = client.post(
        "/api/v1/map-hunt/guess",
        json={"student_id": student_id, "hunt_id": hunt["hunt_id"], "clicked_plate": 42},
    ).json()
    assert g3["warmth"] == "very_hot"
    assert g3["hops"] == 1
    assert g3["direction_tr"] in ("Kuzey", "Kuzeybatı")
    assert "🔥 ÇOK SICAK!" in g3["feedback_message"]
    assert g3["completed"] is False
    assert len(g3["guesses"]) == 3

    # 4th guess: bullseye Ankara (6) -> +15 stars (3rd+ try tier)
    g4 = client.post(
        "/api/v1/map-hunt/guess",
        json={"student_id": student_id, "hunt_id": hunt["hunt_id"], "clicked_plate": 6},
    ).json()
    assert g4["found"] is True
    assert g4["completed"] is True
    assert g4["warmth"] == "bullseye"
    assert g4["points_earned"] == 15

    # Verify 2nd try bullseye yields +25 stars and east/west bearings directly
    hunt2 = client.post(
        "/api/v1/map-hunt/start",
        json={"student_id": student_id, "plate": 65},  # Van
    ).json()
    miss_ist = client.post(
        "/api/v1/map-hunt/guess",
        json={"student_id": student_id, "hunt_id": hunt2["hunt_id"], "clicked_plate": 34},
    ).json()
    assert miss_ist["direction_tr"] == "Doğu"  # Van is East of İstanbul
    hit_van = client.post(
        "/api/v1/map-hunt/guess",
        json={"student_id": student_id, "hunt_id": hunt2["hunt_id"], "clicked_plate": 65},
    ).json()
    assert hit_van["attempts"] == 2
    assert hit_van["points_earned"] == 25


def test_map_hunt_max_attempts_reveal_and_404(tmp_path: Path) -> None:
    client, _ = _make_client(tmp_path, "hunt_reveal.db")
    student_id = "hunt_reveal_s"

    hunt = client.post(
        "/api/v1/map-hunt/start",
        json={"student_id": student_id, "plate": 35},  # İzmir
    ).json()

    # 4 wrong guesses -> completes with found=False and warm reveal
    wrong_plates = [65, 25, 6, 42]
    last_res = None
    for idx, wp in enumerate(wrong_plates, start=1):
        resp = client.post(
            "/api/v1/map-hunt/guess",
            json={
                "student_id": student_id,
                "hunt_id": hunt["hunt_id"],
                "clicked_plate": wp,
            },
        )
        assert resp.status_code == 200
        last_res = resp.json()
        assert last_res["attempts"] == idx

    assert last_res is not None
    assert last_res["completed"] is True
    assert last_res["found"] is False
    assert last_res["points_earned"] == 0
    assert "İzmir" in last_res["feedback_message"]
    assert check_child_safety(last_res["feedback_message"]) == []
    assert len(last_res["guesses"]) == 4

    # Unknown hunt_id returns 404
    missing = client.post(
        "/api/v1/map-hunt/guess",
        json={"student_id": student_id, "hunt_id": "mh_doesnotexist", "clicked_plate": 6},
    )
    assert missing.status_code == 404


# --- 2. Khanmigo-Style "Kaşif Baykuş'a Sor" Curiosity API Tests ---


def test_ask_owl_all_four_topics_grounding_cache_guardrails_and_telemetry(
    tmp_path: Path,
) -> None:
    client, _ = _make_client(tmp_path, "ask_owl.db")
    student_id = "owl_explorer"

    expected_labels = {
        "food": "🍽️ Ne yenir & ne meşhur?",
        "neighbors": "🧭 Komşuları kimler?",
        "climate": "🌦️ İklimi & doğası nasıl?",
        "riddle": "🧩 Bana bu ilden bilmece sor!",
    }

    for topic, label in expected_labels.items():
        # First call -> cache miss
        r1 = client.post(
            "/api/v1/ai/ask-owl",
            json={"student_id": student_id, "plate": 6, "topic": topic},
        )
        assert r1.status_code == 200
        d1 = r1.json()
        assert d1["plate"] == 6
        assert d1["province_name"] == "Ankara"
        assert d1["topic"] == topic
        assert d1["question_label"] == label
        assert d1["guardrail_passed"] is True
        assert d1["grounding_score"] >= 0.90
        assert d1["cache_hit"] is False
        assert len(d1["source_labels"]) >= 1
        assert d1["answer_text"]
        assert d1["follow_up_hint"]
        assert check_child_safety(d1["answer_text"]) == []
        assert check_child_safety(d1["follow_up_hint"]) == []

        if topic == "neighbors":
            # Ankara has 7 verified border neighbors including Konya & Eskişehir
            assert "7" in d1["answer_text"]
            assert "Konya" in d1["answer_text"]
            assert "Eskişehir" in d1["answer_text"]
        elif topic == "climate":
            assert "Karasal" in d1["answer_text"]
            assert "Buğday" in d1["follow_up_hint"]
        elif topic == "riddle":
            # Anti-spoiler: riddle stem MUST NOT spoil "Ankara"
            assert check_anti_spoiler(d1["answer_text"], "Ankara") == []
            assert "Ankara" in d1["follow_up_hint"]

        # Second call -> semantic cache hit!
        r2 = client.post(
            "/api/v1/ai/ask-owl",
            json={"student_id": student_id, "plate": 6, "topic": topic},
        )
        assert r2.status_code == 200
        d2 = r2.json()
        assert d2["cache_hit"] is True
        assert d2["answer_text"] == d1["answer_text"]
        assert d2["grounding_score"] >= 0.90

    # Verify telemetry recorded all 4 ask_owl:<topic> operations
    tel = client.get("/api/v1/ai-ops/telemetry").json()
    ops = {ev["operation"] for ev in tel["recent_events"]}
    for topic in expected_labels:
        assert f"ask_owl:{topic}" in ops


def test_ask_owl_riddle_no_spoiler_across_tricky_turkish_provinces(tmp_path: Path) -> None:
    client, _ = _make_client(tmp_path, "ask_owl_riddle.db")
    # Provinces with Turkish diacritics or short names: İstanbul(34), Van(65), Şanlıurfa(63), Hakkâri(30), Muş(49)
    for plate in (1, 30, 34, 49, 63, 65):
        resp = client.post(
            "/api/v1/ai/ask-owl",
            json={"student_id": "riddle_tester", "plate": plate, "topic": "riddle"},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["guardrail_passed"] is True
        assert data["grounding_score"] >= 0.90
        assert check_anti_spoiler(data["answer_text"], data["province_name"]) == []
        assert data["province_name"] in data["follow_up_hint"]


# --- 3. Duolingo Streak Shield & Mistake Review Bank Tests ---


def test_streak_shield_absorbs_mistake_regenerates_on_5_and_review_plates(
    tmp_path: Path,
) -> None:
    client, db_url = _make_client(tmp_path, "shields_review.db")
    student_id = "shield_student"

    # Initial profile: 1 Streak Shield, empty review_plates
    p0 = client.get(f"/api/v1/student/{student_id}/profile").json()
    assert p0["streak_shields"] == 1
    assert p0["review_plates"] == []

    # Build streak = 2 (2 correct answers)
    _answer_question(client, student_id=student_id, plate=6, answer_correctly=True)
    ans2 = _answer_question(client, student_id=student_id, plate=34, answer_correctly=True)
    assert ans2["streak"] == 2
    assert ans2["shield_used"] is False
    assert ans2["profile"]["streak_shields"] == 1

    # Submit 1 wrong answer on plate 35 -> Streak Shield activates!
    ans_shield = _answer_question(
        client, student_id=student_id, plate=35, answer_correctly=False
    )
    assert ans_shield["is_correct"] is False
    assert ans_shield["shield_used"] is True
    assert ans_shield["streak"] == 2  # Preserved!
    assert ans_shield["profile"]["streak"] == 2
    assert ans_shield["profile"]["streak_shields"] == 0
    assert "🛡️ Seri Kalkanın seni korudu! Serin bozulmadı!" in ans_shield["feedback_message"]
    assert 35 in ans_shield["profile"]["review_plates"]

    # Submit 2 more wrong answers on plate 1 while streak_shields == 0 -> streak breaks & plate 1 ranks first!
    ans_break = _answer_question(
        client, student_id=student_id, plate=1, answer_correctly=False
    )
    assert ans_break["shield_used"] is False
    assert ans_break["streak"] == 0
    assert ans_break["profile"]["streak_shields"] == 0

    ans_miss2 = _answer_question(
        client, student_id=student_id, plate=1, answer_correctly=False
    )
    # Plate 1 has 2 misses vs plate 35 has 1 miss -> plate 1 sorted first in review_plates!
    assert ans_miss2["profile"]["review_plates"][:2] == [1, 35]

    # Now answer 5 consecutive questions correctly -> streak reaches 5 -> +1 Streak Shield!
    for plate in (7, 16, 25, 42, 61):
        res = _answer_question(
            client, student_id=student_id, plate=plate, answer_correctly=True
        )
    assert res["streak"] == 5
    assert res["profile"]["streak_shields"] == 1

    # 5 more consecutive correct -> streak reaches 10 -> +1 Streak Shield (cap at 2)
    for plate in (2, 3, 4, 5, 8):
        res = _answer_question(
            client, student_id=student_id, plate=plate, answer_correctly=True
        )
    assert res["streak"] == 10
    assert res["profile"]["streak_shields"] == 2

    # 5 more consecutive correct -> streak reaches 15 -> stays capped at 2!
    for plate in (9, 10, 11, 12, 13):
        res = _answer_question(
            client, student_id=student_id, plate=plate, answer_correctly=True
        )
    assert res["streak"] == 15
    assert res["profile"]["streak_shields"] == 2

    # Verify streak_shields persists cleanly across a fresh app restart on same SQLite DB
    restarted_app = create_app(
        settings=Settings(AI_PROVIDER="deterministic", PROMPT_VERSION="v1"),
        database_url=db_url,
    )
    restarted_client = TestClient(restarted_app)
    persisted = restarted_client.get(f"/api/v1/student/{student_id}/profile").json()
    assert persisted["streak"] == 15
    assert persisted["streak_shields"] == 2
    assert persisted["review_plates"][:2] == [1, 35]


# --- 4. Safe SQLite Migration Test (Legacy v1.0.0 DB -> v1.1.0) ---


def test_sqlite_safe_migration_adds_streak_shields_column(tmp_path: Path) -> None:
    legacy_db_path = tmp_path / "legacy_v100.db"
    conn = sqlite3.connect(legacy_db_path)
    try:
        conn.execute(
            """
            CREATE TABLE students (
                student_id VARCHAR(128) PRIMARY KEY,
                nickname VARCHAR(64) NOT NULL DEFAULT 'Minik Kaşif',
                classroom_code VARCHAR(32),
                stars INTEGER NOT NULL DEFAULT 0,
                streak INTEGER NOT NULL DEFAULT 0,
                best_streak INTEGER NOT NULL DEFAULT 0,
                questions_answered INTEGER NOT NULL DEFAULT 0,
                correct_answers INTEGER NOT NULL DEFAULT 0,
                routes_completed INTEGER NOT NULL DEFAULT 0,
                regional_correct INTEGER NOT NULL DEFAULT 0,
                geographical_correct INTEGER NOT NULL DEFAULT 0,
                historical_correct INTEGER NOT NULL DEFAULT 0,
                daily_date VARCHAR(16) NOT NULL DEFAULT '',
                daily_explored INTEGER NOT NULL DEFAULT 0,
                daily_correct INTEGER NOT NULL DEFAULT 0,
                daily_routes INTEGER NOT NULL DEFAULT 0,
                daily_claimed_json TEXT NOT NULL DEFAULT '[]',
                created_at VARCHAR(64) NOT NULL DEFAULT '',
                updated_at VARCHAR(64) NOT NULL DEFAULT ''
            )
            """
        )
        conn.execute(
            "INSERT INTO students (student_id, nickname, stars, streak, best_streak) VALUES (?, ?, ?, ?, ?)",
            ("legacy_user_1", "Eski Kaşif", 120, 3, 4),
        )
        conn.commit()
    finally:
        conn.close()

    # Run DatabaseManager.init_db() twice (must migrate cleanly and be idempotent)
    db_url = f"sqlite:///{legacy_db_path.as_posix()}"
    db = DatabaseManager(db_url)
    db.init_db()
    db.init_db()
    db.dispose()

    # Boot full FastAPI app on migrated DB and verify legacy student loads with streak_shields == 1
    app = create_app(
        settings=Settings(AI_PROVIDER="deterministic", PROMPT_VERSION="v1"),
        database_url=db_url,
    )
    client = TestClient(app)
    prof = client.get("/api/v1/student/legacy_user_1/profile").json()
    assert prof["nickname"] == "Eski Kaşif"
    assert prof["stars"] == 120
    assert prof["streak"] == 3
    assert prof["streak_shields"] == 1


# --- 5. Studio TTS Preemption (204), Edge Fallback & Non-Blocking Worker Tests ---


def test_local_gpu_tts_preemption_204_edge_fallback_and_nonblocking_worker(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # 5a. Verify _write_disk_cache does not prune synchronously on every write
    engine = LocalGpuTtsEngine(mode="edge", cache_dir=tmp_path / "tts_disk")
    engine._available = True
    engine._engine_id = "yazgi-cuda"

    prune_calls = 0

    def _fake_prune() -> None:
        nonlocal prune_calls
        prune_calls += 1

    monkeypatch.setattr(engine, "_prune_disk_cache_if_needed", _fake_prune)
    for i in range(5):
        engine._write_disk_cache(f"Test cümle {i}", "ahmet", b"OggS" + b"\x00" * 400)
    assert prune_calls == 0

    # 5b. Verify _worker_loop wakes immediately on dynamic enqueue_prefetch and exits cleanly on shutdown
    engine._tts = object()
    monkeypatch.setattr(engine, "ensure_loaded", lambda: True)
    synthesized_items: list[tuple[str, str]] = []
    synth_done = threading.Event()

    def _fake_synth_internal(
        text: str,
        voice_key: str,
        *,
        is_high_priority: bool,
        utterance_id: int | None = None,
        cancel_event: threading.Event | None = None,
        allow_during_grace: bool = False,
    ) -> tuple[bytes, bool]:
        synthesized_items.append((text, voice_key))
        if "kilometre" in text:
            synth_done.set()
            return b"", False  # Empty audio must NOT increment _prewarmed_count
        return b"OggS" + b"\x02" * 512, False

    monkeypatch.setattr(engine, "_synthesize_internal", _fake_synth_internal)
    engine.start_background_prewarmer([])
    # Startup clips (4 items) should complete cleanly
    deadline = time.monotonic() + 2.0
    while engine._prewarmed_count < 4 and time.monotonic() < deadline:
        time.sleep(0.02)
    assert engine._prewarmed_count == 4

    # Dynamic prefetch must wake the blocked queue immediately and skip counting empty audio
    assert engine.enqueue_prefetch("1.355 km yol", "emel", priority=5) is True
    assert synth_done.wait(timeout=1.5) is True
    time.sleep(0.05)
    assert engine._prewarmed_count == 4
    assert any("1355 kilometre" in t and v == "emel" for t, v in synthesized_items)

    engine.shutdown()
    worker_threads = [t for t in threading.enumerate() if t.name == "yazgi-gpu-prewarmer"]
    for wt in worker_threads:
        wt.join(timeout=1.5)
        assert not wt.is_alive()

    # 5c. Verify FastAPI /api/v1/ai/tts preemption (204), Ahmet<->Emel switch & edge-tts fallback
    app = create_app(
        settings=Settings(AI_PROVIDER="deterministic", PROMPT_VERSION="v1", TTS_ENGINE="edge"),
        database_url=f"sqlite:///{(tmp_path / 'tts_api.db').as_posix()}",
    )
    gpu_tts = app.state.local_gpu_tts
    gpu_tts._available = True
    gpu_tts._engine_id = "yazgi-cuda"
    gpu_tts._media_type = "audio/ogg"

    mode_state = {"behavior": "ok"}
    seen_voices: list[tuple[str, int | None]] = []

    def _mock_synth(
        text: str,
        voice_key: str,
        *,
        utterance_id: int | None = None,
        cancel_event: threading.Event | None = None,
    ) -> tuple[bytes, bool]:
        seen_voices.append((voice_key, utterance_id))
        if mode_state["behavior"] == "cancel":
            raise TtsCancelledError("Superseded by newer click")
        if mode_state["behavior"] == "fail":
            raise RuntimeError("Simulated GPU error")
        return b"OggS" + b"\x03" * 400, False

    monkeypatch.setattr(gpu_tts, "synthesize_audio", _mock_synth)

    class FakeCommunicate:
        def __init__(self, text: str, voice: str, rate: str, pitch: str) -> None:
            self.voice = voice

        async def stream(self):
            yield {"type": "audio", "data": b"ID3" + b"\x04" * 400}

    fake_edge_mod = types.ModuleType("edge_tts")
    fake_edge_mod.Communicate = FakeCommunicate  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "edge_tts", fake_edge_mod)

    client = TestClient(app)

    # Normal Ahmet & Emel requests on local GPU
    r1 = client.post(
        "/api/v1/ai/tts",
        headers={"X-TTS-Utterance-Id": "1"},
        json={"text": "II. Bayezid dönemi.", "rate": 1.0, "voice": "ahmet"},
    )
    assert r1.status_code == 200
    assert r1.headers["X-TTS-Engine"] == "yazgi-cuda"
    assert r1.headers["X-TTS-Voice"] == "yazgi-ahmet"

    r2 = client.post(
        "/api/v1/ai/tts",
        headers={"X-TTS-Utterance-Id": "2"},
        json={"text": "II. Bayezid dönemi.", "rate": 1.0, "voice": "emel"},
    )
    assert r2.status_code == 200
    assert r2.headers["X-TTS-Engine"] == "yazgi-cuda"
    assert r2.headers["X-TTS-Voice"] == "yazgi-emel"

    # Superseded request -> HTTP 204 No Content
    mode_state["behavior"] = "cancel"
    r_cancel = client.post(
        "/api/v1/ai/tts",
        headers={"X-TTS-Utterance-Id": "3"},
        json={"text": "İptal edilecek metin.", "rate": 1.0, "voice": "ahmet"},
    )
    assert r_cancel.status_code == 204

    # GPU failure -> clean fallback to edge-tts
    mode_state["behavior"] = "fail"
    r_fb = client.post(
        "/api/v1/ai/tts",
        headers={"X-TTS-Utterance-Id": "4"},
        json={"text": "Yedek ses motoru testi.", "rate": 0.85, "voice": "emel"},
    )
    assert r_fb.status_code == 200
    assert r_fb.headers["X-TTS-Engine"] == "edge-tts"
    assert r_fb.headers["Content-Type"].startswith("audio/mpeg")
    assert seen_voices[:2] == [("ahmet", 1), ("emel", 2)]
