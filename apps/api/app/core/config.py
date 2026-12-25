from functools import lru_cache
from pathlib import Path

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

API_DIR = Path(__file__).resolve().parents[2]
ENV_FILE = API_DIR / ".env"


class Settings(BaseSettings):
    """Environment-driven application configuration."""

    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = Field(default="CareerLens API")
    service_name: str = Field(default="careerlens-api")
    app_version: str = Field(default="0.1.0")
    environment: str = Field(default="development")
    api_v1_prefix: str = Field(default="/api/v1")
    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:3000"])

    @model_validator(mode="after")
    def reject_wildcard_cors_in_production(self) -> Settings:
        """Prevent wildcard CORS origins in production environments."""
        if self.environment.lower() == "production" and "*" in self.cors_origins:
            raise ValueError("Wildcard '*' CORS origin is not permitted in production.")
        return self


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()
