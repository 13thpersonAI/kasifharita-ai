"""LLMOps Resilience Layer: Semantic Cache, 3-State Circuit Breaker, Token Budget & Rate Limiter (Faz 3)."""

from __future__ import annotations

import math
import re
import threading
import time
from collections import OrderedDict, deque
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Literal, Optional

from app.ai.guardrails import turkish_lower
from app.ai.prompt_registry import PromptABRouter
from app.ai.rag import GroundedMEBRetriever
from app.models.schemas import (
    BudgetAndRateLimitStatus,
    CircuitBreakerStatus,
    LLMOpsStatusResponse,
    PromptABStatus,
    PromptVariantStats,
    RAGGroundingStatus,
    SemanticCacheStatus,
)

_TOKEN_RE = re.compile(r"[0-9a-zçğıöşü]+")

# Gemini 2.5 Flash reference pricing (USD per 1M tokens)
GEMINI_INPUT_USD_PER_1M = 0.15
GEMINI_OUTPUT_USD_PER_1M = 0.60


def _build_turkish_semantic_vector(text: str) -> dict[str, float]:
    """Build lightweight L2-normalized Turkish word + character-trigram vector (zero external deps)."""
    norm = turkish_lower(text or "")
    words = _TOKEN_RE.findall(norm)
    if not words:
        return {}

    counts: dict[str, float] = {}
    for w in words:
        key = f"w:{w}"
        counts[key] = counts.get(key, 0.0) + 1.5
        padded = f"^{w}$"
        if len(padded) >= 3:
            for i in range(len(padded) - 2):
                tri = f"t:{padded[i : i + 3]}"
                counts[tri] = counts.get(tri, 0.0) + 0.5

    norm_sq = sum(v * v for v in counts.values())
    if norm_sq <= 0.0:
        return {}
    inv_norm = 1.0 / math.sqrt(norm_sq)
    return {k: v * inv_norm for k, v in counts.items()}


def _cosine_similarity(vec_a: dict[str, float], vec_b: dict[str, float]) -> float:
    """Compute cosine similarity between two pre-normalized sparse vectors."""
    if not vec_a or not vec_b:
        return 0.0
    if len(vec_a) > len(vec_b):
        vec_a, vec_b = vec_b, vec_a
    return sum(val * vec_b.get(key, 0.0) for key, val in vec_a.items())


@dataclass
class _CacheEntry:
    """Internal entry stored in SemanticPromptCache."""

    key: str
    bucket: tuple[str, int, str]
    semantic_text: str
    vector: dict[str, float]
    value: Any
    expires_at: float
    estimated_tokens: int


