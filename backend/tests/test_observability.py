"""Tests for Faz 6 (v1.0.0) Production Observability, Prometheus /metrics, Readiness Probe & SLO/Drift Alerts."""

from __future__ import annotations

import json
import logging

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.models.schemas import ObservabilityStatusResponse, ReadinessResponse
from app.observability import ObservabilityRegistry, StructuredJSONFormatter


def _make_client() -> tuple[TestClient, object]:
    app = create_app(
        settings=Settings(AI_PROVIDER="deterministic", PROMPT_VERSION="v1"),
    )
    return TestClient(app), app


def test_settings_cors_origins_and_v100_defaults() -> None:
    default_cfg = Settings()
    assert default_cfg.APP_VERSION == "1.0.0"
    assert default_cfg.LOG_LEVEL == "INFO"
    assert default_cfg.JSON_LOGS is True
    assert default_cfg.cors_origins == ["*"]

    multi_cfg = Settings(
        ALLOWED_ORIGINS="https://kasifharita.app, https://teacher.kasifharita.app , "
    )
    assert multi_cfg.cors_origins == [
        "https://kasifharita.app",
        "https://teacher.kasifharita.app",
    ]


def test_structured_json_formatter_outputs_single_line_json() -> None:
    formatter = StructuredJSONFormatter()
    record = logging.LogRecord(
        name="kasifharita",
        level=logging.INFO,
        pathname=__file__,
        lineno=42,
        msg="http_request",
        args=(),
        exc_info=None,
    )
    record.request_id = "req-abc-123"
    record.method = "GET"
    record.path = "/api/v1/ready"
    record.status_code = 200
    record.latency_ms = 4.321

    formatted = formatter.format(record)
    assert "\n" not in formatted

    parsed = json.loads(formatted)
    assert parsed["level"] == "INFO"
    assert parsed["logger"] == "kasifharita"
    assert parsed["message"] == "http_request"
    assert parsed["request_id"] == "req-abc-123"
    assert parsed["method"] == "GET"
    assert parsed["path"] == "/api/v1/ready"
    assert parsed["status_code"] == 200
    assert parsed["latency_ms"] == 4.321
    assert "timestamp" in parsed


def test_readiness_probe_returns_200_and_all_checks_pass() -> None:
    client, _ = _make_client()
    resp = client.get("/api/v1/ready")
    assert resp.status_code == 200

    parsed = ReadinessResponse.model_validate(resp.json())
    assert parsed.ready is True
    assert parsed.version == "1.0.0"
    assert parsed.checks["database"] is True
    assert parsed.checks["provinces_loaded"] is True
    assert parsed.checks["neighbors_loaded"] is True
    assert parsed.checks["physical_layers_loaded"] is True


def test_request_tracing_headers_on_api_responses() -> None:
    client, _ = _make_client()

    # Auto-generated X-Request-ID & X-Process-Time-Ms
    r1 = client.get("/api/v1/health")
    assert r1.status_code == 200
    assert "x-request-id" in r1.headers
    assert len(r1.headers["x-request-id"]) >= 8
    assert "x-process-time-ms" in r1.headers
    assert float(r1.headers["x-process-time-ms"]) >= 0.0

    # Caller-provided X-Request-ID is echoed back
    r2 = client.get("/api/v1/provinces/6", headers={"X-Request-ID": "trace-ankara-06"})
    assert r2.status_code == 200
    assert r2.headers["x-request-id"] == "trace-ankara-06"
    assert float(r2.headers["x-process-time-ms"]) >= 0.0


def test_prometheus_metrics_endpoint_exposition_format() -> None:
    client, _ = _make_client()

    # Generate a couple of API and AI requests first
    assert client.get("/api/v1/health").status_code == 200
    assert client.get("/api/v1/ready").status_code == 200
    story_resp = client.post(
        "/api/v1/ai/micro-story",
        json={"student_id": "prom_student", "plate": 6},
    )
    assert story_resp.status_code == 200

    metrics_resp = client.get("/metrics")
    assert metrics_resp.status_code == 200
    assert metrics_resp.headers["content-type"].startswith("text/plain")

    body = metrics_resp.text
    required_series = [
        "# HELP kasifharita_app_info",
        "# TYPE kasifharita_app_info gauge",
        'kasifharita_app_info{version="1.0.0"} 1',
        "kasifharita_uptime_seconds",
        "kasifharita_http_requests_total",
        "kasifharita_http_error_rate",
        "kasifharita_http_latency_p50_ms",
        "kasifharita_http_latency_p95_ms",
        "kasifharita_http_latency_p99_ms",
        'kasifharita_ai_calls_total{provider="llm"}',
        'kasifharita_ai_calls_total{provider="fallback"}',
        "kasifharita_ai_guardrail_pass_rate",
        "kasifharita_ai_guardrail_violations_total",
        "kasifharita_ai_cache_hit_rate",
        "kasifharita_ai_cache_tokens_saved_total",
        "kasifharita_ai_circuit_breaker_state 0",
        "kasifharita_ai_rag_grounding_score",
        "kasifharita_ai_rag_hallucinations_blocked_total",
        "kasifharita_ai_estimated_cost_usd",
        "kasifharita_slo_healthy 1",
    ]
    for token in required_series:
        assert token in body, f"Missing expected Prometheus line/token: {token}"


