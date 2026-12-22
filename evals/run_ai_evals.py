"""Operational AI Evaluation Benchmark for KaşifHarita AI (v0.3.0 — Faz 1/2 + Faz 3 LLMOps SLAs).

Simulates:
1. 50 synthetic adaptive student sessions (skilled learners + novices) through the
   GameEngine, BKT mastery tracker, Vygotsky ZPD selector, PromptOps v1/v2 A/B router,
   Semantic Cache, Grounded MEB RAG Socratic explanations, and guardrail suite.
2. All 81 provinces' MEB-grounded micro-stories (v1 & v2) verified for factual grounding.
3. Simulated failing GeminiProvider outage triggering 3-state Circuit Breaker & measuring
   deterministic fallback switch latency (SLA < 50 ms).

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
from app.ai.llmops import (  # noqa: E402
    CircuitBreaker,
    LLMOpsManager,
    SemanticPromptCache,
    TokenBudgetAndRateLimiter,
)
from app.ai.prompt_registry import PromptABRouter  # noqa: E402
from app.ai.providers import (  # noqa: E402
    DeterministicPedagogicalProvider,
    GeminiProvider,
)
from app.ai.rag import GroundedMEBRetriever  # noqa: E402
from app.ai.telemetry import TelemetryManager  # noqa: E402
from app.services.data_loader import ProvinceRepository  # noqa: E402
from app.services.game_engine import GameEngine  # noqa: E402

# Phase 1/2 SLA Thresholds
TARGET_GUARDRAIL_PASS_RATE = 1.00
TARGET_HINT_ANTISPOILER_RATE = 1.00
TARGET_DISTRACTOR_UNIQUENESS_RATE = 1.00
TARGET_BKT_CONVERGENCE_DELTA = 0.25
TARGET_MAX_AVG_LATENCY_MS = 25.0

# Faz 3 LLMOps & RAG SLA Thresholds (docs/ROADMAP.md)
TARGET_RAG_GROUNDING_RATE = 0.98
TARGET_SEMANTIC_CACHE_HIT_RATE = 0.40
TARGET_CIRCUIT_FALLBACK_MAX_MS = 50.0

NUM_SESSIONS = 50
QUESTIONS_PER_SESSION = 10


def _benchmark_circuit_breaker_fallback(
    repo: ProvinceRepository,
    neighbors_path: Path,
) -> dict[str, object]:
    """Simulate upstream Gemini outage and measure circuit-breaker instant fallback latency."""
    cb = CircuitBreaker(failure_threshold=3, reset_timeout_seconds=60.0)
    llmops = LLMOpsManager(
        prompt_router=PromptABRouter(mode="v2"),
        cache=SemanticPromptCache(),
        circuit_breaker=cb,
        budget_limiter=TokenBudgetAndRateLimiter(),
        rag_retriever=GroundedMEBRetriever(repo, neighbors_path=neighbors_path),
    )
    failing_provider = GeminiProvider(
        api_key="simulated-eval-key",
        model="gemini-2.5-flash",
        llmops=llmops,
    )

    def _raise_outage(*args, **kwargs):
        raise TimeoutError("simulated upstream timeout")

    failing_provider._call_gemini_json = _raise_outage  # type: ignore[method-assign]

    ankara = repo.get_province(6)
    assert ankara is not None
    ctx = llmops.rag_retriever.retrieve_province_context(6, top_k=4)

    # First 3 failures trip the circuit CLOSED -> OPEN
    for _ in range(3):
        res = failing_provider.generate_micro_story(
            province=ankara, context=ctx, prompt_version="v2"
        )
        assert res.fallback_used is True
        assert res.provider == "deterministic"

    assert cb.state == "OPEN"

    # Measure 20 consecutive instant circuit-OPEN fallback switches
    open_fallback_latencies_ms: list[float] = []
    for _ in range(20):
        t0 = time.perf_counter()
        res = failing_provider.generate_micro_story(
            province=ankara, context=ctx, prompt_version="v2"
        )
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        assert res.fallback_used is True
        assert res.fallback_reason == "circuit_open"
        assert res.provider == "deterministic"
        assert res.guardrail_result.passed is True
        open_fallback_latencies_ms.append(elapsed_ms)

    return {
        "circuit_state": cb.state,
        "avg_fallback_ms": statistics.mean(open_fallback_latencies_ms),
        "max_fallback_ms": max(open_fallback_latencies_ms),
    }


def run_benchmark() -> int:
    data_path = REPO_ROOT / "data" / "provinces_tr.json"
    neighbors_path = REPO_ROOT / "data" / "turkey_neighbors.json"

    repo = ProvinceRepository(data_path=data_path)
    repo.load()

    telemetry = TelemetryManager(max_recent=20)
    llmops = LLMOpsManager(
        prompt_router=PromptABRouter(mode="ab_test", available_versions=("v1", "v2")),
        cache=SemanticPromptCache(max_entries=1024, ttl_seconds=900),
        circuit_breaker=CircuitBreaker(failure_threshold=3, reset_timeout_seconds=60.0),
        budget_limiter=TokenBudgetAndRateLimiter(
            daily_token_budget=100000, rate_limit_per_min=1000
        ),
        rag_retriever=GroundedMEBRetriever(
            repo, neighbors_path=neighbors_path, min_score=0.65
        ),
    )
    provider = DeterministicPedagogicalProvider()
    engine = GameEngine(
        repository=repo,
        ai_provider=provider,
        telemetry=telemetry,
        prompt_version="v1",
        seed=2026,
        llmops=llmops,
    )

    sim_rng = random.Random(2026)

    total_questions = 0
    guardrail_passed_questions = 0
    unique_distractor_questions = 0

    total_hints = 0
    antispoiler_passed_hints = 0

    grounded_items_checked = 0
    grounded_items_passed = 0

    latencies_ms: list[float] = []
    skilled_final_masteries: list[float] = []
    novice_final_masteries: list[float] = []

    # 1. Phase 1/2 + Faz 3 Gameplay, A/B PromptOps, Semantic Cache & Socratic Grounding loop
    for session_idx in range(NUM_SESSIONS):
        student_id = f"eval_student_{session_idx:02d}"
        is_skilled = session_idx < (NUM_SESSIONS // 2)
        correct_prob = 0.88 if is_skilled else 0.22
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

            # Question guardrail verification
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

            # Distractor uniqueness verification
            opt_texts = [o.text.strip().casefold() for o in question.options]
            if len(opt_texts) == 4 and len(set(opt_texts)) == 4:
                unique_distractor_questions += 1

            # Tiered hint anti-spoiler check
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

            # Simulate student answer + check contextual Socratic explanation grounding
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

            ans_resp = engine.submit_answer(
                student_id=student_id,
                question_id=question.question_id,
                selected_option_id=selected,
            )
            grounded_items_checked += 1
            if ans_resp.grounding_score >= 0.65 and bool(ans_resp.socratic_explanation):
                grounded_items_passed += 1

        profile = engine.get_profile(student_id)
        final_region_mastery = profile.region_mastery[focus_region]
        if is_skilled:
            skilled_final_masteries.append(final_region_mastery)
        else:
            novice_final_masteries.append(final_region_mastery)

    # 2. Faz 3 Grounded Micro-Story Evaluation across ALL 81 provinces (v1 & v2 + warm cache repeats)
    micro_stories_evaluated = 0
    for prov in repo.provinces:
        for ver in ("v1", "v2"):
            story = engine.generate_micro_story(
                student_id=f"story_eval_{prov.plate:02d}",
                plate=prov.plate,
                prompt_version=ver,
            )
            micro_stories_evaluated += 1
            grounded_items_checked += 1
            if story.grounding_passed and story.guardrail_passed:
                grounded_items_passed += 1

    # Simulate realistic repeated classroom micro-story visits across 25 popular provinces (2 students)
    for repeat_round in range(2):
        for repeat_plate in (
            1, 6, 7, 10, 14, 16, 17, 20, 21, 25, 26, 27, 31, 33, 34, 35, 38, 42, 48, 50, 53, 55, 61, 63, 65
        ):
            for ver in ("v1", "v2"):
                cached_story = engine.generate_micro_story(
                    student_id=f"story_repeat_student_{repeat_round}",
                    plate=repeat_plate,
                    prompt_version=ver,
                )
                assert cached_story.cache_hit is True

    # 3. Faz 3 Circuit Breaker Fallback Benchmark (< 50 ms SLA)
    cb_bench = _benchmark_circuit_breaker_fallback(repo, neighbors_path)

    # Aggregate metrics
    guardrail_pass_rate = guardrail_passed_questions / total_questions
    hint_antispoiler_rate = antispoiler_passed_hints / total_hints
    distractor_uniqueness_rate = unique_distractor_questions / total_questions
    skilled_mean = statistics.mean(skilled_final_masteries)
    novice_mean = statistics.mean(novice_final_masteries)
    bkt_convergence_delta = skilled_mean - novice_mean
    avg_latency_ms = statistics.mean(latencies_ms)

    rag_factual_grounding_rate = grounded_items_passed / grounded_items_checked
    cache_status = llmops.cache.get_status()
    semantic_cache_hit_rate = float(cache_status["hit_rate"])
    circuit_breaker_fallback_ms = float(cb_bench["avg_fallback_ms"])

    ab_status = llmops.prompt_router.get_status()
    v1_stats = ab_status["variants"]["v1"]
    v2_stats = ab_status["variants"]["v2"]
    prompt_ab_both_versions_active = (
        v1_stats["calls"] > 0
        and v2_stats["calls"] > 0
        and v1_stats["guardrail_pass_rate"] == 1.0
        and v2_stats["guardrail_pass_rate"] == 1.0
    )

    sla_checks = {
        "guardrail_pass_rate": guardrail_pass_rate >= TARGET_GUARDRAIL_PASS_RATE,
        "hint_antispoiler_rate": hint_antispoiler_rate >= TARGET_HINT_ANTISPOILER_RATE,
        "distractor_uniqueness_rate": (
            distractor_uniqueness_rate >= TARGET_DISTRACTOR_UNIQUENESS_RATE
        ),
        "bkt_convergence_delta": bkt_convergence_delta >= TARGET_BKT_CONVERGENCE_DELTA,
        "avg_latency_ms": avg_latency_ms <= TARGET_MAX_AVG_LATENCY_MS,
        "rag_factual_grounding_rate": (
            rag_factual_grounding_rate >= TARGET_RAG_GROUNDING_RATE
        ),
        "semantic_cache_hit_rate": (
            semantic_cache_hit_rate >= TARGET_SEMANTIC_CACHE_HIT_RATE
        ),
        "circuit_breaker_fallback_ms": (
            circuit_breaker_fallback_ms < TARGET_CIRCUIT_FALLBACK_MAX_MS
        ),
        "prompt_ab_both_versions_active": prompt_ab_both_versions_active is True,
    }
    all_passed = all(sla_checks.values())

    report = {
        "version": "0.3.0",
        "sessions_evaluated": NUM_SESSIONS,
        "questions_evaluated": total_questions,
        "hints_evaluated": total_hints,
        "micro_stories_evaluated": micro_stories_evaluated,
        "grounded_items_evaluated": grounded_items_checked,
        "metrics": {
            "guardrail_pass_rate": round(guardrail_pass_rate, 4),
            "hint_antispoiler_pass_rate": round(hint_antispoiler_rate, 4),
            "distractor_uniqueness_rate": round(distractor_uniqueness_rate, 4),
            "bkt_skilled_mean_mastery": round(skilled_mean, 4),
            "bkt_novice_mean_mastery": round(novice_mean, 4),
            "bkt_convergence_delta": round(bkt_convergence_delta, 4),
            "avg_generation_latency_ms": round(avg_latency_ms, 3),
            "rag_factual_grounding_rate": round(rag_factual_grounding_rate, 4),
            "semantic_cache_hit_rate": round(semantic_cache_hit_rate, 4),
            "semantic_cache_tokens_saved": cache_status["estimated_tokens_saved"],
            "circuit_breaker_fallback_ms": round(circuit_breaker_fallback_ms, 3),
            "circuit_breaker_max_fallback_ms": round(
                float(cb_bench["max_fallback_ms"]), 3
            ),
            "prompt_ab_v1_calls": v1_stats["calls"],
            "prompt_ab_v2_calls": v2_stats["calls"],
            "prompt_ab_v1_guardrail_pass_rate": v1_stats["guardrail_pass_rate"],
            "prompt_ab_v2_guardrail_pass_rate": v2_stats["guardrail_pass_rate"],
            "prompt_ab_both_versions_active": prompt_ab_both_versions_active,
        },
        "sla_checks": sla_checks,
        "status": "PASS" if all_passed else "FAIL",
    }

    print("=" * 72)
    print("  KaşifHarita AI (v0.3.0) — Operational AI & LLMOps Evaluation Report")
    print("=" * 72)
    print(json.dumps(report, indent=2, ensure_ascii=False))
    print("=" * 72)

    return 0 if all_passed else 1


if __name__ == "__main__":
    sys.exit(run_benchmark())
