"""Application configuration loaded via pydantic-settings."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal, Optional

from pydantic_settings import BaseSettings, SettingsConfigDict

# Resolve repository root: backend/app/config.py -> backend/app -> backend -> repo_root
BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_DIR.parent
DEFAULT_DATA_PATH = REPO_ROOT / "data" / "provinces_tr.json"


class Settings(BaseSettings):
    """Typed environment settings for KaşifHarita AI backend."""

    model_config = SettingsConfigDict(
        env_file=(str(REPO_ROOT / ".env"), str(BACKEND_DIR / ".env"), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "KaşifHarita AI — Operasyonel Yapay Zekâ API"
    APP_VERSION: str = "1.0.0"

    # AI Provider settings
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"
    AI_PROVIDER: Literal["auto", "gemini", "deterministic", "mock"] = "auto"
    PROMPT_VERSION: str = "v1"
    GEMINI_TIMEOUT_SECONDS: float = 8.0

    # Data & observability
    DATA_PATH: str = str(DEFAULT_DATA_PATH)
    TELEMETRY_LOG_PATH: Optional[str] = None

    @property
    def resolved_data_path(self) -> Path:
        """Return resolved Path to provinces_tr.json."""
        candidate = Path(self.DATA_PATH)
        if candidate.is_absolute():
            return candidate
        if (REPO_ROOT / candidate).exists():
            return REPO_ROOT / candidate
        return (BACKEND_DIR / candidate).resolve()

    @property
    def effective_provider_mode(self) -> Literal["gemini", "deterministic"]:
        """Resolve provider routing mode while preserving offline-first safety."""
        mode = self.AI_PROVIDER.lower()
        if mode in ("deterministic", "mock"):
            return "deterministic"
        if mode == "gemini":
            return "gemini" if self.GEMINI_API_KEY.strip() else "deterministic"
        # "auto"
        return "gemini" if self.GEMINI_API_KEY.strip() else "deterministic"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()
