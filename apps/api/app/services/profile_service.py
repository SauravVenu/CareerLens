"""Path A student profile and attribute service operations."""

from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from fastapi import status
from postgrest.exceptions import APIError
from supabase import Client

from app.core.errors import AppError
from app.schemas.profile import (
    AttributeType,
    StudentAttributeCreate,
    StudentAttributeListResponse,
    StudentAttributeResponse,
    StudentAttributeUpdate,
    StudentProfileCreate,
    StudentProfileResponse,
    StudentProfileUpdate,
)

logger = logging.getLogger(__name__)

_PROFILE_MUTABLE_COLUMNS = frozenset(
    {"full_name", "current_education_level", "board_or_curriculum", "self_description"}
)
_ATTRIBUTE_MUTABLE_COLUMNS = frozenset({"attribute_type", "label", "notes"})


def _translate_postgrest_error(
    exc: APIError,
    *,
    conflict_code: str = "CONFLICT",
    conflict_message: str = "A conflicting record already exists.",
    fk_not_found_code: str = "PROFILE_NOT_FOUND",
    fk_not_found_message: str = "Referenced student profile does not exist.",
) -> AppError:
    """Translate PostgREST APIError codes into safe AppErrors without leaking DB details."""
    pg_code = getattr(exc, "code", None)
    if pg_code == "23505":
        return AppError(
            status_code=status.HTTP_409_CONFLICT,
            code=conflict_code,
            message=conflict_message,
        )
    if pg_code == "23503":
        return AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code=fk_not_found_code,
            message=fk_not_found_message,
        )
    if pg_code == "42501":
        return AppError(
            status_code=status.HTTP_403_FORBIDDEN,
            code="FORBIDDEN",
            message="You do not have permission to perform this operation.",
        )

    logger.error("Unexpected database error (pg_code=%s)", pg_code)
    return AppError(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        code="SERVICE_UNAVAILABLE",
        message="Database service is temporarily unavailable.",
    )


def check_profile_exists(db: Client, student_id: UUID) -> bool:
    """Check whether the authenticated student has an existing student_profiles row."""
    try:
        response = (
            db.table("student_profiles").select("id").eq("id", str(student_id)).limit(1).execute()
        )
    except APIError as exc:
        raise _translate_postgrest_error(exc) from exc
    return bool(response.data)


def get_student_profile(db: Client, student_id: UUID) -> StudentProfileResponse:
    """Retrieve the authenticated student's profile or raise 404 PROFILE_NOT_FOUND."""
    try:
        response = (
            db.table("student_profiles")
            .select(
                "id, full_name, current_education_level, board_or_curriculum, "
                "self_description, created_at, updated_at"
            )
            .eq("id", str(student_id))
            .limit(1)
            .execute()
        )
    except APIError as exc:
        raise _translate_postgrest_error(exc) from exc

    if not response.data:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="PROFILE_NOT_FOUND",
            message="Student profile not found.",
        )
    return StudentProfileResponse.model_validate(response.data[0])


def create_student_profile(
    db: Client,
    student_id: UUID,
    payload: StudentProfileCreate,
) -> StudentProfileResponse:
    """Create a student_profiles row bound strictly to the verified JWT subject."""
    record: dict[str, Any] = {
        "id": str(student_id),
        "full_name": payload.full_name,
        "current_education_level": payload.current_education_level,
        "board_or_curriculum": payload.board_or_curriculum,
        "self_description": payload.self_description,
    }
    try:
        response = db.table("student_profiles").insert(record).execute()
    except APIError as exc:
        raise _translate_postgrest_error(
            exc,
            conflict_code="PROFILE_ALREADY_EXISTS",
            conflict_message="Student profile already exists for this account.",
        ) from exc

    if not response.data:
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="SERVICE_UNAVAILABLE",
            message="Failed to create student profile.",
        )
    return StudentProfileResponse.model_validate(response.data[0])


