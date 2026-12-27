"""Mocked tests for /api/v1/academics and subject marks endpoints."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from threading import Lock
from typing import Any
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from postgrest.exceptions import APIError

from app.api.dependencies.auth import get_current_student, get_student_db_client
from app.core.security import AuthenticatedStudent
from app.main import create_app
from app.services.academics_service import compute_overall_percentage


@dataclass
class _FakeResponse:
    data: list[dict[str, Any]]


class _FakeAcademicsStore:
    def __init__(self) -> None:
        self.lock = Lock()
        self.profiles: set[str] = set()
        self.records: dict[str, dict[str, Any]] = {}
        self.subjects: dict[str, dict[str, Any]] = {}

    def trigger_recalculate(self, record_id: str) -> None:
        """Mirror PostgreSQL trg_subject_marks_recalculate_aggregate on subject_marks."""
        rec = self.records.get(record_id)
        if rec is None:
            return
        rows = [s for s in self.subjects.values() if s["academic_record_id"] == record_id]
        pct = compute_overall_percentage(rows)
        rec["overall_percentage"] = str(pct) if pct is not None else None


class _FakeQueryBuilder:
    def __init__(self, store: _FakeAcademicsStore, owner_id: str, table: str) -> None:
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

    def _owns_record(self, record_id: str) -> bool:
        rec = self._store.records.get(record_id)
        return rec is not None and rec["student_id"] == self._owner_id

    def execute(self) -> _FakeResponse:
        with self._store.lock:
            return self._execute_locked()

    def _execute_locked(self) -> _FakeResponse:
        now = datetime.now(UTC).isoformat()

        if self._table == "academic_records":
            if self._op == "select":
                rows = [
                    dict(r)
                    for r in self._store.records.values()
                    if r["student_id"] == self._owner_id and self._matches(r)
                ]
                return _FakeResponse(rows[: self._limit] if self._limit else rows)

            if self._op == "insert":
                assert self._payload is not None
                if self._owner_id not in self._store.profiles:
                    raise APIError({"code": "23503", "message": "fk violation"})
                for existing in self._store.records.values():
                    if (
                        existing["student_id"] == self._owner_id
                        and existing["education_level"] == self._payload["education_level"]
                    ):
                        raise APIError({"code": "23505", "message": "duplicate level"})
                rec_id = str(uuid4())
                row = {
                    "id": rec_id,
                    "student_id": self._owner_id,
                    "education_level": self._payload["education_level"],
                    "completion_status": self._payload["completion_status"],
                    "stream": self._payload.get("stream"),
                    "board_or_curriculum": self._payload.get("board_or_curriculum"),
                    "academic_year": self._payload.get("academic_year"),
                    "overall_percentage": self._payload.get("overall_percentage"),
                    "created_at": now,
                    "updated_at": now,
                }
                self._store.records[rec_id] = row
                return _FakeResponse([dict(row)])

            if self._op == "update":
                assert self._payload is not None
                matched = [
                    r
                    for r in self._store.records.values()
                    if r["student_id"] == self._owner_id and self._matches(r)
                ]
                if not matched:
                    return _FakeResponse([])
                target = matched[0]
                target.update(self._payload)
                target["updated_at"] = now
                return _FakeResponse([dict(target)])

            if self._op == "delete":
                matched = [
                    r
                    for r in self._store.records.values()
                    if r["student_id"] == self._owner_id and self._matches(r)
                ]
                if not matched:
                    return _FakeResponse([])
                deleted = []
                for r in matched:
                    rec_id = r["id"]
                    deleted.append(dict(self._store.records.pop(rec_id)))
                    for sid in [
                        k
                        for k, v in self._store.subjects.items()
                        if v["academic_record_id"] == rec_id
                    ]:
                        self._store.subjects.pop(sid)
                return _FakeResponse(deleted)

        if self._table == "subject_marks":
            if self._op == "select":
                rows = [
                    dict(s)
                    for s in self._store.subjects.values()
                    if self._owns_record(s["academic_record_id"]) and self._matches(s)
                ]
                return _FakeResponse(rows[: self._limit] if self._limit else rows)

            if self._op == "insert":
                assert self._payload is not None
                rec_id = self._payload["academic_record_id"]
                if not self._owns_record(rec_id):
                    raise APIError({"code": "42501", "message": "RLS violation"})
                for existing in self._store.subjects.values():
                    if (
                        existing["academic_record_id"] == rec_id
                        and existing["subject_name"].lower()
                        == self._payload["subject_name"].lower()
                    ):
                        raise APIError({"code": "23505", "message": "duplicate subject"})
                sub_id = str(uuid4())
                row = {
                    "id": sub_id,
                    "academic_record_id": rec_id,
                    "subject_name": self._payload["subject_name"],
                    "marks_obtained": self._payload["marks_obtained"],
                    "max_marks": self._payload["max_marks"],
                    "created_at": now,
                    "updated_at": now,
                }
                self._store.subjects[sub_id] = row
                self._store.trigger_recalculate(rec_id)
                return _FakeResponse([dict(row)])

            if self._op == "update":
                assert self._payload is not None
                matched = [
                    s
                    for s in self._store.subjects.values()
                    if self._owns_record(s["academic_record_id"]) and self._matches(s)
                ]
                if not matched:
                    return _FakeResponse([])
                target = matched[0]
                old_rec_id = target["academic_record_id"]
                new_rec_id = self._payload.get("academic_record_id", old_rec_id)
                new_name = self._payload.get("subject_name", target["subject_name"])
                for existing in self._store.subjects.values():
                    if (
                        existing["id"] != target["id"]
                        and existing["academic_record_id"] == new_rec_id
                        and existing["subject_name"].lower() == new_name.lower()
                    ):
                        raise APIError({"code": "23505", "message": "duplicate subject"})
                target.update(self._payload)
                target["updated_at"] = now
                for affected in sorted({old_rec_id, new_rec_id}):
                    self._store.trigger_recalculate(affected)
                return _FakeResponse([dict(target)])

            if self._op == "delete":
                matched = [
                    s
                    for s in self._store.subjects.values()
                    if self._owns_record(s["academic_record_id"]) and self._matches(s)
                ]
                if not matched:
                    return _FakeResponse([])
                deleted = [dict(self._store.subjects.pop(s["id"])) for s in matched]
                for row in deleted:
                    self._store.trigger_recalculate(row["academic_record_id"])
                return _FakeResponse(deleted)

        raise AssertionError(f"Unexpected table/op: {self._table}/{self._op}")


class _FakeSupabaseClient:
    def __init__(self, store: _FakeAcademicsStore, owner_id: str) -> None:
        self._store = store
        self._owner_id = owner_id

    def table(self, name: str) -> _FakeQueryBuilder:
        return _FakeQueryBuilder(self._store, self._owner_id, name)


def _make_client(store: _FakeAcademicsStore, student_id: UUID) -> TestClient:
    app = create_app()
    student = AuthenticatedStudent(
        user_id=student_id,
        email="student@example.test",
        role="authenticated",
        app_metadata={},
        access_token="verified-jwt-placeholder",
    )
    app.dependency_overrides[get_current_student] = lambda: student
    app.dependency_overrides[get_student_db_client] = lambda: _FakeSupabaseClient(
        store, str(student_id)
    )
    return TestClient(app)


def _assert_error(resp: Any, *, status_code: int, code: str) -> None:
    assert resp.status_code == status_code
    body = resp.json()
    assert set(body.keys()) == {"error", "request_id"}
    assert body["error"]["code"] == code


def test_all_academic_endpoints_require_authentication() -> None:
    client = TestClient(create_app())
    rid, sid = uuid4(), uuid4()
    endpoints = [
        ("GET", "/api/v1/academics"),
        ("POST", "/api/v1/academics"),
        ("GET", f"/api/v1/academics/{rid}"),
        ("PATCH", f"/api/v1/academics/{rid}"),
        ("DELETE", f"/api/v1/academics/{rid}"),
        ("POST", f"/api/v1/academics/{rid}/subjects"),
        ("PATCH", f"/api/v1/academics/{rid}/subjects/{sid}"),
        ("DELETE", f"/api/v1/academics/{rid}/subjects/{sid}"),
    ]
    for method, path in endpoints:
        _assert_error(client.request(method, path), status_code=401, code="UNAUTHORIZED")


def test_decimal_aggregate_calculation_precision() -> None:
    assert compute_overall_percentage([]) is None
    assert compute_overall_percentage(
        [
            {"marks_obtained": "85", "max_marks": "100"},
            {"marks_obtained": "47", "max_marks": "50"},
        ]
    ) == Decimal("88.00")
    assert compute_overall_percentage([{"marks_obtained": "2", "max_marks": "3"}]) == Decimal(
        "66.67"
    )


def test_class_10_and_12_coexist_and_duplicate_level_rejected() -> None:
    store = _FakeAcademicsStore()
    student_id = uuid4()
    store.profiles.add(str(student_id))
    client = _make_client(store, student_id)

    r10 = client.post(
        "/api/v1/academics",
        json={
            "education_level": "10th",
            "completion_status": "completed",
            "board_or_curriculum": "CBSE",
            "academic_year": 2024,
        },
    )
    assert r10.status_code == 201
    assert r10.json()["overall_percentage"] is None
    assert r10.json()["subjects"] == []

    r12 = client.post(
        "/api/v1/academics",
        json={
            "education_level": "12th",
            "completion_status": "pursuing",
            "stream": "Science",
            "board_or_curriculum": "CBSE",
            "academic_year": 2026,
        },
    )
    assert r12.status_code == 201
    assert r12.json()["completion_status"] == "pursuing"
    assert r12.json()["overall_percentage"] is None

    # Duplicate 10th rejected with 409
    dup = client.post(
        "/api/v1/academics",
        json={"education_level": "10th", "completion_status": "completed"},
    )
    _assert_error(dup, status_code=409, code="ACADEMIC_RECORD_ALREADY_EXISTS")

    listed = client.get("/api/v1/academics")
    assert listed.status_code == 200
    assert listed.json()["total"] == 2


def test_subject_crud_recalculates_aggregate_and_handles_empty_list() -> None:
    store = _FakeAcademicsStore()
    student_id = uuid4()
    store.profiles.add(str(student_id))
    client = _make_client(store, student_id)

    rec = client.post(
        "/api/v1/academics",
        json={"education_level": "12th", "completion_status": "pursuing"},
    ).json()
    rid = rec["id"]

    # Add two subjects (estimated marks) -> 80/100 + 40/50 = 120/150 = 80.00%
    s1 = client.post(
        f"/api/v1/academics/{rid}/subjects",
        json={"subject_name": "Mathematics", "marks_obtained": "80", "max_marks": "100"},
    )
    assert s1.status_code == 201
    s1_id = s1.json()["id"]

    s2 = client.post(
        f"/api/v1/academics/{rid}/subjects",
        json={"subject_name": "Physics", "marks_obtained": "40", "max_marks": "50"},
    )
    assert s2.status_code == 201
    s2_id = s2.json()["id"]

    fetched = client.get(f"/api/v1/academics/{rid}").json()
    assert fetched["overall_percentage"] == "80.00"
    assert len(fetched["subjects"]) == 2

    # Edit estimated marks when official results publish -> 95/100 + 40/50 = 135/150 = 90.00%
    upd = client.patch(
        f"/api/v1/academics/{rid}/subjects/{s1_id}",
        json={"marks_obtained": "95"},
    )
    assert upd.status_code == 200
    assert client.get(f"/api/v1/academics/{rid}").json()["overall_percentage"] == "90.00"

    # Update completion_status to completed
    done = client.patch(f"/api/v1/academics/{rid}", json={"completion_status": "completed"})
    assert done.status_code == 200
    assert done.json()["completion_status"] == "completed"
    assert done.json()["overall_percentage"] == "90.00"

    # Delete s2 -> only 95/100 remains -> 95.00%
    assert client.delete(f"/api/v1/academics/{rid}/subjects/{s2_id}").status_code == 204
    assert client.get(f"/api/v1/academics/{rid}").json()["overall_percentage"] == "95.00"

    # Delete last subject -> overall_percentage returns to None (not 0.00)
    assert client.delete(f"/api/v1/academics/{rid}/subjects/{s1_id}").status_code == 204
    empty_rec = client.get(f"/api/v1/academics/{rid}").json()
    assert empty_rec["overall_percentage"] is None
    assert empty_rec["subjects"] == []


def test_invalid_marks_duplicate_subjects_and_forbidden_fields_rejected() -> None:
    store = _FakeAcademicsStore()
    student_id = uuid4()
    store.profiles.add(str(student_id))
    client = _make_client(store, student_id)

    # Client-supplied overall_percentage or student_id rejected
    _assert_error(
        client.post(
            "/api/v1/academics",
            json={"education_level": "10th", "overall_percentage": "99.99"},
        ),
        status_code=422,
        code="VALIDATION_ERROR",
    )

    rid = client.post(
        "/api/v1/academics",
        json={"education_level": "10th", "completion_status": "completed"},
    ).json()["id"]

    # Invalid marks on create
    for bad in [
        {"subject_name": "   ", "marks_obtained": "50", "max_marks": "100"},
        {"subject_name": "Math", "marks_obtained": "-1", "max_marks": "100"},
        {"subject_name": "Math", "marks_obtained": "0", "max_marks": "0"},
        {"subject_name": "Math", "marks_obtained": "101", "max_marks": "100"},
    ]:
        _assert_error(
            client.post(f"/api/v1/academics/{rid}/subjects", json=bad),
            status_code=422,
            code="VALIDATION_ERROR",
        )

    sub_id = client.post(
        f"/api/v1/academics/{rid}/subjects",
        json={"subject_name": "Mathematics", "marks_obtained": "80", "max_marks": "100"},
    ).json()["id"]

    # Case-insensitive duplicate subject -> 409
    _assert_error(
        client.post(
            f"/api/v1/academics/{rid}/subjects",
            json={"subject_name": "mathematics", "marks_obtained": "70", "max_marks": "100"},
        ),
        status_code=409,
        code="SUBJECT_ALREADY_EXISTS",
    )

    # Partial PATCH exceeding existing max_marks -> 422
    _assert_error(
        client.patch(f"/api/v1/academics/{rid}/subjects/{sub_id}", json={"marks_obtained": "120"}),
        status_code=422,
        code="VALIDATION_ERROR",
    )


def test_cross_student_access_prevented_for_academics_and_subjects() -> None:
    store = _FakeAcademicsStore()
    student_a, student_b = uuid4(), uuid4()
    store.profiles.update({str(student_a), str(student_b)})
    client_a = _make_client(store, student_a)
    client_b = _make_client(store, student_b)

    rid = client_a.post(
        "/api/v1/academics",
        json={"education_level": "10th", "completion_status": "completed"},
    ).json()["id"]
    sid = client_a.post(
        f"/api/v1/academics/{rid}/subjects",
        json={"subject_name": "Science", "marks_obtained": "90", "max_marks": "100"},
    ).json()["id"]

    assert client_b.get("/api/v1/academics").json() == {"items": [], "total": 0}
    _assert_error(
        client_b.get(f"/api/v1/academics/{rid}"), status_code=404, code="ACADEMIC_RECORD_NOT_FOUND"
    )
    _assert_error(
        client_b.patch(f"/api/v1/academics/{rid}", json={"stream": "Arts"}),
        status_code=404,
        code="ACADEMIC_RECORD_NOT_FOUND",
    )
    _assert_error(
        client_b.delete(f"/api/v1/academics/{rid}"),
        status_code=404,
        code="ACADEMIC_RECORD_NOT_FOUND",
    )
    _assert_error(
        client_b.post(
            f"/api/v1/academics/{rid}/subjects",
            json={"subject_name": "English", "marks_obtained": "80", "max_marks": "100"},
        ),
        status_code=404,
        code="ACADEMIC_RECORD_NOT_FOUND",
    )
    _assert_error(
        client_b.patch(f"/api/v1/academics/{rid}/subjects/{sid}", json={"marks_obtained": "10"}),
        status_code=404,
        code="ACADEMIC_RECORD_NOT_FOUND",
    )
    _assert_error(
        client_b.delete(f"/api/v1/academics/{rid}/subjects/{sid}"),
        status_code=404,
        code="ACADEMIC_RECORD_NOT_FOUND",
    )


def test_concurrent_subject_writes_keep_stored_aggregate_consistent() -> None:
    store = _FakeAcademicsStore()
    student_id = uuid4()
    store.profiles.add(str(student_id))
    client = _make_client(store, student_id)

    rid = client.post(
        "/api/v1/academics",
        json={"education_level": "12th", "completion_status": "pursuing"},
    ).json()["id"]

    subjects = [
        ("Mathematics", "90", "100"),
        ("Physics", "80", "100"),
        ("Chemistry", "70", "100"),
        ("English", "80", "100"),
    ]

    def _add(item: tuple[str, str, str]) -> int:
        name, obtained, max_m = item
        return client.post(
            f"/api/v1/academics/{rid}/subjects",
            json={"subject_name": name, "marks_obtained": obtained, "max_marks": max_m},
        ).status_code

    with ThreadPoolExecutor(max_workers=4) as pool:
        statuses = list(pool.map(_add, subjects))

    assert statuses == [201, 201, 201, 201]
    assert store.records[rid]["overall_percentage"] == "80.00"
    assert client.get(f"/api/v1/academics/{rid}").json()["overall_percentage"] == "80.00"
