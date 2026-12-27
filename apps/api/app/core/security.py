"""Supabase JWKS-based JWT verification for CareerLens backend authentication."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Any
from urllib.parse import urlparse
from uuid import UUID

import jwt
from fastapi import status
from jwt import InvalidTokenError, PyJWKClient, PyJWKClientConnectionError, PyJWKClientError

from app.core.config import Settings, get_settings
from app.core.errors import AppError

logger = logging.getLogger(__name__)

# Asymmetric algorithms only: rejects 'none' and legacy symmetric HS256 downgrade attempts.
TRUSTED_JWT_ALGORITHMS: tuple[str, ...] = ("ES256", "RS256")
EXPECTED_JWT_AUDIENCE = "authenticated"
EXPECTED_JWT_ROLE = "authenticated"
JWT_LEEWAY_SECONDS = 10
JWKS_CACHE_LIFESPAN_SECONDS = 300
JWKS_REQUEST_TIMEOUT_SECONDS = 5

_WWW_AUTH_BEARER = {"WWW-Authenticate": "Bearer"}


@dataclass(frozen=True, slots=True)
class AuthenticatedStudent:
    """Verified student identity derived exclusively from a validated Supabase JWT."""

    user_id: UUID
    email: str | None
    role: str
    app_metadata: dict[str, Any]
    access_token: str = field(repr=False)


def _normalize_supabase_root_url(raw_url: str) -> str:
    parsed = urlparse(raw_url.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="SERVICE_UNAVAILABLE",
            message="Authentication service is misconfigured.",
        )
    return f"{parsed.scheme}://{parsed.netloc}"


def get_supabase_auth_issuer(settings: Settings) -> str:
    """Return the expected Supabase Auth JWT issuer URL."""
    if not settings.supabase_url:
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="SERVICE_UNAVAILABLE",
            message="Authentication service is not configured.",
        )
    return f"{_normalize_supabase_root_url(settings.supabase_url)}/auth/v1"


def get_supabase_jwks_url(settings: Settings) -> str:
    """Return the Supabase Auth JWKS discovery URL."""
    return f"{get_supabase_auth_issuer(settings)}/.well-known/jwks.json"


@lru_cache(maxsize=4)
def get_jwks_client(jwks_url: str) -> PyJWKClient:
    """Return a cached PyJWKClient configured for key rotation and short timeouts."""
    return PyJWKClient(
        jwks_url,
        cache_keys=True,
        lifespan=JWKS_CACHE_LIFESPAN_SECONDS,
        timeout=JWKS_REQUEST_TIMEOUT_SECONDS,
    )


def _unauthorized(message: str = "Invalid or expired authentication token.") -> AppError:
    return AppError(
        status_code=status.HTTP_401_UNAUTHORIZED,
        code="UNAUTHORIZED",
        message=message,
        headers=_WWW_AUTH_BEARER,
    )


def verify_supabase_jwt(
    token: str,
    settings: Settings | None = None,
    jwks_client: PyJWKClient | None = None,
) -> AuthenticatedStudent:
    """Verify a Supabase access JWT via JWKS and return the verified student identity.

    Validates:
    - Trusted asymmetric signing algorithm (ES256, RS256)
    - Cryptographic signature against Supabase JWKS
    - Issuer (``<SUPABASE_URL>/auth/v1``)
    - Audience (``authenticated``)
    - Expiration (with bounded leeway)
    - Role claim (``authenticated``)
    - Subject claim (valid UUID)

    Never logs raw tokens, Authorization headers, or secrets.
    """
    cleaned_token = token.strip() if isinstance(token, str) else ""
    if not cleaned_token:
        raise _unauthorized("Authentication token is missing.")

    cfg = settings if settings is not None else get_settings()
    issuer = get_supabase_auth_issuer(cfg)
    jwks_url = f"{issuer}/.well-known/jwks.json"

    # Reject untrusted algorithms before triggering any JWKS lookup.
    try:
        header = jwt.get_unverified_header(cleaned_token)
    except InvalidTokenError as exc:
        raise _unauthorized("Invalid authentication token format.") from exc

    algorithm = header.get("alg")
    if algorithm not in TRUSTED_JWT_ALGORITHMS:
        raise _unauthorized("Untrusted authentication token algorithm.")

    client = jwks_client if jwks_client is not None else get_jwks_client(jwks_url)
    try:
        signing_key = client.get_signing_key_from_jwt(cleaned_token)
    except PyJWKClientConnectionError as exc:
        logger.error("Failed to reach Supabase JWKS endpoint (error_type=%s)", type(exc).__name__)
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="SERVICE_UNAVAILABLE",
            message="Authentication verification service is temporarily unavailable.",
        ) from exc
    except PyJWKClientError as exc:
        raise _unauthorized("Authentication token signing key could not be verified.") from exc

    try:
        payload = jwt.decode(
            cleaned_token,
            signing_key.key,
            algorithms=list(TRUSTED_JWT_ALGORITHMS),
            audience=EXPECTED_JWT_AUDIENCE,
            issuer=issuer,
            leeway=JWT_LEEWAY_SECONDS,
            options={"require": ["exp", "iss", "aud", "sub"]},
        )
    except InvalidTokenError as exc:
        raise _unauthorized("Invalid or expired authentication token.") from exc

    role = payload.get("role")
    if role != EXPECTED_JWT_ROLE:
        raise _unauthorized("Authentication token role is not permitted.")

    raw_sub = payload.get("sub")
    if not isinstance(raw_sub, str) or not raw_sub.strip():
        raise _unauthorized("Authentication token subject is missing.")

    try:
        user_id = UUID(raw_sub)
    except ValueError as exc:
        raise _unauthorized("Authentication token subject is not a valid UUID.") from exc

    raw_email = payload.get("email")
    email = raw_email if isinstance(raw_email, str) else None

    raw_app_metadata = payload.get("app_metadata")
    app_metadata = dict(raw_app_metadata) if isinstance(raw_app_metadata, dict) else {}

    return AuthenticatedStudent(
        user_id=user_id,
        email=email,
        role=role,
        app_metadata=app_metadata,
        access_token=cleaned_token,
    )
