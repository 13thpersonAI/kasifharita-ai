"""Versioned prompt template registry & PromptOps A/B Experiment Router (Faz 3)."""

from __future__ import annotations

import hashlib
import json
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional, Sequence

PROMPTS_DIR = Path(__file__).resolve().parent / "prompts"
VALID_AB_MODES: tuple[str, ...] = ("ab_test", "v1", "v2")


@dataclass(frozen=True)
class PromptTemplate:
    """Loaded versioned prompt specification."""

    version: str
    name: str
    system_persona: str
    user_template: str
    pedagogical_rules: tuple[str, ...]
    raw: dict[str, Any]

    def build_system_instruction(self) -> str:
        """Render complete system instruction combining persona and pedagogical rules."""
        rules_text = "\n".join(f"- {rule}" for rule in self.pedagogical_rules)
        return f"{self.system_persona}\n\nPedagojik ve Güvenlik Kuralları:\n{rules_text}"

    def render_user_prompt(self, **kwargs: Any) -> str:
        """Format the user template with structured grounded context."""
        return self.user_template.format(**kwargs)


class PromptRegistry:
    """Thread-safe loader and cache for versioned prompt templates under `prompts/<version>/`."""

    def __init__(self, base_dir: Path | None = None) -> None:
        self._base_dir = base_dir or PROMPTS_DIR
        self._lock = threading.Lock()
        self._cache: dict[tuple[str, str], PromptTemplate] = {}

    def get(self, name: str, version: str = "v1") -> PromptTemplate:
        """Load a named prompt template for the given version with thread-safe caching."""
        cache_key = (version, name)
        with self._lock:
            cached = self._cache.get(cache_key)
            if cached is not None:
                return cached

        path = self._base_dir / version / f"{name}.json"
        if not path.exists():
            raise FileNotFoundError(
                f"Prompt template '{name}' for version '{version}' not found at {path}"
            )
        with path.open("r", encoding="utf-8") as fp:
            data = json.load(fp)

        template = PromptTemplate(
            version=str(data.get("version", version)),
            name=str(data.get("name", name)),
            system_persona=str(data["system_persona"]),
            user_template=str(data["user_template"]),
            pedagogical_rules=tuple(data.get("pedagogical_rules", [])),
            raw=data,
        )
        with self._lock:
            self._cache[cache_key] = template
        return template

    def list_versions(self) -> list[str]:
        """Return available prompt versions on disk (e.g. ['v1', 'v2'])."""
        if not self._base_dir.exists():
            return []
        return sorted(
            p.name
            for p in self._base_dir.iterdir()
            if p.is_dir() and not p.name.startswith(".")
        )

    def list_templates(self, version: str = "v1") -> list[str]:
        """Return available template names for a given prompt version."""
        v_dir = self._base_dir / version
        if not v_dir.exists():
            return []
        return sorted(p.stem for p in v_dir.glob("*.json"))


@dataclass
class _VariantCounters:
    """Mutable per-variant A/B telemetry accumulator (protected by router lock)."""

    calls: int = 0
    total_latency_ms: float = 0.0
    guardrail_passes: int = 0
    total_grounding_score: float = 0.0
    answers_recorded: int = 0
    correct_answers: int = 0

    def to_metrics_dict(self, version: str) -> dict[str, Any]:
        avg_latency = round(self.total_latency_ms / self.calls, 3) if self.calls > 0 else 0.0
        pass_rate = (
            round(self.guardrail_passes / self.calls, 4) if self.calls > 0 else 1.0
        )
        avg_grounding = (
            round(self.total_grounding_score / self.calls, 4) if self.calls > 0 else 1.0
        )
        accuracy = (
            round(self.correct_answers / self.answers_recorded, 4)
            if self.answers_recorded > 0
            else 0.0
        )
        return {
            "version": version,
            "calls": self.calls,
            "avg_latency_ms": avg_latency,
            "guardrail_pass_rate": pass_rate,
            "avg_grounding_score": avg_grounding,
            "answers_recorded": self.answers_recorded,
            "correct_answers": self.correct_answers,
            "student_accuracy": accuracy,
        }


