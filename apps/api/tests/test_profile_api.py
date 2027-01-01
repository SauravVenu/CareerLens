"""Mocked tests for /api/v1/auth/me, /api/v1/profile, and /api/v1/profile/attributes."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime
from threading import Lock
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from postgrest.exceptions import APIError

from app.api.dependencies.auth import get_current_student, get_student_db_client
from app.core.security import AuthenticatedStudent
from app.main import create_app

_GRANTED_PROFILE_UPDATE_COLS = frozenset(
    {"full_name", "current_education_level", "board_or_curriculum", "self_description"}
)


@dataclass
class _FakeResponse:
    data: list[dict[str, Any]]


class _FakeInMemoryStore:
    """Thread-safe in-memory store simulating PostgreSQL constraints and Path A RLS."""

    def __init__(self) -> None:
        self.lock = Lock()
        self.profiles: dict[str, dict[str, Any]] = {}
        self.attributes: dict[str, dict[str, Any]] = {}
        self.last_profile_update_keys: set[str] | None = None
        self.fail_next_with_error: APIError | None = None


class _FakeQueryBuilder:
    def __init__(self, store: _FakeInMemoryStore, owner_id: str, table: str) -> None:
        self._store = store
        self._owner_id = owner_id
        self._table = table
        self._op: str | None = None
        self._payload: dict[str, Any] | None = None
        self._filters: list[tuple[str, Any]] = []
        self._limit: int | None = None

    def select(self, columns: str) -> _FakeQueryBuilder:
        self._op = "select"
        return self

    def insert(self, payload: dict[str, Any]) -> _FakeQueryBuilder:
        self._op = "insert"
        self._payload = dict(payload)
        return self

    def update(self, payload: dict[str, Any]) -> _FakeQueryBuilder:
        self._op = "update"
        self._payload = dict(payload)
        return self

    def delete(self) -> _FakeQueryBuilder:
        self._op = "delete"
        return self

    def eq(self, column: str, value: Any) -> _FakeQueryBuilder:
        self._filters.append((column, value))
        return self

    def limit(self, count: int) -> _FakeQueryBuilder:
        self._limit = count
        return self

    def order(self, column: str, *, desc: bool = False) -> _FakeQueryBuilder:
        return self

    def _matches(self, row: dict[str, Any]) -> bool:
        return all(str(row.get(col)) == str(val) for col, val in self._filters)

    def execute(self) -> _FakeResponse:
        with self._store.lock:
            if self._store.fail_next_with_error is not None:
                err = self._store.fail_next_with_error
                self._store.fail_next_with_error = None
                raise err

            now = datetime.now(UTC).isoformat()

            if self._table == "student_profiles":
                if self._op == "select":
                    rows = [
                        dict(r)
                        for r in self._store.profiles.values()
                        if r["id"] == self._owner_id and self._matches(r)
                    ]
                    return _FakeResponse(rows[: self._limit] if self._limit else rows)

                if self._op == "insert":
                    assert self._payload is not None
                    if self._payload["id"] != self._owner_id:
                        raise APIError({"code": "42501", "message": "RLS violation"})
                    if self._owner_id in self._store.profiles:
                        raise APIError({"code": "23505", "message": "duplicate key"})
                    row = {
                        "id": self._owner_id,
                        "full_name": self._payload["full_name"],
                        "current_education_level": self._payload["current_education_level"],
                        "board_or_curriculum": self._payload.get("board_or_curriculum"),
                        "self_description": self._payload.get("self_description"),
                        "created_at": now,
                        "updated_at": now,
                    }
                    self._store.profiles[self._owner_id] = row
                    return _FakeResponse([dict(row)])

                if self._op == "update":
                    assert self._payload is not None
                    self._store.last_profile_update_keys = set(self._payload.keys())
                    if not set(self._payload.keys()).issubset(_GRANTED_PROFILE_UPDATE_COLS):
                        raise APIError({"code": "42501", "message": "column permission denied"})
                    row = self._store.profiles.get(self._owner_id)
                    if row is None or not self._matches(row):
                        return _FakeResponse([])
                    row.update(self._payload)
                    row["updated_at"] = now
                    return _FakeResponse([dict(row)])

            if self._table == "student_attributes":
                if self._op == "select":
                    rows = [
                        dict(r)
                        for r in self._store.attributes.values()
                        if r["student_id"] == self._owner_id and self._matches(r)
                    ]
                    return _FakeResponse(rows[: self._limit] if self._limit else rows)

                if self._op == "insert":
                    assert self._payload is not None
                    if self._payload["student_id"] != self._owner_id:
                        raise APIError({"code": "42501", "message": "RLS violation"})
                    if self._owner_id not in self._store.profiles:
                        raise APIError({"code": "23503", "message": "fk violation"})
                    for existing in self._store.attributes.values():
                        if (
                            existing["student_id"] == self._owner_id
                            and existing["attribute_type"] == self._payload["attribute_type"]
                            and existing["label"].lower() == self._payload["label"].lower()
                        ):
                            raise APIError({"code": "23505", "message": "duplicate attribute"})
                    attr_id = str(uuid4())
                    row = {
                        "id": attr_id,
                        "student_id": self._owner_id,
                        "attribute_type": self._payload["attribute_type"],
                        "label": self._payload["label"],
                        "notes": self._payload.get("notes"),
                        "created_at": now,
                        "updated_at": now,
                    }
                    self._store.attributes[attr_id] = row
                    return _FakeResponse([dict(row)])

                if self._op == "update":
                    assert self._payload is not None
                    matched = [
                        r
                        for r in self._store.attributes.values()
                        if r["student_id"] == self._owner_id and self._matches(r)
                    ]
                    if not matched:
                        return _FakeResponse([])
                    target = matched[0]
                    new_type = self._payload.get("attribute_type", target["attribute_type"])
                    new_label = self._payload.get("label", target["label"])
                    for existing in self._store.attributes.values():
                        if (
                            existing["id"] != target["id"]
                            and existing["student_id"] == self._owner_id
                            and existing["attribute_type"] == new_type
                            and existing["label"].lower() == new_label.lower()
                        ):
                            raise APIError({"code": "23505", "message": "duplicate attribute"})
                    target.update(self._payload)
                    target["updated_at"] = now
                    return _FakeResponse([dict(target)])

                if self._op == "delete":
                    matched = [
                        r
                        for r in self._store.attributes.values()
                        if r["student_id"] == self._owner_id and self._matches(r)
                    ]
                    if not matched:
                        return _FakeResponse([])
                    deleted = []
                    for r in matched:
                        deleted.append(dict(self._store.attributes.pop(r["id"])))
                    return _FakeResponse(deleted)

            raise AssertionError(f"Unexpected table/op: {self._table}/{self._op}")


class _FakeSupabaseClient:
    def __init__(self, store: _FakeInMemoryStore, owner_id: str) -> None:
        self._store = store
        self._owner_id = owner_id

    def table(self, name: str) -> _FakeQueryBuilder:
        return _FakeQueryBuilder(self._store, self._owner_id, name)


def _make_client_for_student(
    store: _FakeInMemoryStore,
    student_id: UUID,
    email: str = "student@example.test",
) -> TestClient:
    app = create_app()
    student = AuthenticatedStudent(
        user_id=student_id,
        email=email,
        role="authenticated",
        app_metadata={},
        access_token="verified-jwt-placeholder",
    )
    app.dependency_overrides[get_current_student] = lambda: student
    app.dependency_overrides[get_student_db_client] = lambda: _FakeSupabaseClient(
        store, str(student_id)
    )
    return TestClient(app)


def _assert_error(resp: Any, *, status_code: int, code: str) -> dict[str, Any]:
    assert resp.status_code == status_code
    body = resp.json()
    assert set(body.keys()) == {"error", "request_id"}
    assert body["error"]["code"] == code
    assert isinstance(body["error"]["message"], str) and body["error"]["message"]
    assert isinstance(body["error"]["details"], list)
    return body


def test_unauthenticated_requests_rejected_with_401() -> None:
    client = TestClient(create_app())
    attr_id = uuid4()
    endpoints = [
        ("GET", "/api/v1/auth/me"),
        ("GET", "/api/v1/profile"),
        ("POST", "/api/v1/profile"),
        ("PATCH", "/api/v1/profile"),
        ("GET", "/api/v1/profile/attributes"),
        ("POST", "/api/v1/profile/attributes"),
        ("PATCH", f"/api/v1/profile/attributes/{attr_id}"),
        ("DELETE", f"/api/v1/profile/attributes/{attr_id}"),
    ]
    for method, path in endpoints:
        resp = client.request(method, path)
        _assert_error(resp, status_code=401, code="UNAUTHORIZED")
        assert resp.headers.get("WWW-Authenticate") == "Bearer"


def test_auth_me_and_profile_lifecycle_and_column_whitelist() -> None:
    store = _FakeInMemoryStore()
    student_id = uuid4()
    client = _make_client_for_student(store, student_id, email="rohan@example.test")

    # Before profile exists
    me_before = client.get("/api/v1/auth/me")
    assert me_before.status_code == 200
    assert me_before.json() == {
        "user_id": str(student_id),
        "email": "rohan@example.test",
        "profile_exists": False,
    }
    _assert_error(client.get("/api/v1/profile"), status_code=404, code="PROFILE_NOT_FOUND")

    # Create profile (ID comes strictly from JWT subject)
    created = client.post(
        "/api/v1/profile",
        json={
            "full_name": "  Rohan Verma  ",
            "current_education_level": "12th",
            "board_or_curriculum": "CBSE",
            "self_description": "Interested in robotics and AI.",
        },
    )
    assert created.status_code == 201
    data = created.json()
    assert data["id"] == str(student_id)
    assert data["full_name"] == "Rohan Verma"
    assert data["current_education_level"] == "12th"
    assert data["board_or_curriculum"] == "CBSE"

    # auth/me now reflects profile_exists=True
    assert client.get("/api/v1/auth/me").json()["profile_exists"] is True

    # Retrieve profile
    fetched = client.get("/api/v1/profile")
    assert fetched.status_code == 200
    assert fetched.json()["id"] == str(student_id)

    # Partial PATCH updates only granted mutable columns (never id/created_at/updated_at)
    patched = client.patch("/api/v1/profile", json={"board_or_curriculum": "ICSE"})
    assert patched.status_code == 200
    assert patched.json()["board_or_curriculum"] == "ICSE"
    assert store.last_profile_update_keys == {"board_or_curriculum"}


def test_duplicate_and_concurrent_profile_creation_returns_409() -> None:
    store = _FakeInMemoryStore()
    student_id = uuid4()
    client = _make_client_for_student(store, student_id)
    payload = {"full_name": "Meera Nair", "current_education_level": "10th"}

    def _create() -> int:
        return client.post("/api/v1/profile", json=payload).status_code

    with ThreadPoolExecutor(max_workers=4) as pool:
        statuses = list(pool.map(lambda _: _create(), range(4)))

    assert statuses.count(201) == 1
    assert statuses.count(409) == 3

    dup = client.post("/api/v1/profile", json=payload)
    _assert_error(dup, status_code=409, code="PROFILE_ALREADY_EXISTS")


@pytest.mark.parametrize(
    "bad_payload",
    [
        {"id": str(uuid4()), "full_name": "A", "current_education_level": "10th"},
        {"student_id": str(uuid4()), "full_name": "A", "current_education_level": "10th"},
        {"created_at": "2026-01-01T00:00:00Z", "full_name": "A", "current_education_level": "10th"},
        {"full_name": "   ", "current_education_level": "10th"},
        {"full_name": "A", "current_education_level": "11th"},
    ],
)
def test_profile_create_rejects_forbidden_or_invalid_fields(bad_payload: dict[str, Any]) -> None:
    store = _FakeInMemoryStore()
    client = _make_client_for_student(store, uuid4())
    resp = client.post("/api/v1/profile", json=bad_payload)
    _assert_error(resp, status_code=422, code="VALIDATION_ERROR")


@pytest.mark.parametrize(
    "bad_patch",
    [
        {},
        {"id": str(uuid4())},
        {"updated_at": "2026-01-01T00:00:00Z"},
        {"role": "admin"},
        {"full_name": None},
        {"current_education_level": None},
    ],
)
def test_profile_patch_rejects_empty_or_forbidden_payloads(bad_patch: dict[str, Any]) -> None:
    store = _FakeInMemoryStore()
    client = _make_client_for_student(store, uuid4())
    resp = client.patch("/api/v1/profile", json=bad_patch)
    _assert_error(resp, status_code=422, code="VALIDATION_ERROR")


def test_attributes_crud_and_case_insensitive_duplicates() -> None:
    store = _FakeInMemoryStore()
    student_id = uuid4()
    client = _make_client_for_student(store, student_id)

    # Creating attribute before profile exists -> 404 PROFILE_NOT_FOUND
    no_prof = client.post(
        "/api/v1/profile/attributes",
        json={"attribute_type": "skill", "label": "Python"},
    )
    _assert_error(no_prof, status_code=404, code="PROFILE_NOT_FOUND")

    assert (
        client.post(
            "/api/v1/profile",
            json={"full_name": "Ananya", "current_education_level": "12th"},
        ).status_code
        == 201
    )

    # Create attributes across categories
    a1 = client.post(
        "/api/v1/profile/attributes",
        json={"attribute_type": "skill", "label": "Python", "notes": "2 years"},
    )
    assert a1.status_code == 201
    a1_id = a1.json()["id"]

    a2 = client.post(
        "/api/v1/profile/attributes",
        json={"attribute_type": "interest", "label": "Data Science"},
    )
    assert a2.status_code == 201

    # Case-insensitive duplicate rejected with 409
    dup = client.post(
        "/api/v1/profile/attributes",
        json={"attribute_type": "skill", "label": "python"},
    )
    _assert_error(dup, status_code=409, code="ATTRIBUTE_ALREADY_EXISTS")

    # List all & filter by category
    all_resp = client.get("/api/v1/profile/attributes")
    assert all_resp.status_code == 200
    assert all_resp.json()["total"] == 2

    skills_resp = client.get("/api/v1/profile/attributes?attribute_type=skill")
    assert skills_resp.status_code == 200
    assert skills_resp.json()["total"] == 1
    assert skills_resp.json()["items"][0]["label"] == "Python"

    # Update notes & label
    upd = client.patch(
        f"/api/v1/profile/attributes/{a1_id}",
        json={"notes": "3 years + FastAPI"},
    )
    assert upd.status_code == 200
    assert upd.json()["notes"] == "3 years + FastAPI"

    # Empty attribute PATCH rejected
    _assert_error(
        client.patch(f"/api/v1/profile/attributes/{a1_id}", json={}),
        status_code=422,
        code="VALIDATION_ERROR",
    )

    # Delete attribute -> 204, second delete -> 404
    assert client.delete(f"/api/v1/profile/attributes/{a1_id}").status_code == 204
    _assert_error(
        client.delete(f"/api/v1/profile/attributes/{a1_id}"),
        status_code=404,
        code="ATTRIBUTE_NOT_FOUND",
    )


def test_cross_student_isolation_prevents_reading_or_modifying_other_student_data() -> None:
    store = _FakeInMemoryStore()
    student_a = uuid4()
    student_b = uuid4()
    client_a = _make_client_for_student(store, student_a, email="a@example.test")
    client_b = _make_client_for_student(store, student_b, email="b@example.test")

    assert (
        client_a.post(
            "/api/v1/profile",
            json={"full_name": "Student A", "current_education_level": "12th"},
        ).status_code
        == 201
    )
    attr_a = client_a.post(
        "/api/v1/profile/attributes",
        json={"attribute_type": "strength", "label": "Analytical Thinking"},
    )
    assert attr_a.status_code == 201
    attr_a_id = attr_a.json()["id"]

    # Student B cannot see Student A's profile or attributes
    _assert_error(client_b.get("/api/v1/profile"), status_code=404, code="PROFILE_NOT_FOUND")
    assert client_b.get("/api/v1/profile/attributes").json() == {"items": [], "total": 0}
    _assert_error(
        client_b.patch(f"/api/v1/profile/attributes/{attr_a_id}", json={"notes": "hacked"}),
        status_code=404,
        code="ATTRIBUTE_NOT_FOUND",
    )
    _assert_error(
        client_b.delete(f"/api/v1/profile/attributes/{attr_a_id}"),
        status_code=404,
        code="ATTRIBUTE_NOT_FOUND",
    )


def test_unexpected_database_error_does_not_leak_internal_details() -> None:
    store = _FakeInMemoryStore()
    store.fail_next_with_error = APIError(
        {"code": "XX000", "message": "internal_sql_secret_table_details"}
    )
    client = _make_client_for_student(store, uuid4())

    resp = client.get("/api/v1/profile")
    _assert_error(resp, status_code=503, code="SERVICE_UNAVAILABLE")
    assert "internal_sql_secret_table_details" not in resp.text


def test_challenge_and_preference_attributes_crud_filtering_and_validation() -> None:
    store = _FakeInMemoryStore()
    student_a = uuid4()
    student_b = uuid4()
    client_a = _make_client_for_student(store, student_a, email="a@example.test")
    client_b = _make_client_for_student(store, student_b, email="b@example.test")

    assert (
        client_a.post(
            "/api/v1/profile",
            json={"full_name": "Stage 5 Student", "current_education_level": "12th"},
        ).status_code
        == 201
    )

    # Create challenge & preference
    ch = client_a.post(
        "/api/v1/profile/attributes",
        json={
            "attribute_type": "challenge",
            "label": "Time Management",
            "notes": "Balancing boards and entrance prep",
        },
    )
    assert ch.status_code == 201
    ch_id = ch.json()["id"]
    assert ch.json()["attribute_type"] == "challenge"

    pref = client_a.post(
        "/api/v1/profile/attributes",
        json={
            "attribute_type": "preference",
            "label": "Hands-on Labs",
            "notes": "Prefer practical engineering projects",
        },
    )
    assert pref.status_code == 201
    pref_id = pref.json()["id"]
    assert pref.json()["attribute_type"] == "preference"

    # Case-insensitive duplicate rejection within challenge and preference
    _assert_error(
        client_a.post(
            "/api/v1/profile/attributes",
            json={"attribute_type": "challenge", "label": "time management"},
        ),
        status_code=409,
        code="ATTRIBUTE_ALREADY_EXISTS",
    )
    _assert_error(
        client_a.post(
            "/api/v1/profile/attributes",
            json={"attribute_type": "preference", "label": "HANDS-ON LABS"},
        ),
        status_code=409,
        code="ATTRIBUTE_ALREADY_EXISTS",
    )

    # Invalid attribute_type rejected with 422
    _assert_error(
        client_a.post(
            "/api/v1/profile/attributes",
            json={"attribute_type": "hobby", "label": "Chess"},
        ),
        status_code=422,
        code="VALIDATION_ERROR",
    )

    # Retrieve & filter by attribute_type
    ch_list = client_a.get("/api/v1/profile/attributes?attribute_type=challenge")
    assert ch_list.status_code == 200
    assert ch_list.json()["total"] == 1
    assert ch_list.json()["items"][0]["id"] == ch_id

    pref_list = client_a.get("/api/v1/profile/attributes?attribute_type=preference")
    assert pref_list.status_code == 200
    assert pref_list.json()["total"] == 1
    assert pref_list.json()["items"][0]["id"] == pref_id

    # Update challenge & preference
    ch_upd = client_a.patch(
        f"/api/v1/profile/attributes/{ch_id}",
        json={"notes": "Using a weekly study schedule"},
    )
    assert ch_upd.status_code == 200
    assert ch_upd.json()["notes"] == "Using a weekly study schedule"

    pref_upd = client_a.patch(
        f"/api/v1/profile/attributes/{pref_id}",
        json={"label": "Practical Lab Work"},
    )
    assert pref_upd.status_code == 200
    assert pref_upd.json()["label"] == "Practical Lab Work"

    # Cross-student isolation for challenge & preference
    _assert_error(
        client_b.patch(f"/api/v1/profile/attributes/{ch_id}", json={"notes": "hijack"}),
        status_code=404,
        code="ATTRIBUTE_NOT_FOUND",
    )
    _assert_error(
        client_b.delete(f"/api/v1/profile/attributes/{pref_id}"),
        status_code=404,
        code="ATTRIBUTE_NOT_FOUND",
    )

    # Delete challenge & preference
    assert client_a.delete(f"/api/v1/profile/attributes/{ch_id}").status_code == 204
    assert client_a.delete(f"/api/v1/profile/attributes/{pref_id}").status_code == 204
    assert client_a.get("/api/v1/profile/attributes").json() == {"items": [], "total": 0}
