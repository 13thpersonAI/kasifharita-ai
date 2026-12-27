"""DatabaseManager wrapping SQLAlchemy 2.x engine & session lifecycle."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from sqlalchemy import create_engine, delete, event, text
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.models import (
    Base,
    QuestionHistoryORM,
    StudentExploredORM,
    StudentORM,
    StudentProvinceStatORM,
    StudentRegionMasteryORM,
)


class DatabaseManager:
    """Manages SQLAlchemy engine initialization, schema creation, and sessions."""

    def __init__(self, database_url: str) -> None:
        self._database_url = database_url
        url = make_url(database_url)
        is_sqlite = url.drivername.startswith("sqlite")

        is_memory_sqlite = is_sqlite and url.database in (None, "", ":memory:")
        self._is_sqlite = is_sqlite
        self._is_memory_sqlite = is_memory_sqlite
        engine_kwargs: dict = {"future": True}
        if is_sqlite:
            engine_kwargs["connect_args"] = {"check_same_thread": False, "timeout": 15.0}
            if is_memory_sqlite:
                engine_kwargs["poolclass"] = StaticPool
            elif not url.database.startswith("file:"):
                Path(url.database).parent.mkdir(parents=True, exist_ok=True)

        self._engine: Engine = create_engine(database_url, **engine_kwargs)
        if is_sqlite:
            @event.listens_for(self._engine, "connect")
            def _configure_sqlite_pragmas(dbapi_conn, _connection_record) -> None:
                cursor = dbapi_conn.cursor()
                try:
                    cursor.execute("PRAGMA busy_timeout=15000")
                    cursor.execute("PRAGMA foreign_keys=ON")
                    if not is_memory_sqlite:
                        cursor.execute("PRAGMA synchronous=NORMAL")
                        cursor.execute("PRAGMA temp_store=MEMORY")
                finally:
                    cursor.close()
        self._session_factory = sessionmaker(
            bind=self._engine,
            autoflush=False,
            autocommit=False,
            expire_on_commit=False,
        )

    @property
    def engine(self) -> Engine:
        return self._engine

    @property
    def database_url(self) -> str:
        return self._database_url

    @property
    def dialect_name(self) -> str:
        return self._engine.dialect.name

    def init_db(self) -> None:
        """Create all tables if they do not yet exist and apply safe SQLite migrations."""
        Base.metadata.create_all(bind=self._engine)
        if self.dialect_name == "sqlite":
            with self._engine.begin() as conn:
                if not self._is_memory_sqlite:
                    conn.execute(text("PRAGMA journal_mode=WAL"))
                columns = {
                    row[1]
                    for row in conn.execute(text("PRAGMA table_info(students)")).fetchall()
                }
                if columns and "streak_shields" not in columns:
                    conn.execute(
                        text(
                            "ALTER TABLE students ADD COLUMN streak_shields INTEGER NOT NULL DEFAULT 1"
                        )
                    )

    @contextmanager
    def session(self) -> Iterator[Session]:
        """Provide a transactional SQLAlchemy session scope."""
        db_session = self._session_factory()
        try:
            yield db_session
            db_session.commit()
        except Exception:
            db_session.rollback()
            raise
        finally:
            db_session.close()

    @contextmanager
    def read_session(self) -> Iterator[Session]:
        """Provide a read-only SQLAlchemy session scope without write-commit overhead."""
        db_session = self._session_factory()
        try:
            yield db_session
        finally:
            db_session.rollback()
            db_session.close()

    def reset_student(self, student_id: str) -> None:
        """Wipe all persisted progress rows for a single student while preserving others."""
        with self.session() as db:
            db.execute(
                delete(StudentRegionMasteryORM).where(
                    StudentRegionMasteryORM.student_id == student_id
                )
            )
            db.execute(
                delete(StudentExploredORM).where(
                    StudentExploredORM.student_id == student_id
                )
            )
            db.execute(
                delete(StudentProvinceStatORM).where(
                    StudentProvinceStatORM.student_id == student_id
                )
            )
            db.execute(
                delete(QuestionHistoryORM).where(
                    QuestionHistoryORM.student_id == student_id
                )
            )
            db.execute(
                delete(StudentORM).where(StudentORM.student_id == student_id)
            )

    def dispose(self) -> None:
        """Dispose underlying SQLAlchemy connection pool."""
        self._engine.dispose()