def update_student_profile(
    db: Client,
    student_id: UUID,
    payload: StudentProfileUpdate,
) -> StudentProfileResponse:
    """Update only granted mutable columns on the authenticated student's profile."""
    raw_updates = payload.model_dump(exclude_unset=True)
    updates = {k: v for k, v in raw_updates.items() if k in _PROFILE_MUTABLE_COLUMNS}
    try:
        response = db.table("student_profiles").update(updates).eq("id", str(student_id)).execute()
    except APIError as exc:
        raise _translate_postgrest_error(exc) from exc

    if not response.data:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="PROFILE_NOT_FOUND",
            message="Student profile not found.",
        )
    return StudentProfileResponse.model_validate(response.data[0])


def list_student_attributes(
    db: Client,
    student_id: UUID,
    attribute_type: AttributeType | None = None,
) -> StudentAttributeListResponse:
    """List attributes owned by the authenticated student, optionally filtered by category."""
    try:
        query = (
            db.table("student_attributes")
            .select("id, student_id, attribute_type, label, notes, created_at, updated_at")
            .eq("student_id", str(student_id))
        )
        if attribute_type is not None:
            query = query.eq("attribute_type", attribute_type)
        response = query.order("created_at", desc=False).execute()
    except APIError as exc:
        raise _translate_postgrest_error(exc) from exc

    items = [StudentAttributeResponse.model_validate(row) for row in (response.data or [])]
    return StudentAttributeListResponse(items=items, total=len(items))


def create_student_attribute(
    db: Client,
    student_id: UUID,
    payload: StudentAttributeCreate,
) -> StudentAttributeResponse:
    """Create a new student attribute owned by the verified student."""
    record: dict[str, Any] = {
        "student_id": str(student_id),
        "attribute_type": payload.attribute_type,
        "label": payload.label,
        "notes": payload.notes,
    }
    try:
        response = db.table("student_attributes").insert(record).execute()
    except APIError as exc:
        raise _translate_postgrest_error(
            exc,
            conflict_code="ATTRIBUTE_ALREADY_EXISTS",
            conflict_message="An attribute with this category and label already exists.",
            fk_not_found_code="PROFILE_NOT_FOUND",
            fk_not_found_message="Student profile must be created before adding attributes.",
        ) from exc

    if not response.data:
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="SERVICE_UNAVAILABLE",
            message="Failed to create student attribute.",
        )
    return StudentAttributeResponse.model_validate(response.data[0])


def update_student_attribute(
    db: Client,
    student_id: UUID,
    attribute_id: UUID,
    payload: StudentAttributeUpdate,
) -> StudentAttributeResponse:
    """Update an existing attribute owned by the authenticated student."""
    raw_updates = payload.model_dump(exclude_unset=True)
    updates = {k: v for k, v in raw_updates.items() if k in _ATTRIBUTE_MUTABLE_COLUMNS}
    try:
        response = (
            db.table("student_attributes")
            .update(updates)
            .eq("id", str(attribute_id))
            .eq("student_id", str(student_id))
            .execute()
        )
    except APIError as exc:
        raise _translate_postgrest_error(
            exc,
            conflict_code="ATTRIBUTE_ALREADY_EXISTS",
            conflict_message="An attribute with this category and label already exists.",
        ) from exc

    if not response.data:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="ATTRIBUTE_NOT_FOUND",
            message="Student attribute not found.",
        )
    return StudentAttributeResponse.model_validate(response.data[0])


def delete_student_attribute(
    db: Client,
    student_id: UUID,
    attribute_id: UUID,
) -> None:
    """Delete an attribute owned by the authenticated student or raise 404."""
    try:
        response = (
            db.table("student_attributes")
            .delete()
            .eq("id", str(attribute_id))
            .eq("student_id", str(student_id))
            .execute()
        )
    except APIError as exc:
        raise _translate_postgrest_error(exc) from exc

    if not response.data:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="ATTRIBUTE_NOT_FOUND",
            message="Student attribute not found.",
        )
