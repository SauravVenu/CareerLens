"""Path A academic records and subject marks service operations."""

from __future__ import annotations

import logging
from decimal import ROUND_HALF_UP, Decimal
from typing import Any
from uuid import UUID

from fastapi import status
from postgrest.exceptions import APIError
from supabase import Client

from app.core.errors import AppError
from app.schemas.academics import (
    AcademicRecordCreate,
    AcademicRecordListResponse,
    AcademicRecordResponse,
    AcademicRecordUpdate,
    SubjectMarkCreate,
    SubjectMarkResponse,
    SubjectMarkUpdate,
)

logger = logging.getLogger(__name__)

_RECORD_SELECT = (
    "id, student_id, education_level, completion_status, stream, "
    "board_or_curriculum, academic_year, overall_percentage, created_at, updated_at"
)
_SUBJECT_SELECT = (
    "id, academic_record_id, subject_name, marks_obtained, max_marks, created_at, updated_at"
)
_RECORD_MUTABLE_COLUMNS = frozenset(
    {"completion_status", "stream", "board_or_curriculum", "academic_year"}
)
_SUBJECT_MUTABLE_COLUMNS = frozenset({"subject_name", "marks_obtained", "max_marks"})


def compute_overall_percentage(subjects: list[dict[str, Any]]) -> Decimal | None:
    """Compute SUM(marks_obtained) / SUM(max_marks) * 100 using Decimal rounded to 2 places."""
    if not subjects:
        return None
    total_obtained = sum((Decimal(str(s["marks_obtained"])) for s in subjects), Decimal("0"))
    total_max = sum((Decimal(str(s["max_marks"])) for s in subjects), Decimal("0"))
    if total_max <= Decimal("0"):
        return None
    percentage = (total_obtained / total_max) * Decimal("100")
    return percentage.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _translate_error(
    exc: APIError,
    *,
    conflict_code: str = "CONFLICT",
    conflict_message: str = "A conflicting record already exists.",
    fk_not_found_code: str = "PROFILE_NOT_FOUND",
    fk_not_found_message: str = "Student profile must be created before adding academic records.",
) -> AppError:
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

    logger.error("Unexpected database error in academics service (pg_code=%s)", pg_code)
    return AppError(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        code="SERVICE_UNAVAILABLE",
        message="Database service is temporarily unavailable.",
    )


def _fetch_subjects_for_record(db: Client, record_id: UUID) -> list[dict[str, Any]]:
    try:
        response = (
            db.table("subject_marks")
            .select(_SUBJECT_SELECT)
            .eq("academic_record_id", str(record_id))
            .order("created_at", desc=False)
            .execute()
        )
    except APIError as exc:
        raise _translate_error(exc) from exc
    return list(response.data or [])


def _require_owned_record(db: Client, student_id: UUID, record_id: UUID) -> dict[str, Any]:
    try:
        response = (
            db.table("academic_records")
            .select(_RECORD_SELECT)
            .eq("id", str(record_id))
            .eq("student_id", str(student_id))
            .limit(1)
            .execute()
        )
    except APIError as exc:
        raise _translate_error(exc) from exc

    if not response.data:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="ACADEMIC_RECORD_NOT_FOUND",
            message="Academic record not found.",
        )
    return dict(response.data[0])


def _recalculate_and_persist_aggregate(db: Client, student_id: UUID, record_id: UUID) -> None:
    subjects = _fetch_subjects_for_record(db, record_id)
    new_pct = compute_overall_percentage(subjects)
    pct_value = str(new_pct) if new_pct is not None else None
    try:
        (
            db.table("academic_records")
            .update({"overall_percentage": pct_value})
            .eq("id", str(record_id))
            .eq("student_id", str(student_id))
            .execute()
        )
    except APIError as exc:
        raise _translate_error(exc) from exc


