"""Versioned prompt template registry for reproducible AI operations."""

from __future__ import annotations

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

PROMPTS_DIR = Path(__file__).resolve().parent / "prompts"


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
    """Loads and caches versioned prompt templates from `prompts/<version>/`."""

    def __init__(self, base_dir: Path | None = None) -> None:
        self._base_dir = base_dir or PROMPTS_DIR

    @lru_cache(maxsize=32)
    def get(self, name: str, version: str = "v1") -> PromptTemplate:
        """Load a named prompt template for the given version."""
        path = self._base_dir / version / f"{name}.json"
        if not path.exists():
            raise FileNotFoundError(
                f"Prompt template '{name}' for version '{version}' not found at {path}"
            )
        with path.open("r", encoding="utf-8") as fp:
            data = json.load(fp)

        return PromptTemplate(
            version=str(data.get("version", version)),
            name=str(data.get("name", name)),
            system_persona=str(data["system_persona"]),
            user_template=str(data["user_template"]),
            pedagogical_rules=tuple(data.get("pedagogical_rules", [])),
            raw=data,
        )

    def list_versions(self) -> list[str]:
        """Return available prompt versions on disk."""
        if not self._base_dir.exists():
            return []
        return sorted(p.name for p in self._base_dir.iterdir() if p.is_dir())


default_prompt_registry = PromptRegistry()
