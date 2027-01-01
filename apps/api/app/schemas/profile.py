"""Pydantic request and response schemas for auth identity, student profile, and attributes."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

EducationLevel = Literal["10th", "12th"]
AttributeType = Literal["strength", "weakness", "interest", "skill", "challenge", "preference"]


def _strip_required_text(value: str, field_label: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{field_label} must not be empty.")
    return cleaned


def _strip_optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


class AuthMeResponse(BaseModel):
    """Response schema for GET /api/v1/auth/me."""

    user_id: UUID
    email: str | None
    profile_exists: bool


class StudentProfileCreate(BaseModel):
    """Request schema for POST /api/v1/profile."""

    model_config = ConfigDict(extra="forbid")

    full_name: str = Field(min_length=1, max_length=200)
    current_education_level: EducationLevel
    board_or_curriculum: str | None = Field(default=None, max_length=120)
    self_description: str | None = Field(default=None, max_length=2000)

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, value: str) -> str:
        return _strip_required_text(value, "full_name")

    @field_validator("board_or_curriculum", "self_description")
    @classmethod
    def validate_optional_fields(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)


class StudentProfileUpdate(BaseModel):
    """Request schema for PATCH /api/v1/profile (only granted mutable columns)."""

    model_config = ConfigDict(extra="forbid")

    full_name: str | None = Field(default=None, min_length=1, max_length=200)
    current_education_level: EducationLevel | None = None
    board_or_curriculum: str | None = Field(default=None, max_length=120)
    self_description: str | None = Field(default=None, max_length=2000)

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _strip_required_text(value, "full_name")

    @field_validator("board_or_curriculum", "self_description")
    @classmethod
    def validate_optional_fields(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)

    @model_validator(mode="after")
    def validate_non_empty_patch_and_required_fields(self) -> StudentProfileUpdate:
        if not self.model_fields_set:
            raise ValueError("At least one mutable profile field must be provided.")
        if "full_name" in self.model_fields_set and self.full_name is None:
            raise ValueError("full_name cannot be null.")
        if (
            "current_education_level" in self.model_fields_set
            and self.current_education_level is None
        ):
            raise ValueError("current_education_level cannot be null.")
        return self


class StudentProfileResponse(BaseModel):
    """Response schema for student_profiles records."""

    id: UUID
    full_name: str
    current_education_level: EducationLevel
    board_or_curriculum: str | None
    self_description: str | None
    created_at: datetime
    updated_at: datetime


class StudentAttributeCreate(BaseModel):
    """Request schema for POST /api/v1/profile/attributes."""

    model_config = ConfigDict(extra="forbid")

    attribute_type: AttributeType
    label: str = Field(min_length=1, max_length=120)
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator("label")
    @classmethod
    def validate_label(cls, value: str) -> str:
        return _strip_required_text(value, "label")

    @field_validator("notes")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)


class StudentAttributeUpdate(BaseModel):
    """Request schema for PATCH /api/v1/profile/attributes/{id}."""

    model_config = ConfigDict(extra="forbid")

    attribute_type: AttributeType | None = None
    label: str | None = Field(default=None, min_length=1, max_length=120)
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator("label")
    @classmethod
    def validate_label(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _strip_required_text(value, "label")

    @field_validator("notes")
    @classmethod
    def validate_notes(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)

    @model_validator(mode="after")
    def validate_non_empty_patch_and_required_fields(self) -> StudentAttributeUpdate:
        if not self.model_fields_set:
            raise ValueError("At least one attribute field must be provided.")
        if "attribute_type" in self.model_fields_set and self.attribute_type is None:
            raise ValueError("attribute_type cannot be null.")
        if "label" in self.model_fields_set and self.label is None:
            raise ValueError("label cannot be null.")
        return self


class StudentAttributeResponse(BaseModel):
    """Response schema for a single student_attributes record."""

    id: UUID
    student_id: UUID
    attribute_type: AttributeType
    label: str
    notes: str | None
    created_at: datetime
    updated_at: datetime


class StudentAttributeListResponse(BaseModel):
    """Response schema for GET /api/v1/profile/attributes."""

    items: list[StudentAttributeResponse]
    total: int