class SemanticPromptCache:
    """Thread-safe LRU + TTL cache with exact key & Turkish word/trigram cosine similarity lookup."""

    def __init__(
        self,
        *,
        max_entries: int = 1024,
        ttl_seconds: int = 900,
        similarity_threshold: float = 0.88,
        clock: Any = time.monotonic,
    ) -> None:
        self._lock = threading.Lock()
        self._max_entries = max(1, int(max_entries))
        self._ttl_seconds = max(1, int(ttl_seconds))
        self._similarity_threshold = float(similarity_threshold)
        self._clock = clock

        self._store: OrderedDict[str, _CacheEntry] = OrderedDict()
        self._hits: int = 0
        self._misses: int = 0
        self._estimated_tokens_saved: int = 0

    @staticmethod
    def make_key(
        operation: str,
        plate: int,
        mode: str,
        prompt_version: str,
        variant_key: str = "",
    ) -> str:
        return f"{operation}|{int(plate)}|{mode}|{prompt_version}|{variant_key}"

    def _purge_expired_locked(self, now: float) -> None:
        expired_keys = [k for k, entry in self._store.items() if entry.expires_at <= now]
        for k in expired_keys:
            self._store.pop(k, None)

    def get(
        self,
        *,
        operation: str,
        plate: int,
        mode: str,
        prompt_version: str,
        variant_key: str = "",
        semantic_query: Optional[str] = None,
    ) -> tuple[Optional[Any], bool, Optional[str]]:
        """Retrieve cached item via exact key or semantic cosine similarity (>= 0.88) within bucket."""
        exact_key = self.make_key(operation, plate, mode, prompt_version, variant_key)
        bucket = (operation, int(plate), mode, prompt_version)
        now = float(self._clock())

        with self._lock:
            self._purge_expired_locked(now)

            entry = self._store.get(exact_key)
            if entry is not None:
                self._store.move_to_end(exact_key)
                self._hits += 1
                self._estimated_tokens_saved += entry.estimated_tokens
                return entry.value, True, "exact"

            if semantic_query and semantic_query.strip():
                query_vec = _build_turkish_semantic_vector(semantic_query)
                if query_vec:
                    best_key: Optional[str] = None
                    best_sim = 0.0
                    for k, cand in self._store.items():
                        if cand.bucket != bucket or not cand.vector:
                            continue
                        sim = _cosine_similarity(query_vec, cand.vector)
                        if sim > best_sim:
                            best_sim = sim
                            best_key = k

                    if best_key is not None and best_sim >= self._similarity_threshold:
                        matched = self._store[best_key]
                        self._store.move_to_end(best_key)
                        self._hits += 1
                        self._estimated_tokens_saved += matched.estimated_tokens
                        return matched.value, True, f"semantic:{best_sim:.3f}"

            self._misses += 1
            return None, False, None

    def put(
        self,
        *,
        operation: str,
        plate: int,
        mode: str,
        prompt_version: str,
        value: Any,
        variant_key: str = "",
        semantic_query: Optional[str] = None,
        estimated_tokens: int = 180,
    ) -> None:
        """Store an item with LRU eviction and TTL expiration."""
        exact_key = self.make_key(operation, plate, mode, prompt_version, variant_key)
        bucket = (operation, int(plate), mode, prompt_version)
        sem_text = (semantic_query or "").strip()
        sem_vec = _build_turkish_semantic_vector(sem_text) if sem_text else {}
        now = float(self._clock())

        with self._lock:
            self._purge_expired_locked(now)
            if exact_key in self._store:
                self._store.move_to_end(exact_key)
            else:
                while len(self._store) >= self._max_entries:
                    self._store.popitem(last=False)

            self._store[exact_key] = _CacheEntry(
                key=exact_key,
                bucket=bucket,
                semantic_text=sem_text,
                vector=sem_vec,
                value=value,
                expires_at=now + self._ttl_seconds,
                estimated_tokens=max(1, int(estimated_tokens)),
            )

    def clear(self) -> int:
        """Evict all cached entries and return how many entries were cleared."""
        with self._lock:
            count = len(self._store)
            self._store.clear()
            return count

    def reset_stats(self) -> None:
        """Reset hit/miss counters along with entries (useful in tests)."""
        with self._lock:
            self._store.clear()
            self._hits = 0
            self._misses = 0
            self._estimated_tokens_saved = 0

    def get_status(self) -> dict[str, Any]:
        """Return thread-safe cache utilization & token savings snapshot."""
        now = float(self._clock())
        with self._lock:
            self._purge_expired_locked(now)
            total = self._hits + self._misses
            hit_rate = round(self._hits / total, 4) if total > 0 else 0.0
            return {
                "hits": self._hits,
                "misses": self._misses,
                "hit_rate": hit_rate,
                "entries": len(self._store),
                "max_entries": self._max_entries,
                "ttl_seconds": self._ttl_seconds,
                "estimated_tokens_saved": self._estimated_tokens_saved,
            }


CircuitState = Literal["CLOSED", "OPEN", "HALF_OPEN"]


