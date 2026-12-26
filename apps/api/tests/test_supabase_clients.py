import logging
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from app.core import supabase as supabase_module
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


def test_path_a_and_path_b_use_separate_credentials_and_isolate_tokens(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    mock_create_client = MagicMock(side_effect=[MagicMock(name="path_a"), MagicMock(name="path_b")])
    monkeypatch.setattr(supabase_module, "create_client", mock_create_client)

    settings = Settings(
        supabase_url="https://placeholder.supabase.co",
        supabase_publishable_key="sb_publishable_placeholder_key",
        supabase_secret_key="sb_secret_placeholder_key",
    )

    student_token = "verified-student-jwt-placeholder"
    student_client = create_student_supabase_client(student_token, settings=settings)
    privileged_client = create_privileged_supabase_client(settings=settings)

    assert student_client is not privileged_client
    assert mock_create_client.call_count == 2

    # Path A: publishable key + student JWT in Authorization header, no persistence/refresh
    path_a_args, path_a_kwargs = mock_create_client.call_args_list[0]
    assert path_a_args == ("https://placeholder.supabase.co", "sb_publishable_placeholder_key")
    path_a_opts = path_a_kwargs["options"]
    assert path_a_opts.auto_refresh_token is False
    assert path_a_opts.persist_session is False
    assert path_a_opts.headers.get("Authorization") == f"Bearer {student_token}"

    # Path B: secret key only, no student JWT attached, no persistence/refresh
    path_b_args, path_b_kwargs = mock_create_client.call_args_list[1]
    assert path_b_args == ("https://placeholder.supabase.co", "sb_secret_placeholder_key")
    path_b_opts = path_b_kwargs["options"]
    assert path_b_opts.auto_refresh_token is False
    assert path_b_opts.persist_session is False
    assert "Authorization" not in (path_b_opts.headers or {})


def test_path_a_rejects_empty_student_token() -> None:
    settings = Settings(
        supabase_url="https://placeholder.supabase.co",
        supabase_publishable_key="sb_publishable_placeholder_key",
    )
    with pytest.raises(ValueError, match="verified student access token"):
        create_student_supabase_client("   ", settings=settings)


def test_credentials_never_appear_in_repr_errors_or_logs(
    monkeypatch: pytest.MonkeyPatch,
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

    monkeypatch.setattr(supabase_module, "create_client", MagicMock(return_value=MagicMock()))
    with caplog.at_level(logging.DEBUG):
        create_student_supabase_client(jwt_marker, settings=settings)
        create_privileged_supabase_client(settings=settings)

    assert pub_marker not in caplog.text
    assert sec_marker not in caplog.text
    assert jwt_marker not in caplog.text
