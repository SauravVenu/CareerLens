"""Pydantic request and response schemas for academic records and subject marks."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.profile import EducationLevel

CompletionStatus = Literal["pursuing", "completed"]


def _strip_optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


class AcademicRecordCreate(BaseModel):
    """Request schema for POST /api/v1/academics."""

    model_config = ConfigDict(extra="forbid")

    education_level: EducationLevel
    completion_status: CompletionStatus = "completed"
    stream: str | None = Field(default=None, max_length=120)
    board_or_curriculum: str | None = Field(default=None, max_length=120)
    academic_year: int | None = Field(default=None, ge=2000, le=2100)

    @field_validator("stream", "board_or_curriculum")
    @classmethod
    def validate_optional_text(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)


class AcademicRecordUpdate(BaseModel):
    """Request schema for PATCH /api/v1/academics/{record_id}."""

    model_config = ConfigDict(extra="forbid")

    completion_status: CompletionStatus | None = None
    stream: str | None = Field(default=None, max_length=120)
    board_or_curriculum: str | None = Field(default=None, max_length=120)
    academic_year: int | None = Field(default=None, ge=2000, le=2100)

    @field_validator("stream", "board_or_curriculum")
    @classmethod
    def validate_optional_text(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)

    @model_validator(mode="after")
    def validate_non_empty_patch(self) -> AcademicRecordUpdate:
        if not self.model_fields_set:
            raise ValueError("At least one academic record field must be provided.")
        if "completion_status" in self.model_fields_set and self.completion_status is None:
            raise ValueError("completion_status cannot be null.")
        return self


class SubjectMarkCreate(BaseModel):
    """Request schema for POST /api/v1/academics/{record_id}/subjects."""

    model_config = ConfigDict(extra="forbid")

    subject_name: str = Field(min_length=1, max_length=120)
    marks_obtained: Decimal = Field(ge=Decimal("0"), max_digits=6, decimal_places=2)
    max_marks: Decimal = Field(gt=Decimal("0"), max_digits=6, decimal_places=2)

    @field_validator("subject_name")
    @classmethod
    def validate_subject_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("subject_name must not be empty.")
        return cleaned

    @model_validator(mode="after")
    def validate_marks_bounds(self) -> SubjectMarkCreate:
        if self.marks_obtained > self.max_marks:
            raise ValueError("marks_obtained cannot exceed max_marks.")
        return self


class SubjectMarkUpdate(BaseModel):
    """Request schema for PATCH /api/v1/academics/{record_id}/subjects/{subject_id}."""

    model_config = ConfigDict(extra="forbid")

    subject_name: str | None = Field(default=None, min_length=1, max_length=120)
    marks_obtained: Decimal | None = Field(
        default=None, ge=Decimal("0"), max_digits=6, decimal_places=2
    )
    max_marks: Decimal | None = Field(default=None, gt=Decimal("0"), max_digits=6, decimal_places=2)

    @field_validator("subject_name")
    @classmethod
    def validate_subject_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("subject_name must not be empty.")
        return cleaned

    @model_validator(mode="after")
    def validate_patch_and_bounds(self) -> SubjectMarkUpdate:
        if not self.model_fields_set:
            raise ValueError("At least one subject field must be provided.")
        for field_name in ("subject_name", "marks_obtained", "max_marks"):
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null.")
        if (
            self.marks_obtained is not None
            and self.max_marks is not None
            and self.marks_obtained > self.max_marks
        ):
            raise ValueError("marks_obtained cannot exceed max_marks.")
        return self


class SubjectMarkResponse(BaseModel):
    """Response schema for a single subject_marks record."""

    id: UUID
    academic_record_id: UUID
    subject_name: str
    marks_obtained: Decimal
    max_marks: Decimal
    created_at: datetime
    updated_at: datetime


class AcademicRecordResponse(BaseModel):
    """Response schema for an academic_records entry with its subjects."""

    id: UUID
    student_id: UUID
    education_level: EducationLevel
    completion_status: CompletionStatus
    stream: str | None
    board_or_curriculum: str | None
    academic_year: int | None
    overall_percentage: Decimal | None
    subjects: list[SubjectMarkResponse]
    created_at: datetime
    updated_at: datetime


class AcademicRecordListResponse(BaseModel):
    """Response schema for GET /api/v1/academics."""

    items: list[AcademicRecordResponse]
    total: int
