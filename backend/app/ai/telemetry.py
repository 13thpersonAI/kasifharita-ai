"""Operational AI observability & telemetry tracker."""

from __future__ import annotations

import json
import threading
from collections import deque
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional


@dataclass
class TelemetryEvent:
    """Single recorded AI operation event for AIOps observability."""

    timestamp: str
    operation: str
    provider: str
    prompt_version: str
    latency_ms: float
    guardrail_passed: bool
    region_id: Optional[str] = None
    violations: list[str] | None = None
    fallback_reason: Optional[str] = None

    def to_dict(self) -> dict[str, Any]:
        payload = asdict(self)
        if payload["violations"] is None:
            payload["violations"] = []
        return payload


class TelemetryManager:
    """Thread-safe Operational AI metrics store with ring buffer + optional JSONL sink."""

    def __init__(self, max_recent: int = 20, log_path: Optional[str | Path] = None) -> None:
        self._lock = threading.Lock()
        self._max_recent = max_recent
        self._log_path = Path(log_path) if log_path else None
        self._recent_events: deque[TelemetryEvent] = deque(maxlen=max_recent)
        self._total_ai_calls: int = 0
        self._llm_calls: int = 0
        self._fallback_calls: int = 0
        self._guardrail_passed_count: int = 0
        self._guardrail_violations: int = 0
        self._total_latency_ms: float = 0.0

    def record(
        self,
        *,
        operation: str,
        provider: str,
        prompt_version: str,
        latency_ms: float,
        guardrail_passed: bool,
        region_id: Optional[str] = None,
        violations: Optional[list[str]] = None,
        fallback_used: bool = False,
        fallback_reason: Optional[str] = None,
    ) -> TelemetryEvent:
        """Record an AI call and update aggregate observability counters."""
        event = TelemetryEvent(
            timestamp=datetime.now(timezone.utc).isoformat(),
            operation=operation,
            provider=provider,
            prompt_version=prompt_version,
            latency_ms=round(float(latency_ms), 3),
            guardrail_passed=bool(guardrail_passed),
            region_id=region_id,
            violations=list(violations or []),
            fallback_reason=fallback_reason,
        )

        with self._lock:
            self._total_ai_calls += 1
            if provider == "gemini" and not fallback_used:
                self._llm_calls += 1
            else:
                self._fallback_calls += 1

            if guardrail_passed:
                self._guardrail_passed_count += 1
            else:
                self._guardrail_violations += 1

            self._total_latency_ms += float(latency_ms)
            self._recent_events.append(event)

            if self._log_path is not None:
                try:
                    self._log_path.parent.mkdir(parents=True, exist_ok=True)
                    with self._log_path.open("a", encoding="utf-8") as fp:
                        fp.write(json.dumps(event.to_dict(), ensure_ascii=False) + "\n")
                except OSError:
                    # Telemetry logging must never break student gameplay
                    pass

        return event

    def snapshot(self) -> dict[str, Any]:
        """Return a JSON-serializable telemetry summary snapshot."""
        with self._lock:
            total = self._total_ai_calls
            pass_rate = round(self._guardrail_passed_count / total, 4) if total > 0 else 1.0
            avg_latency = round(self._total_latency_ms / total, 3) if total > 0 else 0.0
            return {
                "total_ai_calls": total,
                "llm_calls": self._llm_calls,
                "fallback_calls": self._fallback_calls,
                "guardrail_pass_rate": pass_rate,
                "guardrail_violations": self._guardrail_violations,
                "avg_latency_ms": avg_latency,
                "recent_events": [e.to_dict() for e in reversed(self._recent_events)],
            }

    def reset(self) -> None:
        """Clear all recorded metrics (useful in tests)."""
        with self._lock:
            self._recent_events.clear()
            self._total_ai_calls = 0
            self._llm_calls = 0
            self._fallback_calls = 0
            self._guardrail_passed_count = 0
            self._guardrail_violations = 0
            self._total_latency_ms = 0.0
