"""Comprehensive mocked tests for Supabase JWKS JWT verification, auth deps, and error envelope."""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from typing import Annotated, Any
from unittest.mock import MagicMock
from uuid import UUID, uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from jwt import PyJWKClientConnectionError, PyJWKClientError
from pydantic import BaseModel
from supabase import Client

from app.api.dependencies.auth import get_current_student, get_student_db_client
from app.core import security
from app.core.config import Settings, get_settings
from app.core.errors import RequestIdMiddleware, register_exception_handlers
from app.core.security import AuthenticatedStudent, verify_supabase_jwt
from app.main import app as main_app

TEST_SUPABASE_URL = "https://placeholder-auth.supabase.co"
TEST_ISSUER = f"{TEST_SUPABASE_URL}/auth/v1"
TEST_PUBLISHABLE_KEY = "sb_publishable_test_only_placeholder"
TEST_SECRET_KEY = "placeholder-secret-key-for-unit-tests"


@dataclass
class _FakeSigningKey:
    key: Any


class _FakeJWKSClient:
    def __init__(self, key: Any) -> None:
        self._key = key
        self.calls = 0

    def get_signing_key_from_jwt(self, token: str) -> _FakeSigningKey:
        self.calls += 1
        return _FakeSigningKey(key=self._key)


def _test_settings() -> Settings:
    return Settings(
        supabase_url=TEST_SUPABASE_URL,
        supabase_publishable_key=TEST_PUBLISHABLE_KEY,
        supabase_secret_key=TEST_SECRET_KEY,
    )


def _generate_ec_keypair() -> tuple[ec.EllipticCurvePrivateKey, ec.EllipticCurvePublicKey]:
    private_key = ec.generate_private_key(ec.SECP256R1())
    return private_key, private_key.public_key()


def _generate_rsa_keypair() -> tuple[rsa.RSAPrivateKey, rsa.RSAPublicKey]:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    return private_key, private_key.public_key()


def _make_jwt(
    private_key: Any,
    *,
    algorithm: str = "ES256",
    sub: str | None = None,
    role: str | None = "authenticated",
    aud: str | None = "authenticated",
    iss: str | None = TEST_ISSUER,
    exp_offset_seconds: int = 3600,
    email: str | None = "student@example.test",
    app_metadata: dict[str, Any] | None = None,
    extra_claims: dict[str, Any] | None = None,
) -> str:
    now = int(time.time())
    payload: dict[str, Any] = {"iat": now}
    if exp_offset_seconds is not None:
        payload["exp"] = now + exp_offset_seconds
    if sub is not None:
        payload["sub"] = sub
    if role is not None:
        payload["role"] = role
    if aud is not None:
        payload["aud"] = aud
    if iss is not None:
        payload["iss"] = iss
    if email is not None:
        payload["email"] = email
    if app_metadata is not None:
        payload["app_metadata"] = app_metadata
    if extra_claims:
        payload.update(extra_claims)
    return jwt.encode(payload, private_key, algorithm=algorithm, headers={"kid": "test-kid-1"})


def _build_test_app(settings: Settings) -> FastAPI:
    test_app = FastAPI()
    register_exception_handlers(test_app)
    test_app.add_middleware(RequestIdMiddleware)
    test_app.dependency_overrides[get_settings] = lambda: settings

    class _SampleInput(BaseModel):
        secret_field: str

    @test_app.get("/protected/me")
    def protected_me(
        student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
        student_id: str | None = None,  # intentionally ignored spoof attempt
    ) -> dict[str, Any]:
        return {
            "user_id": str(student.user_id),
            "email": student.email,
            "role": student.role,
            "spoof_ignored": student_id,
        }

    @test_app.get("/protected/db")
    def protected_db(
        student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
        db_client: Annotated[Client, Depends(get_student_db_client)],
    ) -> dict[str, str]:
        return {
            "user_id": str(student.user_id),
            "apikey": db_client.postgrest.headers["apikey"],
            "has_student_bearer": str(
                db_client.postgrest.headers["Authorization"] == f"Bearer {student.access_token}"
            ),
        }

    @test_app.post("/validation-check")
    def validation_check(body: _SampleInput) -> dict[str, str]:
        return {"ok": body.secret_field}

    @test_app.get("/boom")
    def boom() -> None:
        raise RuntimeError("sensitive_db_password_should_never_leak")

    return test_app


