"""Operational AI Evaluation Benchmark for KaşifHarita AI.

Simulates 50 synthetic adaptive student sessions (skilled learners + novices)
through the GameEngine, BKT mastery tracker, Vygotsky ZPD selector, and
child-safety/anti-spoiler guardrail suite.

Exits with status code 0 if all Operational AI SLA thresholds pass, else 1.
"""

from __future__ import annotations

import json
import random
import statistics
import sys
import time
from pathlib import Path

# Ensure backend package is importable when executed from repo root
REPO_ROOT = Path(__file__).resolve().parent.parent
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.ai.guardrails import validate_hint, validate_question  # noqa: E402
from app.ai.providers import DeterministicPedagogicalProvider  # noqa: E402
from app.ai.telemetry import TelemetryManager  # noqa: E402
from app.services.data_loader import ProvinceRepository  # noqa: E402
from app.services.game_engine import GameEngine  # noqa: E402

# SLA Thresholds
TARGET_GUARDRAIL_PASS_RATE = 1.00
TARGET_HINT_ANTISPOILER_RATE = 1.00
TARGET_DISTRACTOR_UNIQUENESS_RATE = 1.00
TARGET_BKT_CONVERGENCE_DELTA = 0.25
TARGET_MAX_AVG_LATENCY_MS = 25.0

NUM_SESSIONS = 50
QUESTIONS_PER_SESSION = 10


def run_benchmark() -> int:
    repo = ProvinceRepository(data_path=REPO_ROOT / "data" / "provinces_tr.json")
    repo.load()

    telemetry = TelemetryManager(max_recent=20)
    provider = DeterministicPedagogicalProvider()
    engine = GameEngine(
        repository=repo,
        ai_provider=provider,
        telemetry=telemetry,
        prompt_version="v1",
        seed=2026,
    )

    sim_rng = random.Random(2026)

    total_questions = 0
    guardrail_passed_questions = 0
    unique_distractor_questions = 0

    total_hints = 0
    antispoiler_passed_hints = 0

    latencies_ms: list[float] = []
    skilled_final_masteries: list[float] = []
    novice_final_masteries: list[float] = []

    for session_idx in range(NUM_SESSIONS):
        student_id = f"eval_student_{session_idx:02d}"
        is_skilled = session_idx < (NUM_SESSIONS // 2)
        correct_prob = 0.88 if is_skilled else 0.22
        # Focus each synthetic student on 1 target region so BKT convergence is measurable cleanly
        focus_region = repo.regions[session_idx % len(repo.regions)].id

        for q_step in range(QUESTIONS_PER_SESSION):
            t0 = time.perf_counter()
            question = engine.next_question(
                student_id=student_id,
                mode="adaptive_mix",
                region_id=focus_region,
            )
            gen_ms = (time.perf_counter() - t0) * 1000.0
            latencies_ms.append(gen_ms)
            total_questions += 1

            active = engine._active_questions[question.question_id]
            prov = repo.get_province(question.plate)
            assert prov is not None

            # 1. Question guardrail verification
            q_check = validate_question(
                prompt=question.prompt,
                options=question.options,
                correct_option_id=active.payload.correct_option_id,
                mode=question.mode,
                province_name=prov.name,
                explanation=active.payload.explanation,
                encouragement_correct=active.payload.encouragement_correct,
                encouragement_wrong=active.payload.encouragement_wrong,
            )
            if q_check.passed:
                guardrail_passed_questions += 1

            # 2. Distractor uniqueness verification
            opt_texts = [o.text.strip().casefold() for o in question.options]
            if len(opt_texts) == 4 and len(set(opt_texts)) == 4:
                unique_distractor_questions += 1

            # 3. Tiered hint anti-spoiler check (test a tier on every question)
            tier = (q_step % 3) + 1
            hint_resp = engine.get_hint(
                student_id=student_id,
                question_id=question.question_id,
                tier=tier,
            )
            total_hints += 1
            h_check = validate_hint(
                hint_resp.hint_text, forbidden_province_name=prov.name
            )
            if h_check.passed:
                antispoiler_passed_hints += 1

            # 4. Simulate student answer according to learner skill profile
            answer_correctly = sim_rng.random() < correct_prob
            if answer_correctly:
                selected = active.payload.correct_option_id
            else:
                wrong_ids = [
                    o.id
                    for o in question.options
                    if o.id != active.payload.correct_option_id
                ]
                selected = sim_rng.choice(wrong_ids)

            engine.submit_answer(
                student_id=student_id,
                question_id=question.question_id,
                selected_option_id=selected,
            )

        profile = engine.get_profile(student_id)
        final_region_mastery = profile.region_mastery[focus_region]
        if is_skilled:
            skilled_final_masteries.append(final_region_mastery)
        else:
            novice_final_masteries.append(final_region_mastery)

    guardrail_pass_rate = guardrail_passed_questions / total_questions
    hint_antispoiler_rate = antispoiler_passed_hints / total_hints
    distractor_uniqueness_rate = unique_distractor_questions / total_questions
    skilled_mean = statistics.mean(skilled_final_masteries)
    novice_mean = statistics.mean(novice_final_masteries)
    bkt_convergence_delta = skilled_mean - novice_mean
    avg_latency_ms = statistics.mean(latencies_ms)

    sla_checks = {
        "guardrail_pass_rate": guardrail_pass_rate >= TARGET_GUARDRAIL_PASS_RATE,
        "hint_antispoiler_rate": hint_antispoiler_rate >= TARGET_HINT_ANTISPOILER_RATE,
        "distractor_uniqueness_rate": (
            distractor_uniqueness_rate >= TARGET_DISTRACTOR_UNIQUENESS_RATE
        ),
        "bkt_convergence_delta": bkt_convergence_delta >= TARGET_BKT_CONVERGENCE_DELTA,
        "avg_latency_ms": avg_latency_ms <= TARGET_MAX_AVG_LATENCY_MS,
    }
    all_passed = all(sla_checks.values())

    report = {
        "sessions_evaluated": NUM_SESSIONS,
        "questions_evaluated": total_questions,
        "hints_evaluated": total_hints,
        "metrics": {
            "guardrail_pass_rate": round(guardrail_pass_rate, 4),
            "hint_antispoiler_pass_rate": round(hint_antispoiler_rate, 4),
            "distractor_uniqueness_rate": round(distractor_uniqueness_rate, 4),
            "bkt_skilled_mean_mastery": round(skilled_mean, 4),
            "bkt_novice_mean_mastery": round(novice_mean, 4),
            "bkt_convergence_delta": round(bkt_convergence_delta, 4),
            "avg_generation_latency_ms": round(avg_latency_ms, 3),
        },
        "sla_checks": sla_checks,
        "status": "PASS" if all_passed else "FAIL",
    }

    print("=" * 68)
    print("  KaşifHarita AI — Operational AI Evaluation Benchmark Report")
    print("=" * 68)
    print(json.dumps(report, indent=2, ensure_ascii=False))
    print("=" * 68)

    return 0 if all_passed else 1


if __name__ == "__main__":
    sys.exit(run_benchmark())
