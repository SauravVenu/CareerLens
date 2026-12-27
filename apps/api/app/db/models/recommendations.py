"""Immutable personalized recommendation run and item ORM models."""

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
    from app.db.models.profile import StudentProfile


class RecommendationRun(Base):
    """Immutable recommendation generation event tied to a completed discovery session."""

    __tablename__ = "recommendation_runs"
    __table_args__ = (
        CheckConstraint("education_level IN ('10th', '12th')", name="education_level_valid"),
        ForeignKeyConstraint(
            ["session_id", "student_id"],
            ["discovery_sessions.id", "discovery_sessions.student_id"],
            ondelete="CASCADE",
            name="fk_recommendation_runs_session_student",
        ),
        Index(
            "ix_recommendation_runs_student_created_desc",
            "student_id",
            desc("created_at"),
        ),
        Index("ix_recommendation_runs_session_id", "session_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    session_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    student_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("student_profiles.id", ondelete="CASCADE"),
        nullable=False,
    )
    education_level: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    ai_provider: Mapped[str | None] = mapped_column(Text, nullable=True)
    model_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    prompt_version: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    student: Mapped[StudentProfile] = relationship(
        back_populates="recommendation_runs",
        foreign_keys=[student_id],
    )
    items: Mapped[list[RecommendationItem]] = relationship(
        back_populates="run",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class RecommendationItem(Base):
    """Immutable primary or alternative recommendation within a recommendation run."""

    __tablename__ = "recommendation_items"
    __table_args__ = (
        CheckConstraint(
            "recommendation_tier IN ('primary', 'alternative')",
            name="recommendation_tier_valid",
        ),
        CheckConstraint("rank_order >= 1", name="rank_order_positive"),
        CheckConstraint(
            "specialization_id IS NULL OR course_id IS NOT NULL",
            name="specialization_requires_course",
        ),
        CheckConstraint(
            "course_id IS NOT NULL OR specialization_id IS NOT NULL OR career_id IS NOT NULL",
            name="target_present",
        ),
        ForeignKeyConstraint(
            ["specialization_id", "course_id"],
            ["specializations.id", "specializations.course_id"],
            ondelete="RESTRICT",
            name="fk_recommendation_items_specialization_course",
        ),
        UniqueConstraint(
            "run_id",
            "recommendation_tier",
            "rank_order",
            name="uq_recommendation_items_run_tier_rank",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("recommendation_runs.id", ondelete="CASCADE"),
        nullable=False,
    )
    recommendation_tier: Mapped[str] = mapped_column(Text, nullable=False)
    rank_order: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    course_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("courses.id", ondelete="RESTRICT"),
        nullable=True,
    )
    specialization_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    career_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("careers.id", ondelete="RESTRICT"),
        nullable=True,
    )
    title_snapshot: Mapped[str] = mapped_column(Text, nullable=False)
    summary_snapshot: Mapped[str | None] = mapped_column(Text, nullable=True)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    aligned_factors: Mapped[dict[str, Any] | list[Any] | None] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    run: Mapped[RecommendationRun] = relationship(back_populates="items")
