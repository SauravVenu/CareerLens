"""Adaptive discovery sessions and questions ORM models."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    SmallInteger,
    Text,
    UniqueConstraint,
    desc,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.db.models.academics import AcademicRecord
    from app.db.models.profile import StudentProfile


class DiscoverySession(Base):
    """Adaptive discovery session preserving complete historical records."""

    __tablename__ = "discovery_sessions"
    __table_args__ = (
        CheckConstraint("education_level IN ('10th', '12th')", name="education_level_valid"),
        CheckConstraint(
            "status IN ('in_progress', 'completed', 'abandoned')",
            name="status_valid",
        ),
        CheckConstraint("max_questions BETWEEN 5 AND 10", name="max_questions_range"),
        CheckConstraint(
            "(status = 'completed' AND completed_at IS NOT NULL) "
            "OR (status <> 'completed' AND completed_at IS NULL)",
            name="completed_at_matches_status",
        ),
        UniqueConstraint("id", "student_id", name="uq_discovery_sessions_id_student_id"),
        ForeignKeyConstraint(
            ["academic_record_id", "student_id"],
            ["academic_records.id", "academic_records.student_id"],
            ondelete="SET NULL (academic_record_id)",
            name="fk_discovery_sessions_academic_record_student",
        ),
        Index(
            "ix_discovery_sessions_student_created_desc",
            "student_id",
            desc("created_at"),
        ),
        Index(
            "uq_discovery_sessions_active_student",
            "student_id",
            unique=True,
            postgresql_where=text("status = 'in_progress'"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    student_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("student_profiles.id", ondelete="CASCADE"),
        nullable=False,
    )
    academic_record_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    education_level: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default=text("'in_progress'"))
    max_questions: Mapped[int] = mapped_column(
        SmallInteger, nullable=False, server_default=text("10")
    )
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    student: Mapped[StudentProfile] = relationship(
        back_populates="discovery_sessions",
        foreign_keys=[student_id],
    )
    academic_record: Mapped[AcademicRecord | None] = relationship(
        foreign_keys=[academic_record_id],
        viewonly=True,
    )
    questions: Mapped[list[DiscoveryQuestion]] = relationship(
        back_populates="session",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="DiscoveryQuestion.question_order",
    )


class DiscoveryQuestion(Base):
    """Ordered adaptive question (1..10) and editable student answer within a session."""

    __tablename__ = "discovery_questions"
    __table_args__ = (
        CheckConstraint("question_order BETWEEN 1 AND 10", name="question_order_range"),
        CheckConstraint(
            "question_type IN ('single_choice', 'multi_choice', 'open_text')",
            name="question_type_valid",
        ),
        CheckConstraint(
            "dimension IS NULL OR dimension IN ("
            "'activity_interests', 'subject_affinity', 'learning_and_work_style', "
            "'career_values_and_motivators', 'pathway_preferences', 'open_reflection'"
            ")",
            name="dimension_valid",
        ),
        UniqueConstraint(
            "session_id",
            "question_order",
            name="uq_discovery_questions_session_order",
        ),
        Index(
            "uq_discovery_questions_session_key",
            "session_id",
            "question_key",
            unique=True,
            postgresql_where=text("question_key IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    session_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("discovery_sessions.id", ondelete="CASCADE"),
        nullable=False,
    )
    question_order: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    question_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    dimension: Mapped[str | None] = mapped_column(Text, nullable=True)
    prompt_text: Mapped[str] = mapped_column(Text, nullable=False)
    question_type: Mapped[str] = mapped_column(Text, nullable=False)
    options: Mapped[dict[str, Any] | list[Any] | None] = mapped_column(JSONB, nullable=True)
    answer_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    selected_options: Mapped[dict[str, Any] | list[Any] | None] = mapped_column(
        JSONB, nullable=True
    )
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    session: Mapped[DiscoverySession] = relationship(back_populates="questions")
