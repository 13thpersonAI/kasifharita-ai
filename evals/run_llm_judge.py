"""Faz 5 Pedagogical LLM-as-a-Judge & Ateşman (1997) Readability Benchmark (v0.5.0).

Evaluates:
1. All 891 curated Turkish pedagogical texts across 81 provinces via Ateşman (1997).
2. 28 generated AI items across all 7 Turkish geographical regions (4 items per region:
   1 quiz question, 1 tiered Socratic hint, 1 MEB-grounded micro-story, 1 Socratic
   explanation) via the 4-criterion `PedagogicalJudge`.

Exits with code 0 iff overall_score_5 >= 4.2 and dataset_mean >= 60.0.
"""

from __future__ import annotations

import json
import statistics
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.ai.judge import PedagogicalJudge  # noqa: E402
from app.ai.providers import DeterministicPedagogicalProvider  # noqa: E402
from app.ai.readability import (  # noqa: E402
    ATESMAN_TARGET_GRADE,
    collect_repository_corpus,
    evaluate_corpus_readability,
)
from app.ai.telemetry import TelemetryManager  # noqa: E402
from app.services.data_loader import ProvinceRepository  # noqa: E402
from app.services.game_engine import GameEngine  # noqa: E402

TARGET_JUDGE_SCORE_5 = 4.2
TARGET_DATASET_ATESMAN_MEAN = 60.0


def run_benchmark() -> int:
    repo = ProvinceRepository(data_path=REPO_ROOT / "data" / "provinces_tr.json")
    repo.load()

    # 1. Ateşman (1997) Readability over all 81 provinces (891 texts)
    corpus_texts = collect_repository_corpus(repo)
    corpus_summary = evaluate_corpus_readability(corpus_texts)

    # 2. PedagogicalJudge over 28 generated items (4 types x 7 regions)
    engine = GameEngine(
        repository=repo,
        ai_provider=DeterministicPedagogicalProvider(),
        telemetry=TelemetryManager(max_recent=10),
        prompt_version="v1",
        seed=2026,
        db=None,
    )
    judge = PedagogicalJudge(pass_threshold=TARGET_JUDGE_SCORE_5)
    suite = judge.evaluate_sample_suite(engine, sample_size=28)

    by_type: dict[str, dict[str, float | int]] = {}
    for item_type in ("question", "hint", "micro_story", "socratic_explanation"):
        cards = [c for c in suite.scorecards if c.item_type == item_type]
        if cards:
            by_type[item_type] = {
                "count": len(cards),
                "mean_overall_5": round(statistics.mean(c.overall_score for c in cards), 2),
                "mean_atesman": round(statistics.mean(c.atesman_score for c in cards), 2),
                "pass_rate": round(
                    sum(1 for c in cards if c.passed) / len(cards), 4
                ),
            }

    regions_covered = sorted({c.region_id for c in suite.scorecards})
    sla_checks = {
        "judge_overall_gte_4_2": suite.overall_score_5 >= TARGET_JUDGE_SCORE_5,
        "dataset_atesman_gte_60": corpus_summary.mean_score >= TARGET_DATASET_ATESMAN_MEAN,
        "all_7_regions_covered": len(regions_covered) == 7,
        "all_28_items_evaluated": suite.evaluated_items == 28,
    }
    passed = all(sla_checks.values())

    report = {
        "version": "0.5.0",
        "benchmark": "pedagogical_judge_and_atesman_readability",
        "atesman_readability": {
            "dataset_mean": corpus_summary.mean_score,
            "dataset_median": corpus_summary.median_score,
            "dataset_min": corpus_summary.min_score,
            "dataset_max": corpus_summary.max_score,
            "pct_above_50": corpus_summary.pct_above_50,
            "pct_above_70": corpus_summary.pct_above_70,
            "band": corpus_summary.band,
            "target_grade": ATESMAN_TARGET_GRADE,
            "sample_size": corpus_summary.sample_size,
            "generated_items_mean": suite.quiz_prompt_atesman_mean,
        },
        "pedagogical_judge": {
            "overall_score_5": suite.overall_score_5,
            "age_appropriateness": suite.age_appropriateness,
            "growth_mindset_tone": suite.growth_mindset_tone,
            "meb_alignment": suite.meb_alignment,
            "distractor_and_safety": suite.distractor_and_safety,
            "evaluated_items": suite.evaluated_items,
            "regions_covered": regions_covered,
            "passed": suite.passed,
            "by_artifact_type": by_type,
        },
        "sla_checks": sla_checks,
        "status": "PASS" if passed else "FAIL",
    }

    print("=" * 72)
    print("  KaşifHarita AI (v0.5.0) — Pedagogical Judge & Ateşman Readability")
    print("=" * 72)
    print(json.dumps(report, indent=2, ensure_ascii=False))
    print("=" * 72)

    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(run_benchmark())