def _assert_error_envelope(response: Any, *, status_code: int, code: str) -> dict[str, Any]:
    assert response.status_code == status_code
    body = response.json()
    assert set(body.keys()) == {"error", "request_id"}
    assert isinstance(body["request_id"], str) and len(body["request_id"]) > 0
    assert response.headers.get("X-Request-ID") == body["request_id"]
    err = body["error"]
    assert err["code"] == code
    assert isinstance(err["message"], str) and len(err["message"]) > 0
    assert isinstance(err["details"], list)
    return body


def test_valid_es256_jwt_returns_verified_student_and_hides_token_in_repr() -> None:
    priv, pub = _generate_ec_keypair()
    student_id = uuid4()
    token = _make_jwt(
        priv,
        algorithm="ES256",
        sub=str(student_id),
        email="ananya@example.test",
        app_metadata={"provider": "email"},
        extra_claims={"user_metadata": {"role": "admin"}},
    )
    student = verify_supabase_jwt(
        token,
        settings=_test_settings(),
        jwks_client=_FakeJWKSClient(pub),  # type: ignore[arg-type]
    )
    assert student.user_id == student_id
    assert student.email == "ananya@example.test"
    assert student.role == "authenticated"
    assert student.app_metadata == {"provider": "email"}
    assert token not in repr(student)


def test_valid_rs256_jwt_passes_verification() -> None:
    priv, pub = _generate_rsa_keypair()
    student_id = uuid4()
    token = _make_jwt(priv, algorithm="RS256", sub=str(student_id))
    student = verify_supabase_jwt(
        token,
        settings=_test_settings(),
        jwks_client=_FakeJWKSClient(pub),  # type: ignore[arg-type]
    )
    assert student.user_id == student_id


def test_invalid_tokens_rejected_with_401_and_bearer_challenge(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    priv, pub = _generate_ec_keypair()
    other_priv, _ = _generate_ec_keypair()
    settings = _test_settings()
    fake_jwks = _FakeJWKSClient(pub)
    monkeypatch.setattr(security, "get_jwks_client", lambda url: fake_jwks)

    student_id = str(uuid4())
    hs256_token = jwt.encode(
        {
            "sub": student_id,
            "role": "authenticated",
            "aud": "authenticated",
            "iss": TEST_ISSUER,
            "exp": int(time.time()) + 3600,
        },
        "symmetric-secret-key-at-least-32-bytes!",
        algorithm="HS256",
    )
    unsigned_none_token = jwt.encode(
        {
            "sub": student_id,
            "role": "authenticated",
            "aud": "authenticated",
            "iss": TEST_ISSUER,
            "exp": int(time.time()) + 3600,
        },
        None,
        algorithm="none",
    )

    bad_tokens = [
        "not-a-jwt",
        hs256_token,
        unsigned_none_token,
        _make_jwt(other_priv, sub=student_id),  # wrong signature
        _make_jwt(priv, sub=student_id, exp_offset_seconds=-120),  # expired
        _make_jwt(priv, sub=student_id, iss="https://evil.example.com/auth/v1"),  # wrong iss
        _make_jwt(priv, sub=student_id, aud="wrong-audience"),  # wrong aud
        _make_jwt(priv, sub=student_id, role="anon"),  # wrong role
        _make_jwt(priv, sub=student_id, role="service_role"),  # privileged role disallowed
        _make_jwt(priv, sub=student_id, role=None),  # missing role
        _make_jwt(priv, sub="not-a-uuid"),  # invalid UUID sub
        _make_jwt(priv, sub=None),  # missing sub
    ]

    client = TestClient(_build_test_app(settings))
    for bad_token in bad_tokens:
        resp = client.get("/protected/me", headers={"Authorization": f"Bearer {bad_token}"})
        _assert_error_envelope(resp, status_code=401, code="UNAUTHORIZED")
        assert resp.headers.get("WWW-Authenticate") == "Bearer"
        assert bad_token not in resp.text


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Authorization": "Basic dXNlcjpwYXNz"},
        {"Authorization": "Bearer"},
        {"Authorization": "Bearer token-a token-b"},
        {"Authorization": "   "},
    ],
)
def test_missing_or_malformed_authorization_header_returns_401(headers: dict[str, str]) -> None:
    client = TestClient(_build_test_app(_test_settings()))
    resp = client.get("/protected/me", headers=headers)
    _assert_error_envelope(resp, status_code=401, code="UNAUTHORIZED")
    assert resp.headers.get("WWW-Authenticate") == "Bearer"


