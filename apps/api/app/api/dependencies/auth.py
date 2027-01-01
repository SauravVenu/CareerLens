"""Authentication and student-scoped database client FastAPI dependencies."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Header, status
from supabase import Client

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.security import AuthenticatedStudent, verify_supabase_jwt
from app.core.supabase import (
    SupabaseConfigurationError,
    create_privileged_supabase_client,
    create_student_supabase_client,
)

_WWW_AUTH_BEARER = {"WWW-Authenticate": "Bearer"}


def extract_bearer_token(
    authorization: Annotated[str | None, Header()] = None,
) -> str:
    """Strictly parse a ``Bearer <token>`` Authorization header."""
    if not authorization:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="UNAUTHORIZED",
            message="Missing Authorization header.",
            headers=_WWW_AUTH_BEARER,
        )

    parts = authorization.strip().split()
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1]:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="UNAUTHORIZED",
            message="Authorization header must use the Bearer scheme.",
            headers=_WWW_AUTH_BEARER,
        )
    return parts[1]


def get_current_student(
    token: Annotated[str, Depends(extract_bearer_token)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AuthenticatedStudent:
    """Verify the bearer JWT and return the authenticated student identity."""
    return verify_supabase_jwt(token, settings=settings)


def get_student_db_client(
    student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> Client:
    """Return a fresh per-request Path A Supabase client scoped to the verified student JWT.

    Never uses the privileged Path B secret-key client for student requests.
    """
    try:
        return create_student_supabase_client(student.access_token, settings=settings)
    except SupabaseConfigurationError as exc:
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="SERVICE_UNAVAILABLE",
            message="Database client is not configured.",
        ) from exc


def get_privileged_db_client(
    _student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> Client:
    """Return a separately initialized Path B privileged Supabase client.

    Requires verified student JWT authentication via ``get_current_student`` before
    resolving, while NEVER attaching or forwarding the student's JWT to the Path B
    client. Services must still verify resource ownership and lifecycle state via
    Path A before executing any privileged write.
    """
    try:
        return create_privileged_supabase_client(settings=settings)
    except SupabaseConfigurationError as exc:
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="SERVICE_UNAVAILABLE",
            message="Database client is not configured.",
        ) from exc
