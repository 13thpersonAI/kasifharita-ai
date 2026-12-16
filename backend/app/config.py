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
DEFAULT_NEIGHBORS_PATH = REPO_ROOT / "data" / "turkey_neighbors.json"
DEFAULT_DB_PATH = REPO_ROOT / "data" / "runtime" / "kasifharita.db"


class Settings(BaseSettings):
    """Typed environment settings for KaşifHarita AI backend."""

    model_config = SettingsConfigDict(
        env_file=(str(REPO_ROOT / ".env"), str(BACKEND_DIR / ".env"), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "KaşifHarita AI — Operasyonel Yapay Zekâ API"
    APP_VERSION: str = "0.2.0"

    # AI Provider settings
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"
    AI_PROVIDER: Literal["auto", "gemini", "deterministic", "mock"] = "auto"
    PROMPT_VERSION: str = "v1"
    GEMINI_TIMEOUT_SECONDS: float = 8.0

    # Data, persistence & observability
    DATA_PATH: str = str(DEFAULT_DATA_PATH)
    NEIGHBORS_DATA_PATH: str = str(DEFAULT_NEIGHBORS_PATH)
    DATABASE_URL: str = f"sqlite:///{DEFAULT_DB_PATH.as_posix()}"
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
    def resolved_neighbors_path(self) -> Path:
        """Return resolved Path to turkey_neighbors.json."""
        candidate = Path(self.NEIGHBORS_DATA_PATH)
        if candidate.is_absolute():
            return candidate
        if (REPO_ROOT / candidate).exists():
            return REPO_ROOT / candidate
        return (BACKEND_DIR / candidate).resolve()

    @property
    def resolved_database_url(self) -> str:
        """Return database URL, auto-creating parent directory for SQLite file paths."""
        url = self.DATABASE_URL.strip()
        if url.startswith("sqlite:///") and not url.endswith(":memory:"):
            raw_path = url[len("sqlite:///") :]
            if raw_path and raw_path != ":memory:" and not raw_path.startswith("file:"):
                db_path = Path(raw_path)
                if not db_path.is_absolute():
                    db_path = (REPO_ROOT / db_path).resolve()
                db_path.parent.mkdir(parents=True, exist_ok=True)
                return f"sqlite:///{db_path.as_posix()}"
        return url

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
