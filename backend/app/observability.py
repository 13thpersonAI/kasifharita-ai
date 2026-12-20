"""Production SRE Observability: Structured JSON Logging, Prometheus /metrics & Operational AI SLO/Drift Engine (Faz 6)."""

from __future__ import annotations

import json
import logging
import math
import sys
import threading
import time
from collections import deque
from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any, Literal

from app.models.schemas import (
    HttpMetricsSummary,
    ObservabilityStatusResponse,
    SLOAlertItem,
)

if TYPE_CHECKING:
    from app.ai.llmops import LLMOpsManager
    from app.ai.telemetry import TelemetryManager

SLOStatus = Literal["HEALTHY", "DEGRADED", "CRITICAL"]

_STANDARD_LOG_RECORD_ATTRS = frozenset(
    {
        "args",
        "asctime",
        "created",
        "exc_info",
        "exc_text",
        "filename",
        "funcName",
        "levelname",
        "levelno",
        "lineno",
        "module",
        "msecs",
        "message",
        "msg",
        "name",
        "pathname",
        "process",
        "processName",
        "relativeCreated",
        "stack_info",
        "taskName",
        "thread",
        "threadName",
    }
)

_CIRCUIT_STATE_CODE: dict[str, int] = {
    "CLOSED": 0,
    "HALF_OPEN": 1,
    "OPEN": 2,
}


def _escape_prom_label(value: str) -> str:
    """Escape a Prometheus label value per text exposition format 0.0.4."""
    return str(value).replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


def _compute_percentile(sorted_values: list[float], percentile: float) -> float:
    """Compute exact linear-interpolated percentile from a pre-sorted sample list."""
    n = len(sorted_values)
    if n == 0:
        return 0.0
    if n == 1:
        return round(sorted_values[0], 3)

    rank = (n - 1) * (percentile / 100.0)
    lower_idx = math.floor(rank)
    upper_idx = math.ceil(rank)
    if lower_idx == upper_idx:
        return round(sorted_values[int(rank)], 3)
    weight = rank - lower_idx
    interpolated = sorted_values[lower_idx] + weight * (
        sorted_values[upper_idx] - sorted_values[lower_idx]
    )
    return round(interpolated, 3)