def _build_record_response(
    record_row: dict[str, Any],
    subject_rows: list[dict[str, Any]],
) -> AcademicRecordResponse:
    subjects = [SubjectMarkResponse.model_validate(row) for row in subject_rows]
    # Authoritative backend aggregate whenever subjects exist; None when no subjects exist.
    computed_pct = compute_overall_percentage(subject_rows)
    merged = dict(record_row)
    merged["overall_percentage"] = computed_pct
    merged["subjects"] = subjects
    return AcademicRecordResponse.model_validate(merged)


def list_academic_records(db: Client, student_id: UUID) -> AcademicRecordListResponse:
    """List all academic records (Class 10 / Class 12) and subjects for the student."""
    try:
        response = (
            db.table("academic_records")
            .select(_RECORD_SELECT)
            .eq("student_id", str(student_id))
            .order("education_level", desc=False)
            .execute()
        )
    except APIError as exc:
        raise _translate_error(exc) from exc

    rows = list(response.data or [])
    items = [
        _build_record_response(row, _fetch_subjects_for_record(db, UUID(str(row["id"]))))
        for row in rows
    ]
    return AcademicRecordListResponse(items=items, total=len(items))


def get_academic_record(db: Client, student_id: UUID, record_id: UUID) -> AcademicRecordResponse:
    """Retrieve a single academic record with its subjects."""
    row = _require_owned_record(db, student_id, record_id)
    subjects = _fetch_subjects_for_record(db, record_id)
    return _build_record_response(row, subjects)


def create_academic_record(
    db: Client,
    student_id: UUID,
    payload: AcademicRecordCreate,
) -> AcademicRecordResponse:
    """Create a Class 10 or Class 12 academic record for the authenticated student."""
    record: dict[str, Any] = {
        "student_id": str(student_id),
        "education_level": payload.education_level,
        "completion_status": payload.completion_status,
        "stream": payload.stream,
        "board_or_curriculum": payload.board_or_curriculum,
        "academic_year": payload.academic_year,
        "overall_percentage": None,
    }
    try:
        response = db.table("academic_records").insert(record).execute()
    except APIError as exc:
        raise _translate_error(
            exc,
            conflict_code="ACADEMIC_RECORD_ALREADY_EXISTS",
            conflict_message=(
                f"An academic record for {payload.education_level} already exists for this account."
            ),
            fk_not_found_code="PROFILE_NOT_FOUND",
            fk_not_found_message="Student profile must be created before adding academic records.",
        ) from exc

    if not response.data:
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="SERVICE_UNAVAILABLE",
            message="Failed to create academic record.",
        )
    return _build_record_response(dict(response.data[0]), [])


def update_academic_record(
    db: Client,
    student_id: UUID,
    record_id: UUID,
    payload: AcademicRecordUpdate,
) -> AcademicRecordResponse:
    """Partially update an academic record owned by the authenticated student."""
    raw_updates = payload.model_dump(exclude_unset=True)
    updates = {k: v for k, v in raw_updates.items() if k in _RECORD_MUTABLE_COLUMNS}
    try:
        response = (
            db.table("academic_records")
            .update(updates)
            .eq("id", str(record_id))
            .eq("student_id", str(student_id))
            .execute()
        )
    except APIError as exc:
        raise _translate_error(exc) from exc

    if not response.data:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="ACADEMIC_RECORD_NOT_FOUND",
            message="Academic record not found.",
        )
    subjects = _fetch_subjects_for_record(db, record_id)
    return _build_record_response(dict(response.data[0]), subjects)


def delete_academic_record(db: Client, student_id: UUID, record_id: UUID) -> None:
    """Delete an academic record owned by the authenticated student."""
    try:
        response = (
            db.table("academic_records")
            .delete()
            .eq("id", str(record_id))
            .eq("student_id", str(student_id))
            .execute()
        )
    except APIError as exc:
        raise _translate_error(exc) from exc

    if not response.data:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="ACADEMIC_RECORD_NOT_FOUND",
            message="Academic record not found.",
        )