class CircuitBreaker:
    """Thread-safe 3-state circuit breaker (CLOSED -> OPEN -> HALF_OPEN -> CLOSED)."""

    def __init__(
        self,
        *,
        failure_threshold: int = 3,
        reset_timeout_seconds: float = 60.0,
        clock: Any = time.monotonic,
    ) -> None:
        self._lock = threading.Lock()
        self._failure_threshold = max(1, int(failure_threshold))
        self._reset_timeout_seconds = max(0.01, float(reset_timeout_seconds))
        self._clock = clock

        self._state: CircuitState = "CLOSED"
        self._half_open_probe_in_flight: bool = False
        self._consecutive_failures: int = 0
        self._total_failures: int = 0
        self._total_trips: int = 0
        self._opened_at: Optional[float] = None

        self._fallback_switches: int = 0
        self._total_fallback_ms: float = 0.0
        self._last_fallback_ms: float = 0.0

    def _maybe_half_open_locked(self) -> None:
        if self._state == "OPEN" and self._opened_at is not None:
            elapsed = float(self._clock()) - self._opened_at
            if elapsed >= self._reset_timeout_seconds:
                self._state = "HALF_OPEN"
                self._half_open_probe_in_flight = False

    @property
    def state(self) -> CircuitState:
        with self._lock:
            self._maybe_half_open_locked()
            return self._state

    def allow_request(self) -> bool:
        """Return True if an upstream LLM request may proceed; False for instant fallback."""
        with self._lock:
            self._maybe_half_open_locked()
            if self._state == "OPEN":
                return False
            if self._state == "HALF_OPEN":
                if self._half_open_probe_in_flight:
                    return False
                self._half_open_probe_in_flight = True
            return True

    def record_success(self) -> None:
        """Close the circuit and reset consecutive failure count after a healthy LLM call."""
        with self._lock:
            self._consecutive_failures = 0
            self._state = "CLOSED"
            self._opened_at = None
            self._half_open_probe_in_flight = False

    def record_failure(self) -> None:
        """Record an upstream transport/timeout failure and trip to OPEN when threshold reached."""
        with self._lock:
            self._total_failures += 1
            self._consecutive_failures += 1
            self._half_open_probe_in_flight = False
            if (
                self._state == "HALF_OPEN"
                or self._consecutive_failures >= self._failure_threshold
            ):
                self._state = "OPEN"
                self._opened_at = float(self._clock())
                self._total_trips += 1

    def record_fallback_switch(self, latency_ms: float) -> None:
        """Track deterministic fallback switch count and latency (SLA < 50 ms)."""
        with self._lock:
            val = round(max(0.0, float(latency_ms)), 3)
            self._fallback_switches += 1
            self._total_fallback_ms += val
            self._last_fallback_ms = val

    def get_status(self) -> dict[str, Any]:
        """Return thread-safe circuit breaker health & fallback latency snapshot."""
        with self._lock:
            self._maybe_half_open_locked()
            avg_fb = (
                round(self._total_fallback_ms / self._fallback_switches, 3)
                if self._fallback_switches > 0
                else 0.0
            )
            return {
                "state": self._state,
                "failure_threshold": self._failure_threshold,
                "reset_timeout_seconds": self._reset_timeout_seconds,
                "consecutive_failures": self._consecutive_failures,
                "failure_count": self._consecutive_failures,
                "total_failures": self._total_failures,
                "total_trips": self._total_trips,
                "fallback_switches": self._fallback_switches,
                "avg_fallback_ms": avg_fb,
                "avg_fallback_latency_ms": avg_fb,
                "last_fallback_ms": self._last_fallback_ms,
            }


