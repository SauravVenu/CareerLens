from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import API_DIR, ENV_FILE, Settings
from app.main import app

client = TestClient(app)


def test_cors_preflight_allows_configured_local_origin() -> None:
    response = client.options(
        "/health",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "Authorization, Content-Type",
        },
    )

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:3000"
    assert response.headers.get("access-control-allow-credentials") == "true"
    allow_headers = response.headers.get("access-control-allow-headers", "").lower()
    assert "authorization" in allow_headers
    assert "content-type" in allow_headers


def test_cors_preflight_rejects_unconfigured_origin() -> None:
    response = client.options(
        "/health",
        headers={
            "Origin": "https://untrusted.example.com",
            "Access-Control-Request-Method": "GET",
        },
    )

    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


def test_env_file_path_resolves_independently_of_working_directory(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    expected_env = API_DIR / ".env"
    assert ENV_FILE == expected_env
    assert ENV_FILE.is_absolute()

    monkeypatch.chdir(tmp_path)
    settings = Settings()

    assert settings.model_config["env_file"] == expected_env
    assert settings.service_name == "careerlens-api"
    assert settings.api_v1_prefix == "/api/v1"


def test_production_rejects_wildcard_cors_origin() -> None:
    with pytest.raises(ValidationError, match="Wildcard"):
        Settings(environment="production", cors_origins=["*"])
