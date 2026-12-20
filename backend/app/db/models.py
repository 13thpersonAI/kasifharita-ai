"""SQLAlchemy 2.x ORM models for KaşifHarita AI student progression & AIOps telemetry."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import Boolean, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format."""
    return datetime.now(timezone.utc).isoformat()


class Base(DeclarativeBase):
    """Declarative base for all KaşifHarita AI ORM models."""


class StudentORM(Base):
    """Persisted anonymous student session & progression aggregates (Zero-PII)."""

    __tablename__ = "students"

    student_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    nickname: Mapped[str] = mapped_column(String(64), default="Minik Kaşif", nullable=False)
    classroom_code: Mapped[Optional[str]] = mapped_column(
        String(32), nullable=True, index=True
    )
    stars: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    streak: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    best_streak: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    streak_shields: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    questions_answered: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    correct_answers: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    routes_completed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    regional_correct: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    geographical_correct: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    historical_correct: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    daily_date: Mapped[str] = mapped_column(String(16), default="", nullable=False)
    daily_explored: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    daily_correct: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    daily_routes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    daily_claimed_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    created_at: Mapped[str] = mapped_column(
        String(64), default=utc_now_iso, nullable=False
    )
    updated_at: Mapped[str] = mapped_column(
        String(64), default=utc_now_iso, onupdate=utc_now_iso, nullable=False
    )


class StudentRegionMasteryORM(Base):
    """Per-student Bayesian Knowledge Tracing (BKT) mastery for each geographical region."""

    __tablename__ = "student_region_mastery"

    student_id: Mapped[str] = mapped_column(
        String(128),
        ForeignKey("students.student_id", ondelete="CASCADE"),
        primary_key=True,
    )
    region_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    mastery: Mapped[float] = mapped_column(Float, default=0.25, nullable=False)
    correct_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class StudentExploredORM(Base):
    """Provinces unlocked in a student's Explorer Passport."""

    __tablename__ = "student_explored"

    student_id: Mapped[str] = mapped_column(
        String(128),
        ForeignKey("students.student_id", ondelete="CASCADE"),
        primary_key=True,
    )
    plate: Mapped[int] = mapped_column(Integer, primary_key=True)
    explored_at: Mapped[str] = mapped_column(
        String(64), default=utc_now_iso, nullable=False
    )


class StudentProvinceStatORM(Base):
    """Per-student per-province attempt, accuracy, and BKT mastery stats."""

    __tablename__ = "student_province_stats"

    student_id: Mapped[str] = mapped_column(
        String(128),
        ForeignKey("students.student_id", ondelete="CASCADE"),
        primary_key=True,
    )
    plate: Mapped[int] = mapped_column(Integer, primary_key=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    correct: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    mastery: Mapped[float] = mapped_column(Float, default=0.25, nullable=False)
    last_seen_at: Mapped[str] = mapped_column(
        String(64), default=utc_now_iso, nullable=False
    )


class QuestionHistoryORM(Base):
    """Immutable log of answered quiz items for analytics and mastery audit."""

    __tablename__ = "question_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    question_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    student_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    mode: Mapped[str] = mapped_column(String(64), nullable=False)
    plate: Mapped[int] = mapped_column(Integer, nullable=False)
    region_id: Mapped[str] = mapped_column(String(64), nullable=False)
    category: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    is_correct: Mapped[bool] = mapped_column(Boolean, nullable=False)
    points_earned: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    answered_at: Mapped[str] = mapped_column(
        String(64), default=utc_now_iso, nullable=False
    )


class TelemetryEventORM(Base):
    """Persisted AIOps observability events across server restarts."""

    __tablename__ = "telemetry_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    timestamp: Mapped[str] = mapped_column(String(64), nullable=False)
    operation: Mapped[str] = mapped_column(String(128), nullable=False)
    provider: Mapped[str] = mapped_column(String(64), nullable=False)
    prompt_version: Mapped[str] = mapped_column(String(32), nullable=False)
    latency_ms: Mapped[float] = mapped_column(Float, nullable=False)
    guardrail_passed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    region_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    violations_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    fallback_used: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    fallback_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
