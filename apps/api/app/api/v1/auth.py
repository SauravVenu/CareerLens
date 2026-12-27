"""Authenticated identity route (/api/v1/auth)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends
from supabase import Client

from app.api.dependencies.auth import get_current_student, get_student_db_client
from app.core.security import AuthenticatedStudent
from app.schemas.profile import AuthMeResponse
from app.services.profile_service import check_profile_exists

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/me", response_model=AuthMeResponse, summary="Get authenticated student identity")
def get_auth_me(
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    db: Annotated[Client, Depends(get_student_db_client)],
) -> AuthMeResponse:
    """Return the verified student's identity and whether their profile exists."""
    profile_exists = check_profile_exists(db, student.user_id)
    return AuthMeResponse(
        user_id=student.user_id,
        email=student.email,
        profile_exists=profile_exists,
    )
