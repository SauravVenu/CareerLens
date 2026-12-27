"""Academic records and subject-wise marks ORM models."""

from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    SmallInteger,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.db.models.profile import StudentProfile


class AcademicRecord(Base):
    """Academic milestone (10th and/or 12th) for a student."""

    __tablename__ = "academic_records"
    __table_args__ = (
        CheckConstraint("education_level IN ('10th', '12th')", name="education_level_valid"),
        CheckConstraint(
            "completion_status IN ('pursuing', 'completed')",
            name="completion_status_valid",
        ),
        CheckConstraint(
            "academic_year IS NULL OR academic_year BETWEEN 2000 AND 2100",
            name="academic_year_range",
        ),
        CheckConstraint(
            "overall_percentage IS NULL OR overall_percentage BETWEEN 0 AND 100",
            name="overall_percentage_range",
        ),
        UniqueConstraint("id", "student_id", name="uq_academic_records_id_student_id"),
        UniqueConstraint("student_id", "education_level", name="uq_academic_records_student_level"),
        Index("ix_academic_records_student_id_level", "student_id", "education_level"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    student_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("student_profiles.id", ondelete="CASCADE"),
        nullable=False,
    )
    education_level: Mapped[str] = mapped_column(Text, nullable=False)
    completion_status: Mapped[str] = mapped_column(
        Text, nullable=False, server_default=text("'completed'")
    )
    stream: Mapped[str | None] = mapped_column(Text, nullable=True)
    board_or_curriculum: Mapped[str | None] = mapped_column(Text, nullable=True)
    academic_year: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    overall_percentage: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    student: Mapped[StudentProfile] = relationship(back_populates="academic_records")
    subject_marks: Mapped[list[SubjectMark]] = relationship(
        back_populates="academic_record",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class SubjectMark(Base):
    """Subject-level marks belonging to an academic record."""

    __tablename__ = "subject_marks"
    __table_args__ = (
        CheckConstraint("marks_obtained >= 0", name="marks_obtained_non_negative"),
        CheckConstraint("max_marks > 0 AND marks_obtained <= max_marks", name="max_marks_valid"),
        Index(
            "uq_subject_marks_record_subject_lower",
            "academic_record_id",
            text("lower(subject_name)"),
            unique=True,
        ),
        Index("ix_subject_marks_academic_record_id", "academic_record_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    academic_record_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("academic_records.id", ondelete="CASCADE"),
        nullable=False,
    )
    subject_name: Mapped[str] = mapped_column(Text, nullable=False)
    marks_obtained: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    max_marks: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    academic_record: Mapped[AcademicRecord] = relationship(back_populates="subject_marks")
