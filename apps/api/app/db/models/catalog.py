"""Course, specialization, career, and course-career mapping ORM models."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Course(Base):
    """Canonical catalog of 10th pathways and 12th undergraduate courses."""

    __tablename__ = "courses"
    __table_args__ = (
        CheckConstraint(
            "target_education_level IN ('10th', '12th')",
            name="target_education_level_valid",
        ),
        CheckConstraint(
            "category IN ('stream', 'diploma', 'undergraduate', 'vocational')",
            name="category_valid",
        ),
        Index("ix_courses_target_level_active", "target_education_level", "is_active"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    slug: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    target_education_level: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    eligibility_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    typical_duration: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    specializations: Mapped[list[Specialization]] = relationship(
        back_populates="course",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class Specialization(Base):
    """Focused specialization track within a course or pathway."""

    __tablename__ = "specializations"
    __table_args__ = (
        UniqueConstraint("course_id", "slug", name="uq_specializations_course_id_slug"),
        UniqueConstraint("id", "course_id", name="uq_specializations_id_course_id"),
        Index("ix_specializations_course_id_active", "course_id", "is_active"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    course_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("courses.id", ondelete="CASCADE"),
        nullable=False,
    )
    slug: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    course: Mapped[Course] = relationship(back_populates="specializations")


class Career(Base):
    """Canonical catalog of career paths and opportunities."""

    __tablename__ = "careers"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    slug: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    domain: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    typical_roles: Mapped[list[str] | dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    growth_outlook: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class CourseCareer(Base):
    """Many-to-many mapping linking courses (and optional specializations) to careers."""

    __tablename__ = "course_careers"
    __table_args__ = (
        ForeignKeyConstraint(
            ["specialization_id", "course_id"],
            ["specializations.id", "specializations.course_id"],
            ondelete="CASCADE",
            name="fk_course_careers_specialization_course",
        ),
        Index(
            "uq_course_careers_course_spec_career",
            "course_id",
            text("COALESCE(specialization_id, '00000000-0000-0000-0000-000000000000'::uuid)"),
            "career_id",
            unique=True,
        ),
        Index("ix_course_careers_course_id", "course_id"),
        Index("ix_course_careers_career_id", "career_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    course_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("courses.id", ondelete="CASCADE"),
        nullable=False,
    )
    specialization_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    career_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("careers.id", ondelete="CASCADE"),
        nullable=False,
    )
    relevance_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
