"""Student profile and attributes routes (/api/v1/profile)."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from supabase import Client

from app.api.dependencies.auth import get_current_student, get_student_db_client
from app.core.security import AuthenticatedStudent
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
from app.services.profile_service import (
    create_student_attribute,
    create_student_profile,
    delete_student_attribute,
    get_student_profile,
    list_student_attributes,
    update_student_attribute,
    update_student_profile,
)

router = APIRouter(prefix="/profile", tags=["profile"])


@router.get("", response_model=StudentProfileResponse, summary="Get student profile")
def read_profile(
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    db: Annotated[Client, Depends(get_student_db_client)],
) -> StudentProfileResponse:
    """Return the authenticated student's profile."""
    return get_student_profile(db, student.user_id)


@router.post(
    "",
    response_model=StudentProfileResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create student profile",
)
def create_profile(
    payload: StudentProfileCreate,
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    db: Annotated[Client, Depends(get_student_db_client)],
) -> StudentProfileResponse:
    """Create the authenticated student's profile using the verified JWT subject."""
    return create_student_profile(db, student.user_id, payload)


@router.patch("", response_model=StudentProfileResponse, summary="Update student profile")
def patch_profile(
    payload: StudentProfileUpdate,
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    db: Annotated[Client, Depends(get_student_db_client)],
) -> StudentProfileResponse:
    """Partially update mutable fields on the authenticated student's profile."""
    return update_student_profile(db, student.user_id, payload)


@router.get(
    "/attributes",
    response_model=StudentAttributeListResponse,
    summary="List student attributes",
)
def read_attributes(
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    db: Annotated[Client, Depends(get_student_db_client)],
    attribute_type: Annotated[AttributeType | None, Query()] = None,
) -> StudentAttributeListResponse:
    """List strengths, weaknesses, interests, and skills for the authenticated student."""
    return list_student_attributes(db, student.user_id, attribute_type=attribute_type)


@router.post(
    "/attributes",
    response_model=StudentAttributeResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create student attribute",
)
def create_attribute(
    payload: StudentAttributeCreate,
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    db: Annotated[Client, Depends(get_student_db_client)],
) -> StudentAttributeResponse:
    """Add a strength, weakness, interest, or skill to the authenticated student's profile."""
    return create_student_attribute(db, student.user_id, payload)


@router.patch(
    "/attributes/{attribute_id}",
    response_model=StudentAttributeResponse,
    summary="Update student attribute",
)
def patch_attribute(
    attribute_id: UUID,
    payload: StudentAttributeUpdate,
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    db: Annotated[Client, Depends(get_student_db_client)],
) -> StudentAttributeResponse:
    """Update an existing attribute owned by the authenticated student."""
    return update_student_attribute(db, student.user_id, attribute_id, payload)


@router.delete(
    "/attributes/{attribute_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete student attribute",
)
def remove_attribute(
    attribute_id: UUID,
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    db: Annotated[Client, Depends(get_student_db_client)],
) -> Response:
    """Delete an attribute owned by the authenticated student."""
    delete_student_attribute(db, student.user_id, attribute_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
