"""Isolated Supabase client factories for CareerLens (Approach A).

- Path A (student-scoped): per-request client using SUPABASE_PUBLISHABLE_KEY and a
  backend-verified student JWT. No mutable auth state is shared across requests.
- Path B (privileged server-side): separately initialized client using
  SUPABASE_SECRET_KEY. Never accepts or forwards a student JWT.
"""

from supabase import Client, ClientOptions, create_client

from app.core.config import Settings, get_settings


class SupabaseConfigurationError(RuntimeError):
    """Raised when required Supabase configuration is missing for a requested client."""


def _require_supabase_url(settings: Settings) -> str:
    if not settings.supabase_url:
        raise SupabaseConfigurationError(
            "SUPABASE_URL is not configured. Set SUPABASE_URL in the backend environment."
        )
    return settings.supabase_url


def create_student_supabase_client(
    verified_access_token: str,
    settings: Settings | None = None,
) -> Client:
    """Create an isolated Path A Supabase client scoped to a verified student JWT.

    Returns a fresh client per request with session persistence and auto-refresh
    disabled so authentication state cannot leak across student requests.
    """
    token = verified_access_token.strip() if isinstance(verified_access_token, str) else ""
    if not token:
        raise ValueError("A verified student access token is required for Path A client creation.")

    cfg = settings if settings is not None else get_settings()
    url = _require_supabase_url(cfg)
    if cfg.supabase_publishable_key is None:
        raise SupabaseConfigurationError(
            "SUPABASE_PUBLISHABLE_KEY is not configured. Set SUPABASE_PUBLISHABLE_KEY "
            "before creating a student-scoped Supabase client."
        )

    options = ClientOptions(
        auto_refresh_token=False,
        persist_session=False,
        headers={"Authorization": f"Bearer {token}"},
    )
    return create_client(url, cfg.supabase_publishable_key.get_secret_value(), options=options)


def create_privileged_supabase_client(settings: Settings | None = None) -> Client:
    """Create a separately initialized Path B server-only privileged Supabase client.

    Uses SUPABASE_SECRET_KEY (bypassing RLS) and never attaches a student JWT.
    Callers must enforce JWT verification, ownership, and authorization checks
    in FastAPI before executing any Path B operation.
    """
    cfg = settings if settings is not None else get_settings()
    url = _require_supabase_url(cfg)
    if cfg.supabase_secret_key is None:
        raise SupabaseConfigurationError(
            "SUPABASE_SECRET_KEY is not configured. Set SUPABASE_SECRET_KEY "
            "before creating a privileged Supabase client."
        )

    options = ClientOptions(
        auto_refresh_token=False,
        persist_session=False,
    )
    return create_client(url, cfg.supabase_secret_key.get_secret_value(), options=options)