class PromptABRouter:
    """Deterministic SHA-256 PromptOps A/B router (`v1` vs `v2`) with live variant metrics."""

    def __init__(
        self,
        mode: str = "ab_test",
        available_versions: Sequence[str] = ("v1", "v2"),
    ) -> None:
        self._lock = threading.Lock()
        versions = tuple(dict.fromkeys(v.strip() for v in available_versions if v.strip()))
        self._versions: tuple[str, ...] = versions or ("v1", "v2")
        self._mode: str = self._validate_mode(mode)
        self._stats: dict[str, _VariantCounters] = {
            v: _VariantCounters() for v in self._versions
        }

    @staticmethod
    def _validate_mode(mode: str) -> str:
        norm = str(mode or "ab_test").strip().lower()
        if norm not in VALID_AB_MODES:
            raise ValueError(
                f"Invalid PROMPT_AB_MODE '{mode}'. Expected one of {VALID_AB_MODES}."
            )
        return norm

    @property
    def mode(self) -> str:
        with self._lock:
            return self._mode

    @property
    def available_versions(self) -> list[str]:
        return list(self._versions)

    def set_mode(self, mode: str) -> str:
        """Dynamically switch PromptOps experiment mode ('ab_test', 'v1', or 'v2')."""
        validated = self._validate_mode(mode)
        with self._lock:
            self._mode = validated
            return self._mode

    def select_version(
        self,
        student_id: str,
        *,
        counter: Optional[int] = None,
        requested_version: Optional[str] = None,
    ) -> str:
        """Select a prompt version deterministically via SHA-256 bucketing or explicit override."""
        if requested_version:
            req = requested_version.strip().lower()
            if req in self._versions:
                return req

        with self._lock:
            active_mode = self._mode

        if active_mode != "ab_test":
            if active_mode in self._versions:
                return active_mode
            return self._versions[0]

        bucket_key = (
            f"{student_id}:{counter}" if counter is not None else str(student_id)
        )
        digest = hashlib.sha256(bucket_key.encode("utf-8")).digest()
        bucket_idx = int.from_bytes(digest[:4], "big") % len(self._versions)
        return self._versions[bucket_idx]

    def record_call(
        self,
        version: str,
        *,
        latency_ms: float,
        guardrail_passed: bool,
        grounding_score: float = 1.0,
    ) -> None:
        """Record AI generation telemetry against a specific prompt variant."""
        with self._lock:
            bucket = self._stats.setdefault(version, _VariantCounters())
            bucket.calls += 1
            bucket.total_latency_ms += max(0.0, float(latency_ms))
            if guardrail_passed:
                bucket.guardrail_passes += 1
            bucket.total_grounding_score += min(max(float(grounding_score), 0.0), 1.0)

    def record_answer(self, version: str, *, is_correct: bool) -> None:
        """Record downstream student answer correctness for prompt variant A/B evaluation."""
        with self._lock:
            bucket = self._stats.setdefault(version, _VariantCounters())
            bucket.answers_recorded += 1
            if is_correct:
                bucket.correct_answers += 1

    def get_status(self) -> dict[str, Any]:
        """Return thread-safe snapshot of Prompt A/B mode and per-variant metrics."""
        with self._lock:
            return {
                "mode": self._mode,
                "available_versions": list(self._versions),
                "variants": {
                    v: self._stats[v].to_metrics_dict(v) for v in self._versions
                },
            }

    def reset_metrics(self) -> None:
        """Clear accumulated A/B counters (useful in tests)."""
        with self._lock:
            self._stats = {v: _VariantCounters() for v in self._versions}


default_prompt_registry = PromptRegistry()
