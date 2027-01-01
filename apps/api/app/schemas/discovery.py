"""Pydantic request and response schemas for adaptive discovery sessions and questions."""

from __future__ import annotations

import re
from collections.abc import Sequence
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.profile import EducationLevel

DISCOVERY_DIMENSIONS: tuple[str, ...] = (
    "activity_interests",
    "subject_affinity",
    "learning_and_work_style",
    "career_values_and_motivators",
    "pathway_preferences",
    "open_reflection",
)

DiscoveryDimension = Literal[
    "activity_interests",
    "subject_affinity",
    "learning_and_work_style",
    "career_values_and_motivators",
    "pathway_preferences",
    "open_reflection",
]
DiscoverySessionStatus = Literal["in_progress", "completed", "abandoned"]
DiscoveryQuestionType = Literal["single_choice", "multi_choice", "open_text"]

MIN_DISCOVERY_QUESTIONS = 5
MAX_DISCOVERY_QUESTIONS = 10
MAX_OPEN_TEXT_LENGTH = 2000

_IDENTIFIER_PATTERN = re.compile(r"^[a-z][a-z0-9_]{1,63}$")


def _validate_identifier(value: str, field_label: str) -> str:
    cleaned = value.strip()
    if not _IDENTIFIER_PATTERN.fullmatch(cleaned):
        raise ValueError(
            f"{field_label} must be 2–64 lowercase snake_case characters ([a-z][a-z0-9_]+)."
        )
    return cleaned


def _strip_required_text(value: str, field_label: str, *, max_length: int) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{field_label} must not be empty.")
    if len(cleaned) > max_length:
        raise ValueError(f"{field_label} must not exceed {max_length} characters.")
    return cleaned


def _strip_optional_text(value: str | None, field_label: str, *, max_length: int) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > max_length:
        raise ValueError(f"{field_label} must not exceed {max_length} characters.")
    return cleaned


class DiscoveryQuestionOption(BaseModel):
    """Structured option entry rendered for single_choice and multi_choice questions."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=2, max_length=64)
    label: str = Field(min_length=1, max_length=240)
    description: str | None = Field(default=None, max_length=400)

    @field_validator("id")
    @classmethod
    def validate_option_id(cls, value: str) -> str:
        return _validate_identifier(value, "option id")

    @field_validator("label")
    @classmethod
    def validate_label(cls, value: str) -> str:
        return _strip_required_text(value, "option label", max_length=240)

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str | None) -> str | None:
        return _strip_optional_text(value, "option description", max_length=400)


class DiscoverySessionCreateRequest(BaseModel):
    """Request schema for POST /api/v1/discovery/sessions.

    Rejects client-supplied student_id or unknown fields via extra='forbid'.
    """

    model_config = ConfigDict(extra="forbid")

    max_questions: int = Field(
        default=MAX_DISCOVERY_QUESTIONS,
        ge=MIN_DISCOVERY_QUESTIONS,
        le=MAX_DISCOVERY_QUESTIONS,
    )


class DiscoveryAnswerSubmitRequest(BaseModel):
    """Request schema for submitting or editing an answer on a discovery question.

    Supports single_choice, multi_choice (selected_option_ids) and open_text (answer_text).
    Never accepts student_id from request payloads.
    """

    model_config = ConfigDict(extra="forbid")

    selected_option_ids: list[str] | None = None
    answer_text: str | None = None

    @field_validator("selected_option_ids")
    @classmethod
    def validate_selected_option_ids(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        if not value:
            raise ValueError("selected_option_ids must contain at least one option id.")
        if len(value) > 10:
            raise ValueError("selected_option_ids cannot contain more than 10 selections.")
        cleaned_ids = [_validate_identifier(item, "selected option id") for item in value]
        if len(set(cleaned_ids)) != len(cleaned_ids):
            raise ValueError("selected_option_ids must not contain duplicate option ids.")
        return cleaned_ids

    @field_validator("answer_text")
    @classmethod
    def validate_answer_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _strip_required_text(value, "answer_text", max_length=MAX_OPEN_TEXT_LENGTH)

    @model_validator(mode="after")
    def validate_mutually_exclusive_payload(self) -> DiscoveryAnswerSubmitRequest:
        has_options = self.selected_option_ids is not None
        has_text = self.answer_text is not None
        if not has_options and not has_text:
            raise ValueError("Either selected_option_ids or answer_text must be provided.")
        if has_options and has_text:
            raise ValueError(
                "Provide either selected_option_ids (for choice questions) "
                "or answer_text (for open-text questions), not both."
            )
        return self

    def validate_against_question(
        self,
        *,
        question_type: DiscoveryQuestionType,
        allowed_option_ids: Sequence[str] | None = None,
        min_select: int = 1,
        max_select: int | None = None,
    ) -> None:
        """Validate this answer payload against a concrete question's type, options, and limits."""
        if question_type == "open_text":
            if self.selected_option_ids is not None or self.answer_text is None:
                raise ValueError("open_text questions require answer_text only.")
            return

        if self.answer_text is not None or self.selected_option_ids is None:
            raise ValueError(f"{question_type} questions require selected_option_ids only.")

        if not allowed_option_ids:
            raise ValueError(f"{question_type} question has no configured choice options.")

        allowed_set = set(allowed_option_ids)
        unknown = [opt_id for opt_id in self.selected_option_ids if opt_id not in allowed_set]
        if unknown:
            raise ValueError(f"Unknown option id(s) for this question: {', '.join(unknown)}.")

        count = len(self.selected_option_ids)
        if question_type == "single_choice":
            if count != 1:
                raise ValueError("single_choice questions require exactly 1 selected option.")
            return

        effective_min = max(1, min_select)
        effective_max = (
            min(max_select, len(allowed_set)) if max_select is not None else len(allowed_set)
        )
        if count < effective_min or count > effective_max:
            raise ValueError(
                f"multi_choice selection count ({count}) must be between "
                f"{effective_min} and {effective_max}."
            )