def test_observability_endpoint_healthy_status_and_percentiles() -> None:
    client, _ = _make_client()

    # Issue 4 requests before inspecting observability
    assert client.get("/api/v1/health").status_code == 200
    assert client.get("/api/v1/ready").status_code == 200
    assert client.get("/api/v1/provinces/34").status_code == 200
    assert client.get("/api/v1/provinces/6").status_code == 200

    obs_resp = client.get("/api/v1/ai-ops/observability")
    assert obs_resp.status_code == 200

    parsed = ObservabilityStatusResponse.model_validate(obs_resp.json())
    assert parsed.version == "1.0.0"
    assert parsed.slo_status == "HEALTHY"
    assert parsed.prometheus_endpoint == "/metrics"
    assert parsed.uptime_seconds >= 0.0

    assert parsed.http_metrics.total_requests >= 4
    assert parsed.http_metrics.error_count == 0
    assert parsed.http_metrics.error_rate == 0.0
    assert parsed.http_metrics.p50_ms <= parsed.http_metrics.p95_ms <= parsed.http_metrics.p99_ms

    alert_ids = {a.id for a in parsed.alerts}
    assert alert_ids == {
        "high_p95_latency",
        "guardrail_violation_rate",
        "circuit_breaker_health",
        "token_budget_utilization",
        "rag_grounding_drift",
    }
    assert all(a.status == "OK" for a in parsed.alerts)


def test_slo_alerts_transition_on_high_latency_and_open_circuit_breaker() -> None:
    client, app = _make_client()
    obs: ObservabilityRegistry = app.state.observability
    llmops = app.state.llmops

    # 1. Simulate P95 latency > 500 ms (DEGRADED / WARN)
    for _ in range(20):
        obs.record_request(method="GET", path="/api/v1/test", status_code=200, latency_ms=750.0)

    warn_resp = client.get("/api/v1/ai-ops/observability")
    assert warn_resp.status_code == 200
    warn_data = ObservabilityStatusResponse.model_validate(warn_resp.json())
    assert warn_data.slo_status == "DEGRADED"
    lat_alert = next(a for a in warn_data.alerts if a.id == "high_p95_latency")
    assert lat_alert.status == "WARN"

    # 2. Simulate P95 latency > 2000 ms (CRITICAL)
    for _ in range(20):
        obs.record_request(method="GET", path="/api/v1/slow", status_code=200, latency_ms=2600.0)

    crit_resp = client.get("/api/v1/ai-ops/observability")
    assert crit_resp.status_code == 200
    crit_data = ObservabilityStatusResponse.model_validate(crit_resp.json())
    assert crit_data.slo_status == "CRITICAL"
    lat_alert_crit = next(a for a in crit_data.alerts if a.id == "high_p95_latency")
    assert lat_alert_crit.status == "CRITICAL"
    assert crit_data.http_metrics.p95_ms > 2000.0

    # 3. Trip Circuit Breaker to OPEN -> circuit_breaker_health == CRITICAL & Prometheus reflects state=2 and slo_healthy=0
    for _ in range(app.state.settings.CIRCUIT_FAILURE_THRESHOLD):
        llmops.circuit_breaker.record_failure()

    cb_resp = client.get("/api/v1/ai-ops/observability")
    assert cb_resp.status_code == 200
    cb_data = ObservabilityStatusResponse.model_validate(cb_resp.json())
    assert cb_data.slo_status == "CRITICAL"
    cb_alert = next(a for a in cb_data.alerts if a.id == "circuit_breaker_health")
    assert cb_alert.status == "CRITICAL"
    assert cb_alert.current_value == "OPEN"

    prom_text = client.get("/metrics").text
    assert "kasifharita_ai_circuit_breaker_state 2" in prom_text
    assert "kasifharita_slo_healthy 0" in prom_text


def test_slo_alerts_guardrail_budget_and_rag_drift() -> None:
    client, app = _make_client()
    telemetry = app.state.telemetry
    llmops = app.state.llmops

    # Simulate token budget utilization > 85% (WARN)
    llmops.budget_limiter.record_usage(prompt_tokens=90000, completion_tokens=0, charge_budget=True)
    r_warn = ObservabilityStatusResponse.model_validate(
        client.get("/api/v1/ai-ops/observability").json()
    )
    assert r_warn.slo_status == "DEGRADED"
    bud_warn = next(a for a in r_warn.alerts if a.id == "token_budget_utilization")
    assert bud_warn.status == "WARN"

    # Simulate RAG grounding drift < 0.90 (WARN)
    ctx = llmops.rag_retriever.retrieve_province_context(6, top_k=4)
    llmops.rag_retriever.verify(
        "Ankara'da Eyfel Kulesi ve penguen kolonileri vardır.",
        ctx,
    )
    r_drift = ObservabilityStatusResponse.model_validate(
        client.get("/api/v1/ai-ops/observability").json()
    )
    rag_alert = next(a for a in r_drift.alerts if a.id == "rag_grounding_drift")
    assert rag_alert.status == "WARN"

    # Simulate guardrail violation (< 99% pass rate -> CRITICAL) & budget >= 100% (CRITICAL)
    telemetry.record(
        operation="hint",
        provider="deterministic",
        prompt_version="v1",
        latency_ms=1.2,
        guardrail_passed=False,
        violations=["child_safety_test"],
    )
    llmops.budget_limiter.record_usage(prompt_tokens=20000, completion_tokens=0, charge_budget=True)

    r_crit = ObservabilityStatusResponse.model_validate(
        client.get("/api/v1/ai-ops/observability").json()
    )
    assert r_crit.slo_status == "CRITICAL"
    gr_alert = next(a for a in r_crit.alerts if a.id == "guardrail_violation_rate")
    bud_crit = next(a for a in r_crit.alerts if a.id == "token_budget_utilization")
    assert gr_alert.status == "CRITICAL"
    assert bud_crit.status == "CRITICAL"