class StructuredJSONFormatter(logging.Formatter):
    """Single-line structured JSON log formatter for Cloud Run / Kubernetes / ELK ingestion."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }

        # Preserve well-known request tracing fields first for readable log ordering
        for field in ("request_id", "method", "path", "status_code", "latency_ms"):
            if hasattr(record, field):
                val = getattr(record, field)
                if val is not None:
                    payload[field] = val

        # Include any additional structured extras passed via logger.*(..., extra={...})
        for key, value in record.__dict__.items():
            if key in _STANDARD_LOG_RECORD_ATTRS or key in payload or key.startswith("_"):
                continue
            payload[key] = value

        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)

        return json.dumps(payload, ensure_ascii=False, default=str)


def configure_logging(level: str = "INFO", json_logs: bool = True) -> logging.Logger:
    """Configure the KaşifHarita application logger cleanly without duplicating handlers."""
    logger = logging.getLogger("kasifharita")
    numeric_level = getattr(logging, str(level or "INFO").upper(), logging.INFO)
    logger.setLevel(numeric_level)
    logger.propagate = False

    formatter: logging.Formatter
    if json_logs:
        formatter = StructuredJSONFormatter()
    else:
        formatter = logging.Formatter(
            "%(asctime)s [%(levelname)s] %(name)s - %(message)s"
        )

    if not logger.handlers:
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(formatter)
        logger.addHandler(handler)
    else:
        for handler in logger.handlers:
            handler.setFormatter(formatter)

    return logger


class ObservabilityRegistry:
    """Thread-safe HTTP Golden Signals, Operational AI SLO/Drift Engine & Prometheus Exporter."""

    def __init__(
        self,
        *,
        app_version: str = "1.1.0",
        max_latency_samples: int = 1000,
        clock: Any = time.monotonic,
    ) -> None:
        self._lock = threading.Lock()
        self._app_version = app_version
        self._clock = clock
        self._started_at: float = float(clock())

        self._total_requests: int = 0
        self._error_requests: int = 0  # HTTP 5xx server errors
        self._client_error_requests: int = 0  # HTTP 4xx client errors tracked separately
        self._requests_by_route: dict[tuple[str, str, int], int] = {}
        self._latencies_ms: deque[float] = deque(maxlen=max(1, int(max_latency_samples)))
        self._total_latency_ms: float = 0.0

    @property
    def started_at(self) -> float:
        return self._started_at

    @property
    def uptime_seconds(self) -> float:
        return round(max(0.0, float(self._clock()) - self._started_at), 2)

    @property
    def client_error_requests(self) -> int:
        with self._lock:
            return self._client_error_requests

    def record_request(
        self,
        *,
        method: str,
        path: str,
        status_code: int,
        latency_ms: float,
    ) -> None:
        """Record a completed HTTP request with thread-safe counter & latency updates."""
        clean_latency = round(max(0.0, float(latency_ms)), 3)
        status = int(status_code)
        route_key = (str(method).upper(), str(path), status)

        with self._lock:
            self._total_requests += 1
            if status >= 500:
                self._error_requests += 1
            elif status >= 400:
                self._client_error_requests += 1

            self._requests_by_route[route_key] = (
                self._requests_by_route.get(route_key, 0) + 1
            )
            self._latencies_ms.append(clean_latency)
            self._total_latency_ms += clean_latency

    def get_http_metrics(self) -> HttpMetricsSummary:
        """Compute Golden Signals snapshot with exact P50/P95/P99 latency percentiles."""
        with self._lock:
            total = self._total_requests
            errors = self._error_requests
            samples = sorted(self._latencies_ms)
            total_lat = self._total_latency_ms

        error_rate = round(errors / total, 4) if total > 0 else 0.0
        avg_ms = round(total_lat / total, 3) if total > 0 else 0.0
        p50_ms = _compute_percentile(samples, 50.0)
        p95_ms = _compute_percentile(samples, 95.0)
        p99_ms = _compute_percentile(samples, 99.0)

        return HttpMetricsSummary(
            total_requests=total,
            error_count=errors,
            error_rate=error_rate,
            avg_latency_ms=avg_ms,
            p50_ms=p50_ms,
            p95_ms=p95_ms,
            p99_ms=p99_ms,
        )

    def evaluate_slo_alerts(
        self,
        telemetry: TelemetryManager,
        llmops: LLMOpsManager,
    ) -> tuple[SLOStatus, list[SLOAlertItem]]:
        """Evaluate 5 Operational AI SLO & drift rules and compute overall SLO health."""
        http_metrics = self.get_http_metrics()
        tel = telemetry.snapshot()
        cb = llmops.circuit_breaker.get_status()
        budget = llmops.budget_limiter.get_status()
        rag = llmops.rag_retriever.get_metrics()

        alerts: list[SLOAlertItem] = []

        # 1. high_p95_latency: P95 > 2000 ms -> CRITICAL, > 500 ms -> WARN, else OK
        p95 = http_metrics.p95_ms
        if p95 > 2000.0:
            lat_status: Literal["OK", "WARN", "CRITICAL"] = "CRITICAL"
            lat_msg = f"P95 HTTP gecikmesi {p95:.1f} ms ile 2000 ms kritik eşiğini aştı."
        elif p95 > 500.0:
            lat_status = "WARN"
            lat_msg = f"P95 HTTP gecikmesi {p95:.1f} ms ile 500 ms uyarı eşiğini aştı."
        else:
            lat_status = "OK"
            lat_msg = f"P95 HTTP gecikmesi {p95:.1f} ms ile hedef SLO içinde."
        alerts.append(
            SLOAlertItem(
                id="high_p95_latency",
                name="HTTP P95 Gecikme SLO",
                status=lat_status,
                current_value=f"{p95:.1f} ms",
                threshold="WARN > 500 ms | CRIT > 2000 ms",
                message=lat_msg,
            )
        )

        # 2. guardrail_violation_rate: pass_rate < 0.99 (when calls > 0) -> CRITICAL, else OK
        ai_calls = int(tel.get("total_ai_calls", 0))
        pass_rate = float(tel.get("guardrail_pass_rate", 1.0))
        violations = int(tel.get("guardrail_violations", 0))
        if ai_calls > 0 and pass_rate < 0.99:
            gr_status: Literal["OK", "WARN", "CRITICAL"] = "CRITICAL"
            gr_msg = (
                f"Çocuk güvenliği guardrail başarı oranı %{pass_rate * 100:.2f} "
                f"({violations} ihlal / {ai_calls} çağrı) — %99 SLO altında!"
            )
        else:
            gr_status = "OK"
            gr_msg = (
                f"Guardrail başarı oranı %{pass_rate * 100:.2f} "
                f"({ai_calls} çağrıda {violations} ihlal)."
            )
        alerts.append(
            SLOAlertItem(
                id="guardrail_violation_rate",
                name="Çocuk Güvenliği Guardrail SLO",
                status=gr_status,
                current_value=f"{pass_rate * 100:.2f}%",
                threshold="CRIT < 99.0%",
                message=gr_msg,
            )
        )

        # 3. circuit_breaker_health: OPEN -> CRITICAL, HALF_OPEN -> WARN, CLOSED -> OK
        cb_state = str(cb.get("state", "CLOSED"))
        if cb_state == "OPEN":
            cb_status: Literal["OK", "WARN", "CRITICAL"] = "CRITICAL"
            cb_msg = (
                "Circuit Breaker OPEN durumunda; tüm çağrılar deterministik yedek motora yönlendiriliyor."
            )
        elif cb_state == "HALF_OPEN":
            cb_status = "WARN"
            cb_msg = "Circuit Breaker HALF_OPEN durumunda; LLM iyileşme testi yapılıyor."
        else:
            cb_status = "OK"
            cb_msg = "Circuit Breaker CLOSED; AI sağlayıcı hattı sağlıklı."
        alerts.append(
            SLOAlertItem(
                id="circuit_breaker_health",
                name="Circuit Breaker Dayanıklılık",
                status=cb_status,
                current_value=cb_state,
                threshold="WARN = HALF_OPEN | CRIT = OPEN",
                message=cb_msg,
            )
        )

        # 4. token_budget_utilization: >= 1.0 -> CRITICAL, > 0.85 -> WARN, else OK
        utilization = float(budget.get("budget_utilization", 0.0))
        if utilization >= 1.0:
            bud_status: Literal["OK", "WARN", "CRITICAL"] = "CRITICAL"
            bud_msg = "Günlük token bütçesi %100 doldu; deterministik yedek koruma devrede."
        elif utilization > 0.85:
            bud_status = "WARN"
            bud_msg = (
                f"Günlük token bütçesi %{utilization * 100:.1f} kullanım seviyesine ulaştı."
            )
        else:
            bud_status = "OK"
            bud_msg = f"Günlük token bütçesi kullanımı %{utilization * 100:.1f} ile güvenli."
        alerts.append(
            SLOAlertItem(
                id="token_budget_utilization",
                name="Günlük Token Bütçesi SLO",
                status=bud_status,
                current_value=f"{utilization * 100:.1f}%",
                threshold="WARN > 85% | CRIT >= 100%",
                message=bud_msg,
            )
        )

        # 5. rag_grounding_drift: avg_grounding_score < 0.90 (when verifications > 0) -> WARN, else OK
        verifications = int(rag.get("total_verifications", 0))
        avg_grounding = float(rag.get("avg_grounding_score", 1.0))
        if verifications > 0 and avg_grounding < 0.90:
            rag_status: Literal["OK", "WARN", "CRITICAL"] = "WARN"
            rag_msg = (
                f"RAG MEB doğrulama skoru {avg_grounding:.3f} değerine düştü "
                f"({verifications} doğrulama) — olası model/veri kayması (drift)."
            )
        else:
            rag_status = "OK"
            rag_msg = (
                f"RAG MEB doğrulama skoru {avg_grounding:.3f} ile yüksek sadakat gösteriyor "
                f"({verifications} doğrulama)."
            )
        alerts.append(
            SLOAlertItem(
                id="rag_grounding_drift",
                name="RAG MEB Sadakat & Drift İzleme",
                status=rag_status,
                current_value=f"{avg_grounding:.3f}",
                threshold="WARN < 0.90",
                message=rag_msg,
            )
        )

        if any(a.status == "CRITICAL" for a in alerts):
            overall: SLOStatus = "CRITICAL"
        elif any(a.status == "WARN" for a in alerts):
            overall = "DEGRADED"
        else:
            overall = "HEALTHY"

        return overall, alerts

    def get_observability_status(
        self,
        *,
        telemetry: TelemetryManager,
        llmops: LLMOpsManager,
    ) -> ObservabilityStatusResponse:
        """Assemble full ObservabilityStatusResponse for GET /api/v1/ai-ops/observability."""
        http_metrics = self.get_http_metrics()
        slo_status, alerts = self.evaluate_slo_alerts(telemetry, llmops)
        return ObservabilityStatusResponse(
            version=self._app_version,
            slo_status=slo_status,
            uptime_seconds=self.uptime_seconds,
            prometheus_endpoint="/metrics",
            http_metrics=http_metrics,
            alerts=alerts,
        )

    def render_prometheus_metrics(
        self,
        telemetry: TelemetryManager,
        llmops: LLMOpsManager,
    ) -> str:
        """Render valid Prometheus text exposition format (0.0.4) metrics."""
        http = self.get_http_metrics()
        slo_status, _ = self.evaluate_slo_alerts(telemetry, llmops)
        tel = telemetry.snapshot()
        cache = llmops.cache.get_status()
        cb = llmops.circuit_breaker.get_status()
        budget = llmops.budget_limiter.get_status()
        rag = llmops.rag_retriever.get_metrics()

        with self._lock:
            route_counts = sorted(self._requests_by_route.items())

        cb_code = _CIRCUIT_STATE_CODE.get(str(cb.get("state", "CLOSED")), 0)
        slo_healthy_val = 1 if slo_status == "HEALTHY" else 0
        escaped_version = _escape_prom_label(self._app_version)

        lines: list[str] = [
            "# HELP kasifharita_app_info KaşifHarita AI application build metadata.",
            "# TYPE kasifharita_app_info gauge",
            f'kasifharita_app_info{{version="{escaped_version}"}} 1',
            "",
            "# HELP kasifharita_uptime_seconds Process uptime in seconds.",
            "# TYPE kasifharita_uptime_seconds gauge",
            f"kasifharita_uptime_seconds {self.uptime_seconds}",
            "",
            "# HELP kasifharita_http_requests_total Total HTTP requests processed by FastAPI.",
            "# TYPE kasifharita_http_requests_total counter",
            f"kasifharita_http_requests_total {http.total_requests}",
            "",
            "# HELP kasifharita_http_error_rate Ratio of HTTP 5xx server errors to total requests.",
            "# TYPE kasifharita_http_error_rate gauge",
            f"kasifharita_http_error_rate {http.error_rate}",
            "",
            "# HELP kasifharita_http_latency_p50_ms HTTP request P50 latency in milliseconds.",
            "# TYPE kasifharita_http_latency_p50_ms gauge",
            f"kasifharita_http_latency_p50_ms {http.p50_ms}",
            "",
            "# HELP kasifharita_http_latency_p95_ms HTTP request P95 latency in milliseconds.",
            "# TYPE kasifharita_http_latency_p95_ms gauge",
            f"kasifharita_http_latency_p95_ms {http.p95_ms}",
            "",
            "# HELP kasifharita_http_latency_p99_ms HTTP request P99 latency in milliseconds.",
            "# TYPE kasifharita_http_latency_p99_ms gauge",
            f"kasifharita_http_latency_p99_ms {http.p99_ms}",
            "",
            "# HELP kasifharita_ai_calls_total Total AI inference calls partitioned by provider type.",
            "# TYPE kasifharita_ai_calls_total counter",
            f'kasifharita_ai_calls_total{{provider="llm"}} {int(tel.get("llm_calls", 0))}',
            f'kasifharita_ai_calls_total{{provider="fallback"}} {int(tel.get("fallback_calls", 0))}',
            "",
            "# HELP kasifharita_ai_guardrail_pass_rate Child-safety guardrail pass rate (0.0 to 1.0).",
            "# TYPE kasifharita_ai_guardrail_pass_rate gauge",
            f'kasifharita_ai_guardrail_pass_rate {float(tel.get("guardrail_pass_rate", 1.0))}',
            "",
            "# HELP kasifharita_ai_guardrail_violations_total Total guardrail violations intercepted.",
            "# TYPE kasifharita_ai_guardrail_violations_total counter",
            f'kasifharita_ai_guardrail_violations_total {int(tel.get("guardrail_violations", 0))}',
            "",
            "# HELP kasifharita_ai_cache_hit_rate Semantic prompt cache hit rate (0.0 to 1.0).",
            "# TYPE kasifharita_ai_cache_hit_rate gauge",
            f'kasifharita_ai_cache_hit_rate {float(cache.get("hit_rate", 0.0))}',
            "",
            "# HELP kasifharita_ai_cache_tokens_saved_total Estimated tokens saved via semantic cache.",
            "# TYPE kasifharita_ai_cache_tokens_saved_total counter",
            f'kasifharita_ai_cache_tokens_saved_total {int(cache.get("estimated_tokens_saved", 0))}',
            "",
            "# HELP kasifharita_ai_circuit_breaker_state Circuit breaker state (0=CLOSED, 1=HALF_OPEN, 2=OPEN).",
            "# TYPE kasifharita_ai_circuit_breaker_state gauge",
            f"kasifharita_ai_circuit_breaker_state {cb_code}",
            "",
            "# HELP kasifharita_ai_rag_grounding_score Average MEB RAG grounding verification score (0.0 to 1.0).",
            "# TYPE kasifharita_ai_rag_grounding_score gauge",
            f'kasifharita_ai_rag_grounding_score {float(rag.get("avg_grounding_score", 1.0))}',
            "",
            "# HELP kasifharita_ai_rag_hallucinations_blocked_total Total ungrounded hallucinations blocked by RAG verifier.",
            "# TYPE kasifharita_ai_rag_hallucinations_blocked_total counter",
            f'kasifharita_ai_rag_hallucinations_blocked_total {int(rag.get("hallucinations_blocked", 0))}',
            "",
            "# HELP kasifharita_ai_estimated_cost_usd Estimated cumulative Gemini API cost in USD.",
            "# TYPE kasifharita_ai_estimated_cost_usd gauge",
            f'kasifharita_ai_estimated_cost_usd {float(budget.get("estimated_cost_usd", 0.0))}',
            "",
            "# HELP kasifharita_slo_healthy Overall Operational AI SLO status (1=HEALTHY, 0=DEGRADED_OR_CRITICAL).",
            "# TYPE kasifharita_slo_healthy gauge",
            f"kasifharita_slo_healthy {slo_healthy_val}",
        ]

        if route_counts:
            lines.extend(
                [
                    "",
                    "# HELP kasifharita_http_requests_by_route_total HTTP requests broken down by method, route, and status.",
                    "# TYPE kasifharita_http_requests_by_route_total counter",
                ]
            )
            for (method, path, status), count in route_counts:
                m = _escape_prom_label(method)
                p = _escape_prom_label(path)
                lines.append(
                    f'kasifharita_http_requests_by_route_total{{method="{m}",path="{p}",status="{status}"}} {count}'
                )

        return "\n".join(lines) + "\n"