class DiscoveryQuestionResponse(BaseModel):
    """Response schema for a persisted discovery_questions record.

    Preserves backward compatibility with pre-0006 records where question_key
    or dimension may be null.
    """

    id: UUID
    session_id: UUID
    question_order: int = Field(ge=1, le=MAX_DISCOVERY_QUESTIONS)
    question_key: str | None = None
    dimension: DiscoveryDimension | None = None
    prompt_text: str
    question_type: DiscoveryQuestionType
    options: list[DiscoveryQuestionOption] | None = None
    selected_options: list[str] | None = None
    answer_text: str | None = None
    is_answered: bool = False
    answered_at: datetime | None = None
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def sync_is_answered_flag(self) -> DiscoveryQuestionResponse:
        has_answer = (
            self.answered_at is not None
            or bool(self.selected_options)
            or bool(self.answer_text and self.answer_text.strip())
        )
        self.is_answered = has_answer
        return self


class DiscoveryProgressResponse(BaseModel):
    """Structured progress and completion-readiness snapshot for a discovery session."""

    answered_count: int = Field(ge=0, le=MAX_DISCOVERY_QUESTIONS)
    generated_count: int = Field(ge=0, le=MAX_DISCOVERY_QUESTIONS)
    min_questions: int = Field(default=MIN_DISCOVERY_QUESTIONS, ge=1, le=MAX_DISCOVERY_QUESTIONS)
    max_questions: int = Field(ge=MIN_DISCOVERY_QUESTIONS, le=MAX_DISCOVERY_QUESTIONS)
    dimensions_covered: list[DiscoveryDimension]
    total_dimensions: int = Field(default=len(DISCOVERY_DIMENSIONS), ge=1)
    can_complete_early: bool
    is_complete: bool

    @model_validator(mode="after")
    def validate_progress_invariants(self) -> DiscoveryProgressResponse:
        if self.min_questions > self.max_questions:
            raise ValueError("min_questions cannot exceed max_questions.")
        if self.answered_count > self.generated_count:
            raise ValueError("answered_count cannot exceed generated_count.")
        if self.generated_count > self.max_questions:
            raise ValueError("generated_count cannot exceed max_questions.")
        if len(set(self.dimensions_covered)) != len(self.dimensions_covered):
            raise ValueError("dimensions_covered must not contain duplicate dimensions.")
        if len(self.dimensions_covered) > self.total_dimensions:
            raise ValueError("dimensions_covered count cannot exceed total_dimensions.")
        if self.is_complete and self.can_complete_early:
            raise ValueError("can_complete_early must be False when session is complete.")
        return self


class DiscoverySessionSummaryResponse(BaseModel):
    """Summary schema for a discovery_sessions record in list responses."""

    id: UUID
    student_id: UUID
    academic_record_id: UUID | None = None
    education_level: EducationLevel
    status: DiscoverySessionStatus
    max_questions: int = Field(ge=MIN_DISCOVERY_QUESTIONS, le=MAX_DISCOVERY_QUESTIONS)
    started_at: datetime
    completed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class DiscoverySessionStateResponse(DiscoverySessionSummaryResponse):
    """Complete dynamic session state returned across start, resume, answer, and terminal routes."""

    progress: DiscoveryProgressResponse
    current_question: DiscoveryQuestionResponse | None = None
    questions: list[DiscoveryQuestionResponse]


class DiscoverySessionListResponse(BaseModel):
    """Paginated collection response for GET /api/v1/discovery/sessions."""

    items: list[DiscoverySessionSummaryResponse]
    total: int = Field(ge=0)
    limit: int = Field(default=20, ge=1, le=50)
    offset: int = Field(default=0, ge=0)
