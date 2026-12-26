import logging

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings
from app.core.supabase import (
    SupabaseConfigurationError,
    create_privileged_supabase_client,
    create_student_supabase_client,
)
from app.main import app


def test_missing_supabase_config_does_not_break_api_startup() -> None:
    client = TestClient(app)
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_missing_supabase_settings_raise_clear_errors() -> None:
    empty_settings = Settings(
        supabase_url=None,
        supabase_publishable_key=None,
        supabase_secret_key=None,
    )

    with pytest.raises(SupabaseConfigurationError, match="SUPABASE_URL"):
        create_student_supabase_client("placeholder-jwt", settings=empty_settings)

    with pytest.raises(SupabaseConfigurationError, match="SUPABASE_URL"):
        create_privileged_supabase_client(settings=empty_settings)

    url_only = Settings(
        supabase_url="https://placeholder.supabase.co",
        supabase_publishable_key=None,
        supabase_secret_key=None,
    )

    with pytest.raises(SupabaseConfigurationError, match="SUPABASE_PUBLISHABLE_KEY"):
        create_student_supabase_client("placeholder-jwt", settings=url_only)

    with pytest.raises(SupabaseConfigurationError, match="SUPABASE_SECRET_KEY"):
        create_privileged_supabase_client(settings=url_only)


def test_real_sdk_clients_verify_effective_postgrest_headers_and_isolation() -> None:
    settings = Settings(
        supabase_url="https://placeholder.supabase.co",
        supabase_publishable_key="sb_publishable_placeholder_key",
        supabase_secret_key="sb_secret_placeholder_key",
    )

    student_token_a = "verified-student-jwt-a"
    student_token_b = "verified-student-jwt-b"

    client_a = create_student_supabase_client(student_token_a, settings=settings)
    client_b = create_student_supabase_client(student_token_b, settings=settings)
    privileged_client = create_privileged_supabase_client(settings=settings)

    assert client_a is not client_b
    assert client_a is not privileged_client

    # Path A: effective PostgREST Authorization uses student JWT while apikey stays publishable
    headers_a = client_a.postgrest.headers
    assert headers_a["Authorization"] == f"Bearer {student_token_a}"
    assert headers_a["apikey"] == "sb_publishable_placeholder_key"
    assert headers_a["apikey"] != student_token_a

    # Per-request isolation: second student's JWT does not mutate the first client
    headers_b = client_b.postgrest.headers
    assert headers_b["Authorization"] == f"Bearer {student_token_b}"
    assert headers_a["Authorization"] == f"Bearer {student_token_a}"

    # Path B: uses secret key and never receives any student JWT
    headers_priv = privileged_client.postgrest.headers
    assert headers_priv["apikey"] == "sb_secret_placeholder_key"
    assert student_token_a not in headers_priv.get("Authorization", "")
    assert student_token_b not in headers_priv.get("Authorization", "")


def test_path_a_rejects_empty_student_token() -> None:
    settings = Settings(
        supabase_url="https://placeholder.supabase.co",
        supabase_publishable_key="sb_publishable_placeholder_key",
    )
    with pytest.raises(ValueError, match="verified student access token"):
        create_student_supabase_client("   ", settings=settings)


@pytest.mark.parametrize(
    "valid_url",
    [
        "https://placeholder.supabase.co",
        "http://localhost:54321",
        "http://127.0.0.1:54321",
        "http://[::1]:54321",
    ],
)
def test_supabase_url_accepts_https_and_local_http(valid_url: str) -> None:
    settings = Settings(supabase_url=valid_url)
    assert settings.supabase_url == valid_url


@pytest.mark.parametrize(
    "invalid_url",
    [
        "http://placeholder.supabase.co",
        "http://10.0.0.5:54321",
        "ftp://placeholder.supabase.co",
        "not-a-valid-url",
    ],
)
def test_supabase_url_rejects_insecure_or_invalid_urls(invalid_url: str) -> None:
    with pytest.raises(ValidationError):
        Settings(supabase_url=invalid_url)


@pytest.mark.parametrize(
    "url_with_creds",
    [
        "https://admin_user:secret_pass_123@placeholder.supabase.co",
        "http://admin_user:secret_pass_123@localhost:54321",
        "http://admin_user:secret_pass_123@placeholder.supabase.co",
    ],
)
def test_supabase_url_rejects_embedded_credentials_without_leaking(url_with_creds: str) -> None:
    with pytest.raises(ValidationError) as exc_info:
        Settings(supabase_url=url_with_creds)

    # Printed ValidationError omits inputs via hide_input_in_errors=True.
    error_text = str(exc_info.value)
    assert "admin_user" not in error_text
    assert "secret_pass_123" not in error_text

    # Structured error output requires include_input=False to omit original inputs.
    structured_errors = str(exc_info.value.errors(include_input=False))
    structured_json = exc_info.value.json(include_input=False)
    for output in (structured_errors, structured_json):
        assert "admin_user" not in output
        assert "secret_pass_123" not in output


def test_credentials_never_appear_in_repr_errors_or_logs(
    caplog: pytest.LogCaptureFixture,
) -> None:
    pub_marker = "sb_publishable_do_not_leak_999"
    sec_marker = "sb_secret_do_not_leak_999"
    jwt_marker = "jwt_token_do_not_leak_999"

    settings = Settings(
        supabase_url="https://placeholder.supabase.co",
        supabase_publishable_key=pub_marker,
        supabase_secret_key=sec_marker,
    )

    settings_repr = repr(settings)
    assert pub_marker not in settings_repr
    assert sec_marker not in settings_repr

    with caplog.at_level(logging.DEBUG):
        create_student_supabase_client(jwt_marker, settings=settings)
        create_privileged_supabase_client(settings=settings)

    assert pub_marker not in caplog.text
    assert sec_marker not in caplog.text
    assert jwt_marker not in caplog.text
