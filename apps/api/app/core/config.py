from functools import lru_cache
from ipaddress import ip_address
from pathlib import Path
from urllib.parse import urlparse

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

API_DIR = Path(__file__).resolve().parents[2]
ENV_FILE = API_DIR / ".env"
ALLOWED_POSTGRES_SCHEMES = frozenset(
    {"postgresql", "postgresql+psycopg", "postgresql+psycopg_async"}
)
ALLOWED_HTTP_SCHEMES = frozenset({"http", "https"})


class Settings(BaseSettings):
    """Environment-driven application configuration."""

    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
        # Hides input values in printed ValidationError output; callers serializing
        # structured errors must still pass include_input=False to .errors() / .json().
        hide_input_in_errors=True,
    )

    app_name: str = Field(default="CareerLens API")
    service_name: str = Field(default="careerlens-api")
    app_version: str = Field(default="0.1.0")
    environment: str = Field(default="development")
    api_v1_prefix: str = Field(default="/api/v1")
    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:3000"])
    database_url: str | None = Field(default=None)
    supabase_url: str | None = Field(default=None)
    supabase_publishable_key: SecretStr | None = Field(default=None)
    supabase_secret_key: SecretStr | None = Field(default=None)

    @field_validator("supabase_url", mode="before")
    @classmethod
    def validate_supabase_url(cls, value: str | None) -> str | None:
        """Validate Supabase URL: require HTTPS for non-local hosts, allow HTTP only on loopback."""
        if value is None:
            return None
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                return None
            parsed = urlparse(stripped)
            if parsed.scheme not in ALLOWED_HTTP_SCHEMES or not parsed.hostname:
                raise ValueError("SUPABASE_URL must be a valid http(s) URL with a hostname.")
            if parsed.username is not None or parsed.password is not None:
                raise ValueError("SUPABASE_URL must not contain embedded credentials.")
            if parsed.scheme == "http" and not _is_local_host(parsed.hostname):
                raise ValueError(
                    "SUPABASE_URL must use https for non-local hosts "
                    "(http is permitted only for localhost or loopback addresses)."
                )
            return stripped
        raise ValueError("SUPABASE_URL must be a string.")

    @field_validator("supabase_publishable_key", "supabase_secret_key", mode="before")
    @classmethod
    def normalize_optional_secret(cls, value: str | SecretStr | None) -> str | SecretStr | None:
        """Normalize blank secret strings to None without exposing values."""
        if value is None:
            return None
        if isinstance(value, str):
            stripped = value.strip()
            return stripped or None
        return value

    @field_validator("database_url", mode="before")
    @classmethod
    def validate_database_url(cls, value: str | None) -> str | None:
        """Validate PostgreSQL URL format without exposing credentials in errors."""
        if value is None:
            return None
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                return None
            parsed = urlparse(stripped)
            if parsed.scheme not in ALLOWED_POSTGRES_SCHEMES:
                raise ValueError(
                    "DATABASE_URL must use a supported PostgreSQL scheme "
                    "(postgresql, postgresql+psycopg, or postgresql+psycopg_async)."
                )
            if not parsed.hostname:
                raise ValueError("DATABASE_URL must include a database host.")
            return stripped
        raise ValueError("DATABASE_URL must be a string.")

    @property
    def sqlalchemy_database_url(self) -> str | None:
        """Return a psycopg 3 SQLAlchemy URL normalized for async engine usage."""
        if self.database_url is None:
            return None
        if self.database_url.startswith("postgresql://"):
            return self.database_url.replace("postgresql://", "postgresql+psycopg://", 1)
        return self.database_url

    @model_validator(mode="after")
    def reject_wildcard_cors_in_production(self) -> Settings:
        """Prevent wildcard CORS origins in production environments."""
        if self.environment.lower() == "production" and "*" in self.cors_origins:
            raise ValueError("Wildcard '*' CORS origin is not permitted in production.")
        return self


def _is_local_host(hostname: str) -> bool:
    """Return True if hostname is localhost or a loopback IP address."""
    normalized = hostname.strip().lower().rstrip(".")
    if normalized == "localhost":
        return True
    try:
        return ip_address(normalized).is_loopback
    except ValueError:
        return False


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()
