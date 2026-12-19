"""Faz 5 BKT Predictive Calibration Benchmark for KaşifHarita AI (v0.5.0).

Simulates 200 synthetic primary school students across 4 realistic cohorts:
- 50 skilled learners
- 50 improving learners
- 50 novice learners
- 50 slip-prone learners
(10 trials per student = 2,000 sequential observations, deterministic seed=2026)

Compares default Corbett & Anderson (1994) BKT parameters
(p_init=0.25, p_transit=0.18, p_slip=0.10, p_guess=0.25) against a Brier-minimizing
grid search over (p_init, p_transit, p_slip, p_guess).

Exits with code 0 iff calibrated_brier_score <= 0.22 and prediction_accuracy >= 0.72.
"""

from __future__ import annotations

import json
import sys
from dataclasses import asdict
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.ai.quality import run_bkt_calibration  # noqa: E402

TARGET_MAX_BRIER_SCORE = 0.22
TARGET_MIN_ACCURACY = 0.72


def run_benchmark() -> int:
    cal = run_bkt_calibration(
        seed=2026,
        students_per_cohort=50,
        trials_per_student=10,
    )

    sla_checks = {
        "calibrated_brier_lte_0_22": cal.calibrated_metrics.brier_score <= TARGET_MAX_BRIER_SCORE,
        "prediction_accuracy_gte_0_72": cal.calibrated_metrics.accuracy >= TARGET_MIN_ACCURACY,
        "simulated_students_eq_200": cal.simulated_students == 200,
        "total_observations_eq_2000": cal.total_observations == 2000,
    }
    passed = all(sla_checks.values())

    report = {
        "version": "0.5.0",
        "benchmark": "bkt_predictive_calibration",
        "seed": cal.seed,
        "simulated_students": cal.simulated_students,
        "trials_per_student": cal.trials_per_student,
        "total_observations": cal.total_observations,
        "cohort_empirical_accuracy": cal.cohort_accuracy_summary,
        "default_bkt": {
            "params": asdict(cal.default_metrics.params),
            "brier_score": cal.default_metrics.brier_score,
            "log_loss": cal.default_metrics.log_loss,
            "prediction_accuracy": cal.default_metrics.accuracy,
        },
        "calibrated_bkt": {
            "params": asdict(cal.calibrated_metrics.params),
            "brier_score": cal.calibrated_metrics.brier_score,
            "log_loss": cal.calibrated_metrics.log_loss,
            "prediction_accuracy": cal.calibrated_metrics.accuracy,
        },
        "brier_improvement": cal.brier_improvement,
        "sla_checks": sla_checks,
        "status": "PASS" if passed else "FAIL",
    }

    print("=" * 72)
    print("  KaşifHarita AI (v0.5.0) — BKT Predictive Calibration Report")
    print("=" * 72)
    print(json.dumps(report, indent=2, ensure_ascii=False))
    print("=" * 72)

    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(run_benchmark())
