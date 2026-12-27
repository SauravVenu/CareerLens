"""Student saved courses and saved careers bookmark ORM models."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Text,
    UniqueConstraint,
    desc,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.db.models.profile import StudentProfile


class SavedCourse(Base):
    """Course or pathway bookmarked by a student, with optional valid specialization."""

    __tablename__ = "saved_courses"
    __table_args__ = (
        ForeignKeyConstraint(
            ["specialization_id", "course_id"],
            ["specializations.id", "specializations.course_id"],
            ondelete="SET NULL (specialization_id)",
            name="fk_saved_courses_specialization_course",
        ),
        UniqueConstraint("student_id", "course_id", name="uq_saved_courses_student_course"),
        Index("ix_saved_courses_student_created_desc", "student_id", desc("created_at")),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    student_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("student_profiles.id", ondelete="CASCADE"),
        nullable=False,
    )
    course_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("courses.id", ondelete="CASCADE"),
        nullable=False,
    )
    specialization_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    student: Mapped[StudentProfile] = relationship(
        back_populates="saved_courses",
        foreign_keys=[student_id],
    )


class SavedCareer(Base):
    """Career bookmarked by a student."""

    __tablename__ = "saved_careers"
    __table_args__ = (
        UniqueConstraint("student_id", "career_id", name="uq_saved_careers_student_career"),
        Index("ix_saved_careers_student_created_desc", "student_id", desc("created_at")),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    student_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("student_profiles.id", ondelete="CASCADE"),
        nullable=False,
    )
    career_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("careers.id", ondelete="CASCADE"),
        nullable=False,
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    student: Mapped[StudentProfile] = relationship(
        back_populates="saved_careers",
        foreign_keys=[student_id],
    )
