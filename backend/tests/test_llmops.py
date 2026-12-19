"""Tests for Faz 3 LLMOps Resilience: Semantic Cache, Circuit Breaker, Budget/Rate Limiter & PromptOps A/B."""

from __future__ import annotations

import time

import pytest

from app.ai.llmops import (
    CircuitBreaker,
    LLMOpsManager,
    SemanticPromptCache,
    TokenBudgetAndRateLimiter,
)
from app.ai.prompt_registry import PromptABRouter, PromptRegistry
from app.ai.providers import GeminiProvider
from app.ai.rag import GroundedMEBRetriever
from app.services.data_loader import ProvinceRepository


def test_semantic_cache_exact_cosine_ttl_lru_and_clear() -> None:
    now = [1000.0]
    cache = SemanticPromptCache(
        max_entries=2,
        ttl_seconds=60,
        similarity_threshold=0.88,
        clock=lambda: now[0],
    )

    # Cold miss
    val, hit, match_type = cache.get(
        operation="micro_story",
        plate=6,
        mode="story",
        prompt_version="v1",
        semantic_query="Ankara İç Anadolu keşif hikayesi",
    )
    assert hit is False
    assert val is None
    assert match_type is None

    # Populate & verify exact hit
    cache.put(
        operation="micro_story",
        plate=6,
        mode="story",
        prompt_version="v1",
        value={"story": "Ankara hikayesi"},
        semantic_query="Ankara İç Anadolu keşif hikayesi",
        estimated_tokens=200,
    )
    val2, hit2, match2 = cache.get(
        operation="micro_story",
        plate=6,
        mode="story",
        prompt_version="v1",
        semantic_query="Ankara İç Anadolu keşif hikayesi",
    )
    assert hit2 is True
    assert match2 == "exact"
    assert val2 == {"story": "Ankara hikayesi"}

    # Semantic cosine similarity hit (different variant_key, very close Turkish wording in same bucket!)
    val3, hit3, match3 = cache.get(
        operation="micro_story",
        plate=6,
        mode="story",
        prompt_version="v1",
        variant_key="alt_query",
        semantic_query="Ankara İç Anadolu keşif hikayesi!",
    )
    assert hit3 is True
    assert match3 is not None and match3.startswith("semantic:")
    assert val3 == {"story": "Ankara hikayesi"}

    # LRU eviction when exceeding max_entries=2
    cache.put(
        operation="micro_story",
        plate=34,
        mode="story",
        prompt_version="v1",
        value={"story": "İstanbul"},
        semantic_query="İstanbul Marmara hikayesi",
    )
    cache.put(
        operation="micro_story",
        plate=35,
        mode="story",
        prompt_version="v1",
        value={"story": "İzmir"},
        semantic_query="İzmir Ege hikayesi",
    )
    status = cache.get_status()
    assert status["entries"] == 2
    assert status["hits"] == 2
    assert status["misses"] == 1
    assert status["estimated_tokens_saved"] == 400

    # TTL expiration after advancing clock past 60s
    now[0] += 65.0
    _, hit_expired, _ = cache.get(
        operation="micro_story",
        plate=35,
        mode="story",
        prompt_version="v1",
    )
    assert hit_expired is False
    assert cache.get_status()["entries"] == 0

    # Re-populate and test clear()
    cache.put(
        operation="hint_gen",
        plate=1,
        mode="tier_1",
        prompt_version="v2",
        value="ipucu",
    )
    cleared = cache.clear()
    assert cleared == 1
    assert cache.get_status()["entries"] == 0


