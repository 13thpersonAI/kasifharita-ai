"""Shared pytest fixtures ensuring isolated SQLite databases per test."""

from __future__ import annotations

import os
from pathlib import Path

import pytest

# Prevent pytest suite from warming up multi-GB local CUDA TTS model on import
os.environ.setdefault("TTS_ENGINE", "edge")

from app.config import get_settings


@pytest.fixture(autouse=True)
def isolated_sqlite_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Point default Settings.DATABASE_URL to an isolated per-test SQLite file."""
    db_file = tmp_path / "test_kasifharita.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_file.as_posix()}")
    monkeypatch.setenv("TTS_ENGINE", "edge")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()
