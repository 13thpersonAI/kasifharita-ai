"""Faz 5 Concurrent API Load & Latency SLA Benchmark for KaşifHarita AI (v0.5.0).

Executes 200 concurrent API requests across 8 worker threads against the FastAPI
application covering all 8 core operational endpoints:
- GET  /api/v1/health
- GET  /api/v1/provinces
- GET  /api/v1/physical-layers
- POST /api/v1/game/next-question
- POST /api/v1/ai/micro-story
- POST /api/v1/route/start
- GET  /api/v1/ai-ops/llmops
- GET  /api/v1/ai-ops/quality-report

Exits with code 0 iff error_rate == 0.0 and p95_ms < 250.0.
"""

from __future__ import annotations

import json
import math
import statistics
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402

from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402

TOTAL_REQUESTS = 200
MAX_WORKERS = 8
TARGET_MAX_P95_MS = 250.0


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = (len(sorted_vals) - 1) * (pct / 100.0)
    lo = math.floor(idx)
    hi = math.ceil(idx)
    if lo == hi:
        return sorted_vals[lo]
    frac = idx - lo
    return sorted_vals[lo] + frac * (sorted_vals[hi] - sorted_vals[lo])


def run_benchmark() -> int:
    with tempfile.TemporaryDirectory(prefix="kasifharita_load_") as tmp_dir:
        db_url = f"sqlite:///{(Path(tmp_dir) / 'loadtest.db').as_posix()}"
        app = create_app(
            settings=Settings(
                AI_PROVIDER="deterministic",
                PROMPT_VERSION="v1",
                RATE_LIMIT_PER_MIN=5000,
            ),
            database_url=db_url,
        )

        # Warm up cached quality report & physical layers once before timed load test
        with TestClient(app) as warm_client:
            assert warm_client.get("/api/v1/health").status_code == 200
            assert warm_client.get("/api/v1/ai-ops/quality-report").status_code == 200

        endpoints: list[tuple[str, str, dict[str, Any] | None]] = [
            ("GET", "/api/v1/health", None),
            ("GET", "/api/v1/provinces", None),
            ("GET", "/api/v1/physical-layers", None),
            (
                "POST",
                "/api/v1/game/next-question",
                {"student_id": "load_user", "mode": "adaptive_mix"},
            ),
            (
                "POST",
                "/api/v1/ai/micro-story",
                {"student_id": "load_user", "plate": 6},
            ),
            (
                "POST",
                "/api/v1/route/start",
                {"student_id": "load_user", "difficulty": 1},
            ),
            ("GET", "/api/v1/ai-ops/llmops", None),
            ("GET", "/api/v1/ai-ops/quality-report", None),
        ]

        popular_plates = (1, 6, 7, 16, 27, 34, 35, 42, 55, 61)
        tasks: list[tuple[int, str, str, dict[str, Any] | None]] = []
        for idx in range(TOTAL_REQUESTS):
            method, path, base_body = endpoints[idx % len(endpoints)]
            body: dict[str, Any] | None = None
            if base_body is not None:
                body = dict(base_body)
                body["student_id"] = f"load_student_{idx % 16:02d}"
                if "plate" in body:
                    body["plate"] = popular_plates[idx % len(popular_plates)]
            tasks.append((idx, method, path, body))

        thread_local = threading.local()

        def _get_client() -> TestClient:
            client = getattr(thread_local, "client", None)
            if client is None:
                client = TestClient(app)
                thread_local.client = client
            return client

        def _execute_one(
            item: tuple[int, str, str, dict[str, Any] | None],
        ) -> tuple[str, int, float]:
            _, method, path, body = item
            client = _get_client()
            t0 = time.perf_counter()
            if method == "GET":
                resp = client.get(path)
            else:
                resp = client.post(path, json=body)
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            return f"{method} {path}", resp.status_code, elapsed_ms

        latencies_ms: list[float] = []
        per_endpoint_latencies: dict[str, list[float]] = {}
        per_endpoint_errors: dict[str, int] = {}
        errors = 0

        wall_start = time.perf_counter()
        with ThreadPoolExecutor(max_workers=MAX_WORKERS) as executor:
            futures = [executor.submit(_execute_one, task) for task in tasks]
            for fut in as_completed(futures):
                ep_key, status_code, elapsed_ms = fut.result()
                latencies_ms.append(elapsed_ms)
                per_endpoint_latencies.setdefault(ep_key, []).append(elapsed_ms)
                if status_code != 200:
                    errors += 1
                    per_endpoint_errors[ep_key] = per_endpoint_errors.get(ep_key, 0) + 1
        wall_seconds = max(1e-6, time.perf_counter() - wall_start)

        app.state.db.dispose()

    sorted_lat = sorted(latencies_ms)
    error_rate = round(errors / max(1, len(latencies_ms)), 4)
    throughput_rps = round(len(latencies_ms) / wall_seconds, 2)
    p50_ms = round(_percentile(sorted_lat, 50.0), 2)
    p95_ms = round(_percentile(sorted_lat, 95.0), 2)
    p99_ms = round(_percentile(sorted_lat, 99.0), 2)
    avg_ms = round(statistics.mean(sorted_lat), 2)

    endpoint_summary = {
        ep: {
            "requests": len(vals),
            "errors": per_endpoint_errors.get(ep, 0),
            "avg_ms": round(statistics.mean(vals), 2),
            "p95_ms": round(_percentile(sorted(vals), 95.0), 2),
        }
        for ep, vals in sorted(per_endpoint_latencies.items())
    }

    sla_checks = {
        "error_rate_eq_0": error_rate == 0.0,
        "p95_lt_250ms": p95_ms < TARGET_MAX_P95_MS,
        "total_requests_eq_200": len(latencies_ms) == TOTAL_REQUESTS,
    }
    passed = all(sla_checks.values())

    report = {
        "version": "0.5.0",
        "benchmark": "concurrent_api_load_test",
        "workers": MAX_WORKERS,
        "total_requests": len(latencies_ms),
        "errors": errors,
        "error_rate": error_rate,
        "wall_time_seconds": round(wall_seconds, 3),
        "throughput_rps": throughput_rps,
        "avg_ms": avg_ms,
        "p50_ms": p50_ms,
        "p95_ms": p95_ms,
        "p99_ms": p99_ms,
        "endpoints": endpoint_summary,
        "sla_checks": sla_checks,
        "status": "PASS" if passed else "FAIL",
    }

    print("=" * 72)
    print("  KaşifHarita AI (v0.5.0) — Concurrent API Load & Latency Report")
    print("=" * 72)
    print(json.dumps(report, indent=2, ensure_ascii=False))
    print("=" * 72)

    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(run_benchmark())
