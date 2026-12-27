"""Academic records and subject marks routes (/api/v1/academics)."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Response, status
from supabase import Client

from app.api.dependencies.auth import get_current_student, get_student_db_client
from app.core.security import AuthenticatedStudent
from app.schemas.academics import (
    AcademicRecordCreate,
    AcademicRecordListResponse,
    AcademicRecordResponse,
    AcademicRecordUpdate,
    SubjectMarkCreate,
    SubjectMarkResponse,
    SubjectMarkUpdate,
)
from app.services.academics_service import (
    create_academic_record,
    create_subject_mark,
    delete_academic_record,
    delete_subject_mark,
    get_academic_record,
    list_academic_records,
    update_academic_record,
    update_subject_mark,
)

router = APIRouter(prefix="/academics", tags=["academics"])


@router.get("", response_model=AcademicRecordListResponse, summary="List academic records")
def read_academics(
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    db: Annotated[Client, Depends(get_student_db_client)],
) -> AcademicRecordListResponse:
    """Return the authenticated student's Class 10 and/or Class 12 records with subjects."""
    return list_academic_records(db, student.user_id)


@router.post(
    "",
    response_model=AcademicRecordResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create academic record",
)
def create_academic(
    payload: AcademicRecordCreate,
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    db: Annotated[Client, Depends(get_student_db_client)],
) -> AcademicRecordResponse:
    """Create a Class 10 or Class 12 academic record (at most one per level)."""
    return create_academic_record(db, student.user_id, payload)


@router.get(
    "/{record_id}",
    response_model=AcademicRecordResponse,
    summary="Get academic record",
)
def read_academic(
    record_id: UUID,
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    db: Annotated[Client, Depends(get_student_db_client)],
) -> AcademicRecordResponse:
    """Return a single academic record with its subjects."""
    return get_academic_record(db, student.user_id, record_id)


@router.patch(
    "/{record_id}",
    response_model=AcademicRecordResponse,
    summary="Update academic record",
)
def patch_academic(
    record_id: UUID,
    payload: AcademicRecordUpdate,
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    db: Annotated[Client, Depends(get_student_db_client)],
) -> AcademicRecordResponse:
    """Partially update an academic record owned by the authenticated student."""
    return update_academic_record(db, student.user_id, record_id, payload)


@router.delete(
    "/{record_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete academic record",
)
def remove_academic(
    record_id: UUID,
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    db: Annotated[Client, Depends(get_student_db_client)],
) -> Response:
    """Delete an academic record (cascades subject_marks; sets discovery_sessions FK to NULL)."""
    delete_academic_record(db, student.user_id, record_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{record_id}/subjects",
    response_model=SubjectMarkResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Add subject mark",
)
def add_subject(
    record_id: UUID,
    payload: SubjectMarkCreate,
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    db: Annotated[Client, Depends(get_student_db_client)],
) -> SubjectMarkResponse:
    """Add a subject mark to an owned academic record and recalculate its aggregate percentage."""
    return create_subject_mark(db, student.user_id, record_id, payload)


@router.patch(
    "/{record_id}/subjects/{subject_id}",
    response_model=SubjectMarkResponse,
    summary="Update subject mark",
)
def patch_subject(
    record_id: UUID,
    subject_id: UUID,
    payload: SubjectMarkUpdate,
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    db: Annotated[Client, Depends(get_student_db_client)],
) -> SubjectMarkResponse:
    """Update a subject mark (e.g., replacing estimated marks) and recalculate aggregate."""
    return update_subject_mark(db, student.user_id, record_id, subject_id, payload)


@router.delete(
    "/{record_id}/subjects/{subject_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete subject mark",
)
def remove_subject(
    record_id: UUID,
    subject_id: UUID,
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    db: Annotated[Client, Depends(get_student_db_client)],
) -> Response:
    """Delete a subject mark and recalculate aggregate percentage."""
    delete_subject_mark(db, student.user_id, record_id, subject_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