class TokenBudgetAndRateLimiter:
    """Thread-safe daily token budget, Gemini 2.5 Flash cost estimator & per-student rate limiter."""

    def __init__(
        self,
        *,
        daily_token_budget: int = 100000,
        rate_limit_per_min: int = 60,
        clock: Any = time.monotonic,
        date_provider: Any = None,
    ) -> None:
        self._lock = threading.Lock()
        self._daily_token_budget = max(1, int(daily_token_budget))
        self._rate_limit_per_min = max(1, int(rate_limit_per_min))
        self._clock = clock
        self._date_provider = date_provider or (
            lambda: datetime.now(timezone.utc).date().isoformat()
        )

        self._budget_date: str = str(self._date_provider())
        self._daily_tokens_used: int = 0
        self._prompt_tokens_total: int = 0
        self._completion_tokens_total: int = 0
        self._estimated_cost_usd: float = 0.0
        self._rate_limited_count: int = 0
        self._budget_fallback_count: int = 0
        self._student_windows: dict[str, deque[float]] = {}

    @staticmethod
    def estimate_tokens(text: str) -> int:
        """Estimate token count (~4 chars/token) with zero external tokenizer dependencies."""
        if not text:
            return 0
        return max(1, len(text) // 4)

    @staticmethod
    def estimate_cost_usd(prompt_tokens: int, completion_tokens: int) -> float:
        """Compute estimated Gemini 2.5 Flash USD cost ($0.15/1M input, $0.60/1M output)."""
        input_cost = (max(0, prompt_tokens) / 1_000_000.0) * GEMINI_INPUT_USD_PER_1M
        output_cost = (max(0, completion_tokens) / 1_000_000.0) * GEMINI_OUTPUT_USD_PER_1M
        return input_cost + output_cost

    def _rollover_date_locked(self) -> None:
        today = str(self._date_provider())
        if today != self._budget_date:
            self._budget_date = today
            self._daily_tokens_used = 0

    def check_and_consume(self, student_id: str) -> tuple[bool, Optional[str]]:
        """Check daily token budget & per-student 60s sliding window; never raises HTTP 429."""
        now = float(self._clock())
        sid = str(student_id or "default")

        with self._lock:
            self._rollover_date_locked()

            if self._daily_tokens_used >= self._daily_token_budget:
                self._budget_fallback_count += 1
                return False, "daily_token_budget_exceeded"

            window = self._student_windows.setdefault(sid, deque())
            cutoff = now - 60.0
            while window and window[0] <= cutoff:
                window.popleft()

            if len(window) >= self._rate_limit_per_min:
                self._rate_limited_count += 1
                return False, "student_rate_limit_exceeded"

            window.append(now)
            return True, None

    def record_usage(
        self,
        *,
        prompt_tokens: int,
        completion_tokens: int,
        charge_budget: bool = True,
    ) -> None:
        """Record prompt + completion token counts and estimated Gemini 2.5 Flash USD cost."""
        p_tok = max(0, int(prompt_tokens))
        c_tok = max(0, int(completion_tokens))
        cost = self.estimate_cost_usd(p_tok, c_tok)

        with self._lock:
            self._rollover_date_locked()
            self._prompt_tokens_total += p_tok
            self._completion_tokens_total += c_tok
            if charge_budget:
                self._daily_tokens_used += p_tok + c_tok
                self._estimated_cost_usd += cost

    def get_status(self) -> dict[str, Any]:
        """Return thread-safe budget, cost, and rate-limiter snapshot."""
        with self._lock:
            self._rollover_date_locked()
            remaining = max(0, self._daily_token_budget - self._daily_tokens_used)
            utilization = round(
                min(1.0, self._daily_tokens_used / self._daily_token_budget), 4
            )
            return {
                "daily_token_budget": self._daily_token_budget,
                "daily_tokens_used": self._daily_tokens_used,
                "tokens_used_today": self._daily_tokens_used,
                "remaining_tokens": remaining,
                "budget_utilization": utilization,
                "prompt_tokens_total": self._prompt_tokens_total,
                "completion_tokens_total": self._completion_tokens_total,
                "estimated_cost_usd": round(self._estimated_cost_usd, 6),
                "rate_limit_per_min": self._rate_limit_per_min,
                "rate_limited_count": self._rate_limited_count,
                "rate_limited_fallbacks": self._rate_limited_count,
                "budget_fallback_count": self._budget_fallback_count,
                "budget_date": self._budget_date,
            }


class LLMOpsManager:
    """Unified Faz 3 LLMOps facade composing PromptOps, Semantic Cache, Circuit Breaker, Budget & RAG."""

    def __init__(
        self,
        *,
        prompt_router: PromptABRouter,
        cache: SemanticPromptCache,
        circuit_breaker: CircuitBreaker,
        budget_limiter: TokenBudgetAndRateLimiter,
        rag_retriever: GroundedMEBRetriever,
    ) -> None:
        self.prompt_router = prompt_router
        self.cache = cache
        self.circuit_breaker = circuit_breaker
        self.budget_limiter = budget_limiter
        self.rag_retriever = rag_retriever

    def get_status(
        self,
        *,
        active_provider: str = "deterministic",
        version: str = "1.1.0",
    ) -> LLMOpsStatusResponse:
        """Assemble the full LLMOps operational snapshot for GET /api/v1/ai-ops/llmops."""
        ab_raw = self.prompt_router.get_status()
        variants = {
            ver: PromptVariantStats(**stats)
            for ver, stats in ab_raw["variants"].items()
        }
        return LLMOpsStatusResponse(
            version=version,
            active_provider=active_provider,
            prompt_ab=PromptABStatus(
                mode=ab_raw["mode"],
                available_versions=ab_raw["available_versions"],
                variants=variants,
            ),
            semantic_cache=SemanticCacheStatus(**self.cache.get_status()),
            circuit_breaker=CircuitBreakerStatus(**self.circuit_breaker.get_status()),
            budget_and_rate_limit=BudgetAndRateLimitStatus(
                **self.budget_limiter.get_status()
            ),
            rag_grounding=RAGGroundingStatus(**self.rag_retriever.get_metrics()),
        )


def build_quality_report(*args: Any, **kwargs: Any):
    """Build Faz 5 AI quality report (delegates to app.ai.quality.build_quality_report)."""
    from app.ai.quality import build_quality_report as _build_quality_report

    return _build_quality_report(*args, **kwargs)