def test_unknown_kid_returns_401(monkeypatch: pytest.MonkeyPatch) -> None:
    priv, _ = _generate_ec_keypair()
    token = _make_jwt(priv, sub=str(uuid4()))

    failing_jwks = MagicMock()
    failing_jwks.get_signing_key_from_jwt.side_effect = PyJWKClientError("Unable to find key")
    monkeypatch.setattr(security, "get_jwks_client", lambda url: failing_jwks)

    client = TestClient(_build_test_app(_test_settings()))
    resp = client.get("/protected/me", headers={"Authorization": f"Bearer {token}"})
    _assert_error_envelope(resp, status_code=401, code="UNAUTHORIZED")
    assert token not in resp.text


def test_jwks_connection_failure_returns_503_without_leaking_token(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    priv, _ = _generate_ec_keypair()
    token = _make_jwt(priv, sub=str(uuid4()))

    outage_jwks = MagicMock()
    outage_jwks.get_signing_key_from_jwt.side_effect = PyJWKClientConnectionError("timeout")
    monkeypatch.setattr(security, "get_jwks_client", lambda url: outage_jwks)

    client = TestClient(_build_test_app(_test_settings()))
    with caplog.at_level(logging.DEBUG):
        resp = client.get("/protected/me", headers={"Authorization": f"Bearer {token}"})

    _assert_error_envelope(resp, status_code=503, code="SERVICE_UNAVAILABLE")
    assert token not in resp.text
    assert token not in caplog.text
    assert TEST_SECRET_KEY not in caplog.text


def test_missing_supabase_url_returns_503() -> None:
    priv, _ = _generate_ec_keypair()
    token = _make_jwt(priv, sub=str(uuid4()))
    empty_settings = Settings(supabase_url=None)

    client = TestClient(_build_test_app(empty_settings))
    resp = client.get("/protected/me", headers={"Authorization": f"Bearer {token}"})
    _assert_error_envelope(resp, status_code=503, code="SERVICE_UNAVAILABLE")


def test_student_identity_derived_strictly_from_jwt_and_db_client_uses_path_a(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    priv, pub = _generate_ec_keypair()
    real_student_id = uuid4()
    spoofed_student_id = uuid4()
    token = _make_jwt(priv, sub=str(real_student_id))

    monkeypatch.setattr(security, "get_jwks_client", lambda url: _FakeJWKSClient(pub))
    import app.core.supabase as supabase_mod

    privileged_spy = MagicMock(side_effect=AssertionError("Path B must never be called"))
    monkeypatch.setattr(supabase_mod, "create_privileged_supabase_client", privileged_spy)

    client = TestClient(_build_test_app(_test_settings()))

    # Spoofed query param cannot override JWT identity
    me_resp = client.get(
        f"/protected/me?student_id={spoofed_student_id}",
        headers={"Authorization": f"Bearer {token}", "X-Request-ID": "trace-abc-123"},
    )
    assert me_resp.status_code == 200
    assert me_resp.headers["X-Request-ID"] == "trace-abc-123"
    assert me_resp.json()["user_id"] == str(real_student_id)
    assert me_resp.json()["user_id"] != str(spoofed_student_id)

    # Path A client carries verified student JWT and publishable key only
    db_resp = client.get("/protected/db", headers={"Authorization": f"Bearer {token}"})
    assert db_resp.status_code == 200
    data = db_resp.json()
    assert data["user_id"] == str(real_student_id)
    assert data["apikey"] == TEST_PUBLISHABLE_KEY
    assert data["has_student_bearer"] == "True"
    privileged_spy.assert_not_called()


def test_error_envelope_for_404_422_and_500_without_leaking_secrets() -> None:
    # 404 on main app uses standardized envelope
    main_client = TestClient(main_app)
    resp_404 = main_client.get("/does-not-exist", headers={"X-Request-ID": "bad id with spaces"})
    body_404 = _assert_error_envelope(resp_404, status_code=404, code="NOT_FOUND")
    # Invalid inbound request ID is safely replaced with a generated UUID
    UUID(body_404["request_id"])

    test_client = TestClient(_build_test_app(_test_settings()), raise_server_exceptions=False)

    # 422 validation error omits raw input values
    secret_input = "super_secret_input_marker_888"
    resp_422 = test_client.post("/validation-check", json={"secret_field": {"bad": secret_input}})
    body_422 = _assert_error_envelope(resp_422, status_code=422, code="VALIDATION_ERROR")
    assert len(body_422["error"]["details"]) >= 1
    assert secret_input not in resp_422.text

    # 500 internal error hides internal exception details
    resp_500 = test_client.get("/boom")
    _assert_error_envelope(resp_500, status_code=500, code="INTERNAL_ERROR")
    assert "sensitive_db_password_should_never_leak" not in resp_500.text