def test_circuit_breaker_state_transitions_and_sub_50ms_gemini_fallback(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    now = [100.0]
    cb = CircuitBreaker(
        failure_threshold=3,
        reset_timeout_seconds=30.0,
        clock=lambda: now[0],
    )
    assert cb.state == "CLOSED"
    assert cb.allow_request() is True

    # 3 consecutive failures trip CLOSED -> OPEN
    cb.record_failure()
    cb.record_failure()
    assert cb.state == "CLOSED"
    cb.record_failure()
    assert cb.state == "OPEN"
    assert cb.allow_request() is False

    # Advance time past reset_timeout_seconds -> HALF_OPEN
    now[0] += 31.0
    assert cb.state == "HALF_OPEN"
    assert cb.allow_request() is True

    # Probe failure re-opens circuit
    cb.record_failure()
    assert cb.state == "OPEN"
    assert cb.allow_request() is False

    # Advance again -> HALF_OPEN -> probe success -> CLOSED
    now[0] += 31.0
    assert cb.allow_request() is True
    cb.record_success()
    assert cb.state == "CLOSED"

    # End-to-end GeminiProvider circuit breaker test: after 3 failures, 4th call bypasses HTTP in < 50 ms!
    repo = ProvinceRepository()
    repo.load()
    ankara = repo.get_province(6)
    assert ankara is not None

    llmops = LLMOpsManager(
        prompt_router=PromptABRouter(mode="v2"),
        cache=SemanticPromptCache(),
        circuit_breaker=CircuitBreaker(failure_threshold=3, reset_timeout_seconds=60.0),
        budget_limiter=TokenBudgetAndRateLimiter(),
        rag_retriever=GroundedMEBRetriever(repo),
    )
    provider = GeminiProvider(
        api_key="fake-live-key",
        model="gemini-2.5-flash",
        llmops=llmops,
    )

    upstream_calls = [0]

    def _failing_llm(*args, **kwargs):
        upstream_calls[0] += 1
        raise TimeoutError("simulated upstream outage")

    monkeypatch.setattr(provider, "_call_gemini_json", _failing_llm)
    ctx = llmops.rag_retriever.retrieve_province_context(6)

    for _ in range(3):
        res = provider.generate_micro_story(province=ankara, context=ctx, prompt_version="v2")
        assert res.fallback_used is True
        assert res.provider == "deterministic"
        assert res.guardrail_result.passed is True

    assert upstream_calls[0] == 3
    assert llmops.circuit_breaker.state == "OPEN"

    # 4th call MUST NOT hit upstream HTTP at all and MUST fall back in < 50 ms!
    t0 = time.perf_counter()
    res_open = provider.generate_micro_story(province=ankara, context=ctx, prompt_version="v2")
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    assert upstream_calls[0] == 3  # Zero upstream call when circuit is OPEN!
    assert res_open.fallback_used is True
    assert res_open.fallback_reason == "circuit_open"
    assert res_open.provider == "deterministic"
    assert elapsed_ms < 50.0


def test_token_budget_and_rate_limiter_graceful_fallback_and_cost_estimation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    now = [500.0]
    day = ["2026-05-01"]
    limiter = TokenBudgetAndRateLimiter(
        daily_token_budget=100,
        rate_limit_per_min=2,
        clock=lambda: now[0],
        date_provider=lambda: day[0],
    )

    # First 2 requests within 60s pass, 3rd triggers graceful rate limit signal
    assert limiter.check_and_consume("stu_1") == (True, None)
    assert limiter.check_and_consume("stu_1") == (True, None)
    ok, reason = limiter.check_and_consume("stu_1")
    assert ok is False
    assert reason == "student_rate_limit_exceeded"

    # After 61s sliding window expires -> allowed again
    now[0] += 61.0
    assert limiter.check_and_consume("stu_1") == (True, None)

    # Record usage exceeding daily_token_budget=100 -> budget fallback triggers
    limiter.record_usage(prompt_tokens=60, completion_tokens=50)
    ok_budget, budget_reason = limiter.check_and_consume("stu_2")
    assert ok_budget is False
    assert budget_reason == "daily_token_budget_exceeded"
    status = limiter.get_status()
    assert status["daily_tokens_used"] == 110
    assert status["remaining_tokens"] == 0
    assert status["estimated_cost_usd"] > 0.0

    # Date rollover resets daily budget cleanly
    day[0] = "2026-05-02"
    assert limiter.check_and_consume("stu_2") == (True, None)
    assert limiter.get_status()["daily_tokens_used"] == 0

    # Verify GeminiProvider degrades gracefully to deterministic fallback on rate limit (no HTTP 429)
    repo = ProvinceRepository()
    repo.load()
    izmir = repo.get_province(35)
    assert izmir is not None
    tight_limiter = TokenBudgetAndRateLimiter(daily_token_budget=10, rate_limit_per_min=1)
    tight_limiter.record_usage(prompt_tokens=15, completion_tokens=5)
    llmops = LLMOpsManager(
        prompt_router=PromptABRouter(mode="v2"),
        cache=SemanticPromptCache(),
        circuit_breaker=CircuitBreaker(),
        budget_limiter=tight_limiter,
        rag_retriever=GroundedMEBRetriever(repo),
    )
    provider = GeminiProvider(api_key="fake-key", llmops=llmops)
    monkeypatch.setattr(
        provider,
        "_call_gemini_json",
        lambda *a, **kw: pytest.fail("Should not call Gemini when daily budget is exhausted"),
    )
    ctx = llmops.rag_retriever.retrieve_province_context(35)
    res = provider.generate_micro_story(province=izmir, context=ctx, prompt_version="v2")
    assert res.fallback_used is True
    assert res.fallback_reason == "daily_token_budget_exceeded"
    assert res.provider == "deterministic"


def test_prompt_registry_v1_v2_templates_and_ab_router_split_and_metrics() -> None:
    registry = PromptRegistry()
    versions = registry.list_versions()
    assert versions == ["v1", "v2"]

    for ver in ("v1", "v2"):
        for tpl_name in ("question_gen", "hint_gen", "story_gen", "socratic_feedback"):
            tpl = registry.get(tpl_name, version=ver)
            assert tpl.version == ver
            assert tpl.name == tpl_name
            assert tpl.system_persona.strip()
            assert len(tpl.pedagogical_rules) >= 3

    router = PromptABRouter(mode="ab_test", available_versions=("v1", "v2"))
    counts = {"v1": 0, "v2": 0}
    for i in range(200):
        v = router.select_version(f"student_{i:03d}")
        counts[v] += 1
        # Same student_id must deterministically map to the exact same version
        assert router.select_version(f"student_{i:03d}") == v

    # Balanced ~50/50 split across 200 students (within generous 35%-65% bounds)
    assert 70 <= counts["v1"] <= 130
    assert 70 <= counts["v2"] <= 130

    # Explicit override always respected
    assert router.select_version("any_student", requested_version="v2") == "v2"
    assert router.select_version("any_student", requested_version="v1") == "v1"

    # Mode switching
    router.set_mode("v2")
    assert all(router.select_version(f"s_{i}") == "v2" for i in range(20))
    router.set_mode("v1")
    assert all(router.select_version(f"s_{i}") == "v1" for i in range(20))

    # Per-variant call & student accuracy tracking
    router.record_call("v1", latency_ms=2.0, guardrail_passed=True, grounding_score=0.95)
    router.record_answer("v1", is_correct=True)
    router.record_answer("v1", is_correct=False)
    router.record_call("v2", latency_ms=3.0, guardrail_passed=True, grounding_score=0.98)
    router.record_answer("v2", is_correct=True)
    router.record_answer("v2", is_correct=True)

    status = router.get_status()
    assert status["variants"]["v1"]["calls"] == 1
    assert status["variants"]["v1"]["student_accuracy"] == 0.5
    assert status["variants"]["v2"]["calls"] == 1
    assert status["variants"]["v2"]["student_accuracy"] == 1.0
    assert status["variants"]["v2"]["avg_grounding_score"] == 0.98
