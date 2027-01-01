"""Student profile and self-reflection ORM models."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Text, func, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.db.models.academics import AcademicRecord
    from app.db.models.bookmarks import SavedCareer, SavedCourse
    from app.db.models.discovery import DiscoverySession
    from app.db.models.recommendations import RecommendationRun


class StudentProfile(Base):
    """One-to-one extension of Supabase ``auth.users`` holding minimal student identity."""

    __tablename__ = "student_profiles"
    __table_args__ = (
        CheckConstraint(
            "current_education_level IN ('10th', '12th')",
            name="current_education_level_valid",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("auth.users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    current_education_level: Mapped[str] = mapped_column(Text, nullable=False)
    board_or_curriculum: Mapped[str | None] = mapped_column(Text, nullable=True)
    self_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    attributes: Mapped[list[StudentAttribute]] = relationship(
        back_populates="student",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    academic_records: Mapped[list[AcademicRecord]] = relationship(
        back_populates="student",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    discovery_sessions: Mapped[list[DiscoverySession]] = relationship(
        back_populates="student",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    recommendation_runs: Mapped[list[RecommendationRun]] = relationship(
        back_populates="student",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    saved_courses: Mapped[list[SavedCourse]] = relationship(
        back_populates="student",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    saved_careers: Mapped[list[SavedCareer]] = relationship(
        back_populates="student",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class StudentAttribute(Base):
    """Normalized student strengths, weaknesses, interests, skills, challenges, and preferences."""

    __tablename__ = "student_attributes"
    __table_args__ = (
        CheckConstraint(
            "attribute_type IN ("
            "'strength', 'weakness', 'interest', 'skill', 'challenge', 'preference'"
            ")",
            name="attribute_type_valid",
        ),
        Index(
            "uq_student_attributes_student_type_label_lower",
            "student_id",
            "attribute_type",
            text("lower(label)"),
            unique=True,
        ),
        Index("ix_student_attributes_student_id_type", "student_id", "attribute_type"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    student_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("student_profiles.id", ondelete="CASCADE"),
        nullable=False,
    )
    attribute_type: Mapped[str] = mapped_column(Text, nullable=False)
    label: Mapped[str] = mapped_column(Text, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    student: Mapped[StudentProfile] = relationship(back_populates="attributes")