def create_subject_mark(
    db: Client,
    student_id: UUID,
    record_id: UUID,
    payload: SubjectMarkCreate,
) -> SubjectMarkResponse:
    """Add a subject mark to an owned academic record and recalculate its aggregate percentage."""
    _require_owned_record(db, student_id, record_id)
    record: dict[str, Any] = {
        "academic_record_id": str(record_id),
        "subject_name": payload.subject_name,
        "marks_obtained": str(payload.marks_obtained),
        "max_marks": str(payload.max_marks),
    }
    try:
        response = db.table("subject_marks").insert(record).execute()
    except APIError as exc:
        raise _translate_error(
            exc,
            conflict_code="SUBJECT_ALREADY_EXISTS",
            conflict_message="A subject with this name already exists in this academic record.",
            fk_not_found_code="ACADEMIC_RECORD_NOT_FOUND",
            fk_not_found_message="Academic record not found.",
        ) from exc

    if not response.data:
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="SERVICE_UNAVAILABLE",
            message="Failed to create subject mark.",
        )

    _recalculate_and_persist_aggregate(db, student_id, record_id)
    return SubjectMarkResponse.model_validate(response.data[0])


def update_subject_mark(
    db: Client,
    student_id: UUID,
    record_id: UUID,
    subject_id: UUID,
    payload: SubjectMarkUpdate,
) -> SubjectMarkResponse:
    """Update a subject mark on an owned academic record and recalculate aggregate percentage."""
    _require_owned_record(db, student_id, record_id)
    try:
        existing_resp = (
            db.table("subject_marks")
            .select(_SUBJECT_SELECT)
            .eq("id", str(subject_id))
            .eq("academic_record_id", str(record_id))
            .limit(1)
            .execute()
        )
    except APIError as exc:
        raise _translate_error(exc) from exc

    if not existing_resp.data:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SUBJECT_NOT_FOUND",
            message="Subject mark not found.",
        )

    existing = existing_resp.data[0]
    effective_obtained = (
        payload.marks_obtained
        if payload.marks_obtained is not None
        else Decimal(str(existing["marks_obtained"]))
    )
    effective_max = (
        payload.max_marks if payload.max_marks is not None else Decimal(str(existing["max_marks"]))
    )
    if effective_obtained > effective_max:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="VALIDATION_ERROR",
            message="marks_obtained cannot exceed max_marks.",
        )

    raw_updates = payload.model_dump(exclude_unset=True)
    updates: dict[str, Any] = {}
    for k, v in raw_updates.items():
        if k in _SUBJECT_MUTABLE_COLUMNS:
            updates[k] = str(v) if isinstance(v, Decimal) else v

    try:
        response = (
            db.table("subject_marks")
            .update(updates)
            .eq("id", str(subject_id))
            .eq("academic_record_id", str(record_id))
            .execute()
        )
    except APIError as exc:
        raise _translate_error(
            exc,
            conflict_code="SUBJECT_ALREADY_EXISTS",
            conflict_message="A subject with this name already exists in this academic record.",
        ) from exc

    if not response.data:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SUBJECT_NOT_FOUND",
            message="Subject mark not found.",
        )

    _recalculate_and_persist_aggregate(db, student_id, record_id)
    return SubjectMarkResponse.model_validate(response.data[0])


def delete_subject_mark(
    db: Client,
    student_id: UUID,
    record_id: UUID,
    subject_id: UUID,
) -> None:
    """Delete a subject mark from an owned academic record and recalculate aggregate percentage."""
    _require_owned_record(db, student_id, record_id)
    try:
        response = (
            db.table("subject_marks")
            .delete()
            .eq("id", str(subject_id))
            .eq("academic_record_id", str(record_id))
            .execute()
        )
    except APIError as exc:
        raise _translate_error(exc) from exc

    if not response.data:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SUBJECT_NOT_FOUND",
            message="Subject mark not found.",
        )

    _recalculate_and_persist_aggregate(db, student_id, record_id)
