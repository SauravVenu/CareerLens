"""Comprehensive Step 4 unit tests for adaptive selection engine, service, and Path A/B security."""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import UTC, datetime
from decimal import Decimal
from threading import Lock
from typing import Annotated, Any
from uuid import UUID, uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from postgrest.exceptions import APIError
from pydantic import ValidationError
from supabase import Client

from app.api.dependencies.auth import (
    get_current_student,
    get_privileged_db_client,
    get_student_db_client,
)
from app.core.config import Settings, get_settings
from app.core.errors import AppError, RequestIdMiddleware, register_exception_handlers
from app.core.security import AuthenticatedStudent
from app.schemas.academics import AcademicRecordResponse, SubjectMarkResponse
from app.schemas.discovery import (
    DISCOVERY_DIMENSIONS,
    DiscoveryAnswerSubmitRequest,
    DiscoveryProgressResponse,
    DiscoverySessionCreateRequest,
)
from app.schemas.profile import StudentAttributeResponse, StudentProfileResponse
from app.services.discovery_engine import (
    BRANCH_MATCH_POINTS,
    PROFILE_CONTEXT_POINTS,
    UNCOVERED_DIMENSION_POINTS,
    StudentDiscoveryContext,
    TranscriptQuestionSignal,
    build_student_discovery_context,
    extract_transcript_signals,
    rank_eligible_questions,
    select_next_question,
)
from app.services.discovery_question_bank import (
    QUESTION_BANK,
    QUESTION_BANK_BY_KEY,
    QuestionOptionTemplate,
    QuestionTemplate,
    validate_question_bank,
)
from app.services.discovery_service import (
    abandon_discovery_session,
    complete_discovery_session,
    generate_next_discovery_question,
    get_discovery_session,
    list_discovery_sessions,
    start_discovery_session,
    submit_discovery_answer,
)

# Exact PostgreSQL column-level grants from 0002_security_rls_grants.py
_PATH_A_ALLOWED_QUESTION_UPDATE_COLS = frozenset({"answer_text", "selected_options", "answered_at"})
_PATH_B_ALLOWED_SESSION_UPDATE_COLS = frozenset({"status", "completed_at"})


@dataclass
class _FakePostgrestResponse:
    data: list[dict[str, Any]]
    count: int | None = None


class _DiscoveryInMemoryStore:
    """Thread-safe store enforcing migration 0001–0006 constraints, RLS, and Path A/B SQL grants."""

    def __init__(self) -> None:
        self.lock = Lock()
        self.profiles: dict[str, dict[str, Any]] = {}
        self.attributes: dict[str, dict[str, Any]] = {}
        self.academic_records: dict[str, dict[str, Any]] = {}
        self.subject_marks: dict[str, dict[str, Any]] = {}
        self.sessions: dict[str, dict[str, Any]] = {}
        self.questions: dict[str, dict[str, Any]] = {}
        self.path_b_write_calls: list[tuple[str, str, dict[str, Any], list[tuple[str, Any]]]] = []
        self.on_before_path_b_question_insert: Any = None

    def seed_profile(
        self,
        student_id: UUID,
        *,
        level: str = "12th",
        board: str | None = "CBSE",
        self_description: str | None = None,
    ) -> None:
        now = datetime.now(UTC).isoformat()
        self.profiles[str(student_id)] = {
            "id": str(student_id),
            "full_name": "Aarav Sharma",
            "current_education_level": level,
            "board_or_curriculum": board,
            "self_description": self_description,
            "created_at": now,
            "updated_at": now,
        }

    def seed_attribute(
        self,
        student_id: UUID,
        *,
        attribute_type: str,
        label: str,
        notes: str | None = None,
    ) -> None:
        now = datetime.now(UTC).isoformat()
        attr_id = str(uuid4())
        self.attributes[attr_id] = {
            "id": attr_id,
            "student_id": str(student_id),
            "attribute_type": attribute_type,
            "label": label,
            "notes": notes,
            "created_at": now,
            "updated_at": now,
        }

    def seed_academic_record(
        self,
        student_id: UUID,
        *,
        level: str = "12th",
        stream: str | None = "Science (PCM)",
        subjects: tuple[str, ...] = ("Mathematics", "Physics", "Computer Science"),
    ) -> UUID:
        now = datetime.now(UTC).isoformat()
        record_id = uuid4()
        self.academic_records[str(record_id)] = {
            "id": str(record_id),
            "student_id": str(student_id),
            "education_level": level,
            "completion_status": "completed",
            "stream": stream,
            "board_or_curriculum": "CBSE",
            "academic_year": 2026,
            "overall_percentage": "90.00",
            "created_at": now,
            "updated_at": now,
        }
        for subj_name in subjects:
            subj_id = str(uuid4())
            self.subject_marks[subj_id] = {
                "id": subj_id,
                "academic_record_id": str(record_id),
                "subject_name": subj_name,
                "marks_obtained": "90.00",
                "max_marks": "100.00",
                "created_at": now,
                "updated_at": now,
            }
        return record_id


class _FakeTableQuery:
    def __init__(
        self,
        *,
        store: _DiscoveryInMemoryStore,
        table: str,
        mode: str,
        student_id: str | None = None,
    ) -> None:
        self._store = store
        self._table = table
        self._mode = mode  # "path_a" or "path_b"
        self._student_id = student_id
        self._op: str | None = None
        self._payload: dict[str, Any] | None = None
        self._filters: list[tuple[str, Any]] = []
        self._limit: int | None = None
        self._range: tuple[int, int] | None = None
        self._order_col: str | None = None
        self._order_desc: bool = False
        self._want_count: bool = False

    def select(self, columns: str, *, count: str | None = None) -> _FakeTableQuery:
        self._op = "select"
        self._want_count = count == "exact"
        return self

    def insert(self, payload: dict[str, Any]) -> _FakeTableQuery:
        self._op = "insert"
        self._payload = dict(payload)
        return self

    def update(self, payload: dict[str, Any]) -> _FakeTableQuery:
        self._op = "update"
        self._payload = dict(payload)
        return self

    def eq(self, col: str, val: Any) -> _FakeTableQuery:
        self._filters.append((col, val))
        return self

    def order(self, col: str, *, desc: bool = False) -> _FakeTableQuery:
        self._order_col = col
        self._order_desc = desc
        return self

    def limit(self, n: int) -> _FakeTableQuery:
        self._limit = n
        return self

    def range(self, start: int, end: int) -> _FakeTableQuery:
        self._range = (start, end)
        return self

    def _matches(self, row: dict[str, Any]) -> bool:
        return all(str(row.get(col)) == str(val) for col, val in self._filters)

    def _apply_sort_and_slice(self, rows: list[dict[str, Any]]) -> _FakePostgrestResponse:
        total = len(rows)
        if self._order_col:
            rows = sorted(
                rows,
                key=lambda r: r.get(self._order_col),
                reverse=self._order_desc,
            )
        if self._range is not None:
            start, end = self._range
            rows = rows[start : end + 1]
        if self._limit is not None:
            rows = rows[: self._limit]
        return _FakePostgrestResponse(
            data=[dict(r) for r in rows],
            count=total if self._want_count else None,
        )

    def execute(self) -> _FakePostgrestResponse:
        with self._store.lock:
            now = datetime.now(UTC).isoformat()

            if self._mode == "path_a":
                assert self._student_id is not None
                if self._op != "select" and not (
                    self._table == "discovery_questions" and self._op == "update"
                ):
                    raise APIError(
                        {"code": "42501", "message": f"Path A lacks {self._op} on {self._table}"}
                    )

                if self._table == "student_profiles":
                    rows = [
                        r
                        for r in self._store.profiles.values()
                        if r["id"] == self._student_id and self._matches(r)
                    ]
                    return self._apply_sort_and_slice(rows)

                if self._table == "student_attributes":
                    rows = [
                        r
                        for r in self._store.attributes.values()
                        if r["student_id"] == self._student_id and self._matches(r)
                    ]
                    return self._apply_sort_and_slice(rows)

                if self._table == "academic_records":
                    rows = [
                        r
                        for r in self._store.academic_records.values()
                        if r["student_id"] == self._student_id and self._matches(r)
                    ]
                    return self._apply_sort_and_slice(rows)

                if self._table == "subject_marks":
                    owned_rec_ids = {
                        rid
                        for rid, rec in self._store.academic_records.items()
                        if rec["student_id"] == self._student_id
                    }
                    rows = [
                        r
                        for r in self._store.subject_marks.values()
                        if r["academic_record_id"] in owned_rec_ids and self._matches(r)
                    ]
                    return self._apply_sort_and_slice(rows)

                if self._table == "discovery_sessions":
                    rows = [
                        r
                        for r in self._store.sessions.values()
                        if r["student_id"] == self._student_id and self._matches(r)
                    ]
                    return self._apply_sort_and_slice(rows)

                if self._table == "discovery_questions":
                    owned_session_ids = {
                        sid
                        for sid, s in self._store.sessions.items()
                        if s["student_id"] == self._student_id
                    }
                    if self._op == "select":
                        rows = [
                            r
                            for r in self._store.questions.values()
                            if r["session_id"] in owned_session_ids and self._matches(r)
                        ]
                        return self._apply_sort_and_slice(rows)

                    # Path A UPDATE on discovery_questions (column-grant + RLS + trigger)
                    assert self._payload is not None
                    if not set(self._payload.keys()).issubset(_PATH_A_ALLOWED_QUESTION_UPDATE_COLS):
                        raise APIError(
                            {"code": "42501", "message": "Column permission denied on question"}
                        )
                    updated: list[dict[str, Any]] = []
                    for q in self._store.questions.values():
                        session = self._store.sessions.get(q["session_id"])
                        if (
                            session is not None
                            and session["student_id"] == self._student_id
                            and session["status"] == "in_progress"
                            and self._matches(q)
                        ):
                            q.update(self._payload)
                            q["updated_at"] = now
                            updated.append(dict(q))
                    return _FakePostgrestResponse(data=updated)

            # Path B privileged client execution
            assert self._mode == "path_b"
            if self._op in {"insert", "update"}:
                assert self._payload is not None
                self._store.path_b_write_calls.append(
                    (self._table, self._op, dict(self._payload), list(self._filters))
                )

            if self._table == "discovery_sessions":
                if self._op == "select":
                    rows = [r for r in self._store.sessions.values() if self._matches(r)]
                    return self._apply_sort_and_slice(rows)

                if self._op == "insert":
                    assert self._payload is not None
                    student_id = str(self._payload["student_id"])
                    if student_id not in self._store.profiles:
                        raise APIError({"code": "23503", "message": "FK student_profiles missing"})
                    # Partial unique index uq_discovery_sessions_active_student
                    if self._payload.get("status", "in_progress") == "in_progress" and any(
                        s["student_id"] == student_id and s["status"] == "in_progress"
                        for s in self._store.sessions.values()
                    ):
                        raise APIError(
                            {"code": "23505", "message": "uq_discovery_sessions_active_student"}
                        )
                    sid = str(uuid4())
                    row = {
                        "id": sid,
                        "student_id": student_id,
                        "academic_record_id": self._payload.get("academic_record_id"),
                        "education_level": self._payload["education_level"],
                        "status": self._payload.get("status", "in_progress"),
                        "max_questions": int(self._payload.get("max_questions", 10)),
                        "started_at": now,
                        "completed_at": None,
                        "created_at": now,
                        "updated_at": now,
                    }
                    self._store.sessions[sid] = row
                    return _FakePostgrestResponse(data=[dict(row)])

                if self._op == "update":
                    assert self._payload is not None
                    if not set(self._payload.keys()).issubset(_PATH_B_ALLOWED_SESSION_UPDATE_COLS):
                        raise APIError(
                            {"code": "42501", "message": "service_role column grant violation"}
                        )
                    updated_sessions: list[dict[str, Any]] = []
                    for s in self._store.sessions.values():
                        if self._matches(s):
                            if s["status"] in {"completed", "abandoned"}:
                                raise APIError(
                                    {"code": "P0001", "message": "Terminal session immutable"}
                                )
                            s["status"] = self._payload["status"]
                            s["completed_at"] = (
                                now if self._payload["status"] == "completed" else None
                            )
                            s["updated_at"] = now
                            updated_sessions.append(dict(s))
                    return _FakePostgrestResponse(data=updated_sessions)

            if self._table == "discovery_questions":
                if self._op == "update":
                    raise APIError(
                        {"code": "42501", "message": "service_role lacks UPDATE on questions"}
                    )
                if self._op == "insert":
                    assert self._payload is not None
                    if self._store.on_before_path_b_question_insert is not None:
                        hook = self._store.on_before_path_b_question_insert
                        self._store.on_before_path_b_question_insert = None
                        hook(self._store, self._payload)

                    sid = str(self._payload["session_id"])
                    session = self._store.sessions.get(sid)
                    if session is None:
                        raise APIError({"code": "23503", "message": "session missing"})
                    if session["status"] != "in_progress":
                        raise APIError({"code": "P0001", "message": "session not in_progress"})

                    q_order = int(self._payload["question_order"])
                    q_key = self._payload.get("question_key")
                    for existing in self._store.questions.values():
                        if existing["session_id"] == sid and existing["question_order"] == q_order:
                            raise APIError(
                                {"code": "23505", "message": "uq_discovery_questions_session_order"}
                            )
                        if (
                            q_key is not None
                            and existing["session_id"] == sid
                            and existing.get("question_key") == q_key
                        ):
                            raise APIError(
                                {"code": "23505", "message": "uq_discovery_questions_session_key"}
                            )

                    qid = str(uuid4())
                    q_row = {
                        "id": qid,
                        "session_id": sid,
                        "question_order": q_order,
                        "question_key": q_key,
                        "dimension": self._payload.get("dimension"),
                        "prompt_text": self._payload["prompt_text"],
                        "question_type": self._payload["question_type"],
                        "options": self._payload.get("options"),
                        "answer_text": None,
                        "selected_options": None,
                        "answered_at": None,
                        "created_at": now,
                        "updated_at": now,
                    }
                    self._store.questions[qid] = q_row
                    return _FakePostgrestResponse(data=[dict(q_row)])

            raise AssertionError(f"Unhandled fake query: mode={self._mode} table={self._table}")


class _FakePathAClient:
    def __init__(self, store: _DiscoveryInMemoryStore, student_id: UUID) -> None:
        self._store = store
        self._student_id = str(student_id)

    def table(self, name: str) -> _FakeTableQuery:
        return _FakeTableQuery(
            store=self._store,
            table=name,
            mode="path_a",
            student_id=self._student_id,
        )


class _FakePathBClient:
    def __init__(self, store: _DiscoveryInMemoryStore) -> None:
        self._store = store

    def table(self, name: str) -> _FakeTableQuery:
        return _FakeTableQuery(store=self._store, table=name, mode="path_b")


def _answer_payload_for_question(q: Any) -> DiscoveryAnswerSubmitRequest:
    """Choose a valid non-escape option (or open text) for any generated question."""
    if q.question_type == "open_text":
        return DiscoveryAnswerSubmitRequest(
            answer_text="I enjoy building practical solutions and solving real problems."
        )
    assert q.options
    first_non_escape = next(
        (
            opt.id
            for opt in q.options
            if opt.id not in {"not_sure", "other", "explore_something_else"}
        ),
        q.options[0].id,
    )
    return DiscoveryAnswerSubmitRequest(selected_option_ids=[first_non_escape])


# =============================================================================
# 1. Pure Adaptive Engine Tests (Scoring, Tie-Breaking, Context, Branching)
# =============================================================================


def test_deterministic_scoring_formula_and_tie_breaking() -> None:
    escape_opt = QuestionOptionTemplate(
        id="not_sure",
        label="Not sure",
        signal_tags=("signal:exploratory",),
        is_escape_option=True,
    )
    t_alpha = QuestionTemplate(
        question_key="tie_alpha_style",
        dimension="learning_and_work_style",
        education_applicability="both",
        prompt_text="Alpha learning style question?",
        question_type="single_choice",
        base_priority=80,
        options=(
            QuestionOptionTemplate(id="opt_a", label="Option A", signal_tags=("branch:alpha",)),
            escape_opt,
        ),
    )
    t_beta = QuestionTemplate(
        question_key="tie_beta_activity",
        dimension="activity_interests",
        education_applicability="both",
        prompt_text="Beta activity interest question?",
        question_type="single_choice",
        base_priority=80,
        options=(
            QuestionOptionTemplate(id="opt_b", label="Option B", signal_tags=("branch:beta",)),
            escape_opt,
        ),
    )
    synthetic_bank = (t_alpha, t_beta)
    ctx = StudentDiscoveryContext(education_level="12th")

    # Both have identical total_score (80 + 40 = 120); activity_interests precedes
    # learning_and_work_style in canonical DISCOVERY_DIMENSIONS order.
    ranked_first = rank_eligible_questions(context=ctx, question_bank=synthetic_bank)
    ranked_second = rank_eligible_questions(
        context=ctx,
        question_bank=tuple(reversed(synthetic_bank)),
    )
    assert ranked_first[0].template.question_key == "tie_beta_activity"
    assert ranked_second[0].template.question_key == "tie_beta_activity"
    assert ranked_first[0].total_score == 80 + UNCOVERED_DIMENSION_POINTS


def test_education_level_filtering_excludes_inapplicable_templates() -> None:
    ctx_10 = StudentDiscoveryContext(education_level="10th")
    ctx_12 = StudentDiscoveryContext(education_level="12th")

    ranked_10 = rank_eligible_questions(context=ctx_10)
    ranked_12 = rank_eligible_questions(context=ctx_12)

    assert all(c.template.education_applicability in {"10th", "both"} for c in ranked_10)
    assert all(c.template.education_applicability in {"12th", "both"} for c in ranked_12)
    assert any(c.template.education_applicability == "10th" for c in ranked_10)
    assert any(c.template.education_applicability == "12th" for c in ranked_12)


def test_profile_attributes_and_academic_context_add_15_points_without_false_partial_hits() -> None:
    now = datetime.now(UTC)
    student_id = uuid4()
    profile = StudentProfileResponse(
        id=student_id,
        full_name="Diya Nair",
        current_education_level="12th",
        board_or_curriculum="CBSE",
        self_description="I am smart and started exploring biology and clinical lab work.",
        created_at=now,
        updated_at=now,
    )
    attributes = [
        StudentAttributeResponse(
            id=uuid4(),
            student_id=student_id,
            attribute_type="challenge",
            label="Heavy memorization of textbook chapters",
            notes=None,
            created_at=now,
            updated_at=now,
        ),
        StudentAttributeResponse(
            id=uuid4(),
            student_id=student_id,
            attribute_type="preference",
            label="Hands-on laboratory experiments",
            notes=None,
            created_at=now,
            updated_at=now,
        ),
    ]
    academics = [
        AcademicRecordResponse(
            id=uuid4(),
            student_id=student_id,
            education_level="12th",
            completion_status="pursuing",
            stream="Science (PCB)",
            board_or_curriculum="CBSE",
            academic_year=2027,
            overall_percentage=Decimal("88.50"),
            subjects=[
                SubjectMarkResponse(
                    id=uuid4(),
                    academic_record_id=uuid4(),
                    subject_name="Biology",
                    marks_obtained=Decimal("91"),
                    max_marks=Decimal("100"),
                    created_at=now,
                    updated_at=now,
                )
            ],
            created_at=now,
            updated_at=now,
        )
    ]

    # Suppose the student unlocked BOTH health_bio and creative branches on Q1
    transcript = (
        TranscriptQuestionSignal(
            question_order=1,
            question_key="act_free_project_domains",
            dimension="activity_interests",
            question_type="multi_choice",
            selected_options=("investigate_nature_or_health", "design_visuals_or_stories"),
            is_answered=True,
        ),
    )

    ctx = build_student_discovery_context(
        profile=profile,
        attributes=attributes,
        academic_records=academics,
    )
    ranked_by_key = {
        c.template.question_key: c
        for c in rank_eligible_questions(context=ctx, transcript=transcript)
    }

    # Health follow-up gets +30 (branch) + 15 (biology match)
    health_cand = ranked_by_key["act_health_people_vs_lab"]
    assert health_cand.branch_match_bonus == BRANCH_MATCH_POINTS
    assert health_cand.profile_context_bonus == PROFILE_CONTEXT_POINTS
    assert "biology" in health_cand.matched_context_tags

    # Creative follow-up has 'art' tag, which MUST NOT falsely match 'smart' or 'started'
    creative_cand = ranked_by_key["act_creative_media_vs_product"]
    assert creative_cand.branch_match_bonus == BRANCH_MATCH_POINTS
    assert creative_cand.profile_context_bonus == 0

    # Health follow-up ranks ahead of creative follow-up (125 vs 110) via profile/academic match
    assert health_cand.total_score == creative_cand.total_score + PROFILE_CONTEXT_POINTS

    # Stage 5 'challenge' and 'preference' attributes also award +15 on matching templates
    assert ranked_by_key["sub_draining_tasks_to_avoid"].profile_context_bonus == (
        PROFILE_CONTEXT_POINTS
    )
    assert ranked_by_key["sty_learning_mode_hands_on_vs_concepts"].profile_context_bonus == (
        PROFILE_CONTEXT_POINTS
    )


def test_previous_answer_branching_and_uncovered_dimension_prioritisation() -> None:
    ctx = StudentDiscoveryContext(education_level="12th")
    transcript: list[TranscriptQuestionSignal] = []

    # Before Q1 is answered, all conditional follow-up templates are locked
    initial_ranked_keys = {c.template.question_key for c in rank_eligible_questions(context=ctx)}
    assert "act_tech_software_vs_hardware" not in initial_ranked_keys
    assert "act_health_people_vs_lab" not in initial_ranked_keys

    # Simulate 6 sequential turns picking concrete options; verify all 6 dimensions are
    # explored first (+40 uncovered bonus) and no question_key is ever repeated.
    seen_keys: set[str] = set()
    for order in range(1, 7):
        cand = select_next_question(context=ctx, transcript=transcript, max_questions=10)
        assert cand is not None
        assert cand.template.question_key not in seen_keys
        seen_keys.add(cand.template.question_key)

        selected = (
            ("build_apps_or_devices",)
            if cand.template.question_key == "act_free_project_domains"
            else (
                (cand.template.options[0].id,) if cand.template.question_type != "open_text" else ()
            )
        )
        transcript.append(
            TranscriptQuestionSignal(
                question_order=order,
                question_key=cand.template.question_key,
                dimension=cand.template.dimension,
                question_type=cand.template.question_type,
                selected_options=selected,
                answer_text="Exploring software projects" if not selected else None,
                is_answered=True,
            )
        )

    signals = extract_transcript_signals(transcript)
    assert set(signals.covered_dimensions) == set(DISCOVERY_DIMENSIONS)

    # On Question 7, all 6 dimensions are covered, so the unlocked tech follow-up
    # (+30 branch bonus + 82 base = 112) wins cleanly while unrelated follow-ups remain excluded!
    q7 = select_next_question(context=ctx, transcript=transcript, max_questions=10)
    assert q7 is not None
    assert q7.template.question_key == "act_tech_software_vs_hardware"
    assert q7.branch_match_bonus == BRANCH_MATCH_POINTS
    ranked_q7_keys = {
        c.template.question_key for c in rank_eligible_questions(context=ctx, transcript=transcript)
    }
    assert "act_health_people_vs_lab" not in ranked_q7_keys
    assert "act_creative_media_vs_product" not in ranked_q7_keys


def test_escape_option_handling_escape_only_vs_mixed_concrete_and_escape() -> None:
    ctx = StudentDiscoveryContext(education_level="12th")

    # Case 1: Escape-only selection ('explore_something_else') emits zero narrow branch tags
    escape_only_transcript = (
        TranscriptQuestionSignal(
            question_order=1,
            question_key="act_free_project_domains",
            dimension="activity_interests",
            question_type="multi_choice",
            selected_options=("explore_something_else",),
            is_answered=True,
        ),
    )
    esc_signals = extract_transcript_signals(escape_only_transcript)
    assert esc_signals.active_branch_tags == frozenset()
    assert "signal:pivot_broaden" in esc_signals.escape_only_tags
    assert "act_free_project_domains" in esc_signals.pivoted_question_keys
    esc_ranked_keys = {
        c.template.question_key
        for c in rank_eligible_questions(context=ctx, transcript=escape_only_transcript)
    }
    assert "act_tech_software_vs_hardware" not in esc_ranked_keys

    # Case 2: Mixed concrete + escape selection in multi_choice preserves concrete branch
    # signals while recording the escape selection as a secondary exploration signal.
    mixed_transcript = (
        TranscriptQuestionSignal(
            question_order=1,
            question_key="act_free_project_domains",
            dimension="activity_interests",
            question_type="multi_choice",
            selected_options=("build_apps_or_devices", "not_sure"),
            is_answered=True,
        ),
    )
    mixed_signals = extract_transcript_signals(mixed_transcript)
    assert "branch:tech" in mixed_signals.active_branch_tags
    assert "domain:tech_engineering" in mixed_signals.active_branch_tags
    assert "signal:exploratory" in mixed_signals.secondary_exploration_tags
    assert mixed_signals.escape_only_tags == frozenset()
    mixed_ranked_keys = {
        c.template.question_key
        for c in rank_eligible_questions(context=ctx, transcript=mixed_transcript)
    }
    assert "act_tech_software_vs_hardware" in mixed_ranked_keys


# =============================================================================
# 2. Question-Bank Validator & Progress Schema Invariants
# =============================================================================


def test_question_bank_validator_catches_duplicates_bad_keys_and_unreachable_branches() -> None:
    assert len(validate_question_bank(QUESTION_BANK)) == len(QUESTION_BANK)

    sample = QUESTION_BANK[0]
    with pytest.raises(ValueError, match="Duplicate question_key"):
        validate_question_bank((sample, sample))

    with pytest.raises(ValueError, match="Invalid question_key"):
        validate_question_bank((replace(sample, question_key="Bad-Key!"),))

    with pytest.raises(ValueError, match="invalid dimension"):
        validate_question_bank(
            (replace(sample, dimension="wrong_dim"),)  # type: ignore[arg-type]
        )

    with pytest.raises(ValueError, match="unknown follow-up"):
        validate_question_bank((replace(sample, followup_question_keys=("missing_key_xyz",)),))

    with pytest.raises(ValueError, match="unreachable branch_trigger_tag"):
        validate_question_bank(
            (
                replace(sample, followup_question_keys=()),
                replace(
                    QUESTION_BANK[1],
                    branch_trigger_tags=("branch:never_emitted_anywhere",),
                ),
            )
        )


def test_progress_schema_enforces_cross_field_invariants() -> None:
    with pytest.raises(ValidationError, match="answered_count cannot exceed generated_count"):
        DiscoveryProgressResponse(
            answered_count=4,
            generated_count=3,
            max_questions=8,
            dimensions_covered=[],
            can_complete_early=False,
            is_complete=False,
        )

    with pytest.raises(ValidationError, match="generated_count cannot exceed max_questions"):
        DiscoveryProgressResponse(
            answered_count=5,
            generated_count=7,
            max_questions=6,
            dimensions_covered=[],
            can_complete_early=True,
            is_complete=False,
        )

    with pytest.raises(ValidationError, match="duplicate dimensions"):
        DiscoveryProgressResponse(
            answered_count=2,
            generated_count=2,
            max_questions=6,
            dimensions_covered=["activity_interests", "activity_interests"],
            can_complete_early=False,
            is_complete=False,
        )

    with pytest.raises(ValidationError, match="can_complete_early must be False"):
        DiscoveryProgressResponse(
            answered_count=5,
            generated_count=5,
            max_questions=5,
            dimensions_covered=["activity_interests"],
            can_complete_early=True,
            is_complete=True,
        )


# =============================================================================
# 3. Discovery Service Lifecycle, Limits, Concurrency & Path A / Path B Security
# =============================================================================


def test_session_start_one_unanswered_limit_edit_answer_and_max_question_completion() -> None:
    store = _DiscoveryInMemoryStore()
    student_id = uuid4()
    store.seed_profile(student_id, level="10th")
    rec_id = store.seed_academic_record(
        student_id,
        level="10th",
        stream=None,
        subjects=("Mathematics", "Science", "English"),
    )

    path_a = _FakePathAClient(store, student_id)
    path_b = _FakePathBClient(store)

    state = start_discovery_session(
        path_a,  # type: ignore[arg-type]
        path_b,  # type: ignore[arg-type]
        student_id,
        DiscoverySessionCreateRequest(max_questions=6),
    )
    assert state.status == "in_progress"
    assert state.education_level == "10th"
    assert state.academic_record_id == rec_id
    assert state.progress.generated_count == 1
    assert state.progress.answered_count == 0
    assert state.current_question is not None
    assert state.current_question.question_order == 1

    # Calling generate_next_discovery_question while Q1 is unanswered is idempotent
    same_state = generate_next_discovery_question(
        path_a,  # type: ignore[arg-type]
        path_b,  # type: ignore[arg-type]
        student_id,
        state.id,
    )
    assert same_state.progress.generated_count == 1
    assert same_state.current_question is not None
    assert same_state.current_question.id == state.current_question.id

    # Cannot start a second concurrent active session for the same student
    with pytest.raises(AppError) as dup_exc:
        start_discovery_session(
            path_a,  # type: ignore[arg-type]
            path_b,  # type: ignore[arg-type]
            student_id,
        )
    assert dup_exc.value.status_code == 409
    assert dup_exc.value.code == "ACTIVE_SESSION_EXISTS"

    # Answer Q1..Q5 (with max_questions=6): after Q5, session MUST NOT auto-complete!
    current = state
    for expected_answered in range(1, 6):
        assert current.current_question is not None
        current = submit_discovery_answer(
            path_a,  # type: ignore[arg-type]
            path_b,  # type: ignore[arg-type]
            student_id,
            state.id,
            current.current_question.id,
            _answer_payload_for_question(current.current_question),
        )
        assert current.progress.answered_count == expected_answered

    # After 5 answers with max_questions=6: still in_progress, Q6 offered, can_complete_early=True
    assert current.status == "in_progress"
    assert current.progress.is_complete is False
    assert current.progress.can_complete_early is True
    assert current.progress.generated_count == 6
    assert current.current_question is not None
    assert current.current_question.question_order == 6

    # Editing Q1 while Q6 is unanswered updates Q1 via Path A without generating Q7
    q1 = current.questions[0]
    edited_state = submit_discovery_answer(
        path_a,  # type: ignore[arg-type]
        path_b,  # type: ignore[arg-type]
        student_id,
        state.id,
        q1.id,
        DiscoveryAnswerSubmitRequest(selected_option_ids=["not_sure"]),
    )
    assert edited_state.progress.generated_count == 6
    assert edited_state.questions[0].selected_options == ["not_sure"]
    assert edited_state.current_question is not None
    assert edited_state.current_question.question_order == 6

    # Answering Q6 reaches max_questions=6 and automatically completes the session
    final_state = submit_discovery_answer(
        path_a,  # type: ignore[arg-type]
        path_b,  # type: ignore[arg-type]
        student_id,
        state.id,
        edited_state.current_question.id,
        _answer_payload_for_question(edited_state.current_question),
    )
    assert final_state.status == "completed"
    assert final_state.completed_at is not None
    assert final_state.current_question is None
    assert final_state.progress.answered_count == 6
    assert final_state.progress.is_complete is True
    assert final_state.progress.can_complete_early is False


def test_student_voluntary_early_completion_and_minimum_5_question_guard() -> None:
    store = _DiscoveryInMemoryStore()
    student_id = uuid4()
    store.seed_profile(student_id, level="12th")

    path_a = _FakePathAClient(store, student_id)
    path_b = _FakePathBClient(store)

    state = start_discovery_session(
        path_a,  # type: ignore[arg-type]
        path_b,  # type: ignore[arg-type]
        student_id,
        DiscoverySessionCreateRequest(max_questions=10),
    )

    # Answer 4 questions — early completion must be rejected (< 5 answered)
    for _ in range(4):
        assert state.current_question is not None
        state = submit_discovery_answer(
            path_a,  # type: ignore[arg-type]
            path_b,  # type: ignore[arg-type]
            student_id,
            state.id,
            state.current_question.id,
            _answer_payload_for_question(state.current_question),
        )

    assert state.progress.answered_count == 4
    assert state.progress.can_complete_early is False
    with pytest.raises(AppError) as early_err:
        complete_discovery_session(
            path_a,  # type: ignore[arg-type]
            path_b,  # type: ignore[arg-type]
            student_id,
            state.id,
        )
    assert early_err.value.status_code == 409
    assert early_err.value.code == "INSUFFICIENT_ANSWERS"

    # Answer Question 5 -> Q6 is generated, student voluntarily completes early without answering Q6
    assert state.current_question is not None
    state = submit_discovery_answer(
        path_a,  # type: ignore[arg-type]
        path_b,  # type: ignore[arg-type]
        student_id,
        state.id,
        state.current_question.id,
        _answer_payload_for_question(state.current_question),
    )
    assert state.status == "in_progress"
    assert state.progress.answered_count == 5
    assert state.progress.generated_count == 6
    assert state.progress.can_complete_early is True

    completed = complete_discovery_session(
        path_a,  # type: ignore[arg-type]
        path_b,  # type: ignore[arg-type]
        student_id,
        state.id,
    )
    assert completed.status == "completed"
    assert completed.completed_at is not None
    assert completed.current_question is None
    assert completed.progress.answered_count == 5
    assert completed.progress.generated_count == 6
    assert completed.progress.is_complete is True
    assert completed.progress.can_complete_early is False


def test_session_auto_completes_when_no_eligible_question_templates_remain(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    store = _DiscoveryInMemoryStore()
    student_id = uuid4()
    store.seed_profile(student_id, level="12th")

    path_a = _FakePathAClient(store, student_id)
    path_b = _FakePathBClient(store)

    # Restrict engine's default bank to 2 templates while session max_questions is 8
    tiny_bank = (
        QUESTION_BANK_BY_KEY["sub_curiosity_beyond_marks"],
        QUESTION_BANK_BY_KEY["ref_curiosity_or_dream_project"],
    )
    import app.services.discovery_service as svc_mod

    orig_select = svc_mod.select_next_question

    def _patched_select(**kwargs: Any) -> Any:
        return orig_select(**kwargs, question_bank=tiny_bank)

    monkeypatch.setattr(svc_mod, "select_next_question", _patched_select)

    state = start_discovery_session(
        path_a,  # type: ignore[arg-type]
        path_b,  # type: ignore[arg-type]
        student_id,
        DiscoverySessionCreateRequest(max_questions=8),
    )
    assert state.current_question is not None
    state = submit_discovery_answer(
        path_a,  # type: ignore[arg-type]
        path_b,  # type: ignore[arg-type]
        student_id,
        state.id,
        state.current_question.id,
        _answer_payload_for_question(state.current_question),
    )
    assert state.status == "in_progress"
    assert state.current_question is not None

    # Answering the 2nd (and final available) template exhausts the pool -> auto-completes!
    done = submit_discovery_answer(
        path_a,  # type: ignore[arg-type]
        path_b,  # type: ignore[arg-type]
        student_id,
        state.id,
        state.current_question.id,
        _answer_payload_for_question(state.current_question),
    )
    assert done.status == "completed"
    assert done.current_question is None
    assert done.progress.answered_count == 2
    assert done.progress.generated_count == 2


def test_concurrent_duplicate_question_23505_recovers_by_returning_existing_question() -> None:
    store = _DiscoveryInMemoryStore()
    student_id = uuid4()
    store.seed_profile(student_id, level="12th")

    path_a = _FakePathAClient(store, student_id)
    path_b = _FakePathBClient(store)

    state = start_discovery_session(
        path_a,  # type: ignore[arg-type]
        path_b,  # type: ignore[arg-type]
        student_id,
    )
    assert state.current_question is not None

    # Inject a concurrent winning insert for question_order=2 right before Path B inserts Q2,
    # forcing PostgreSQL error code 23505 on uq_discovery_questions_session_order.
    def _simulate_concurrent_insert(
        backing_store: _DiscoveryInMemoryStore,
        attempted_payload: dict[str, Any],
    ) -> None:
        now = datetime.now(UTC).isoformat()
        winner_id = str(uuid4())
        backing_store.questions[winner_id] = {
            "id": winner_id,
            "session_id": attempted_payload["session_id"],
            "question_order": attempted_payload["question_order"],
            "question_key": attempted_payload["question_key"],
            "dimension": attempted_payload["dimension"],
            "prompt_text": attempted_payload["prompt_text"],
            "question_type": attempted_payload["question_type"],
            "options": attempted_payload["options"],
            "answer_text": None,
            "selected_options": None,
            "answered_at": None,
            "created_at": now,
            "updated_at": now,
        }

    store.on_before_path_b_question_insert = _simulate_concurrent_insert

    recovered_state = submit_discovery_answer(
        path_a,  # type: ignore[arg-type]
        path_b,  # type: ignore[arg-type]
        student_id,
        state.id,
        state.current_question.id,
        _answer_payload_for_question(state.current_question),
    )
    assert recovered_state.progress.generated_count == 2
    assert recovered_state.current_question is not None
    assert recovered_state.current_question.question_order == 2
    assert len(store.questions) == 2


def test_cross_student_ownership_terminal_immutability_and_path_a_b_boundaries() -> None:
    store = _DiscoveryInMemoryStore()
    alice_id = uuid4()
    bob_id = uuid4()
    store.seed_profile(alice_id, level="12th")
    store.seed_profile(bob_id, level="12th")

    alice_path_a = _FakePathAClient(store, alice_id)
    bob_path_a = _FakePathAClient(store, bob_id)
    path_b = _FakePathBClient(store)

    # Rejects accidental reuse of the same client instance for Path A and Path B
    with pytest.raises(AppError) as same_client_err:
        start_discovery_session(
            alice_path_a,  # type: ignore[arg-type]
            alice_path_a,  # type: ignore[arg-type]
            alice_id,
        )
    assert same_client_err.value.status_code == 503

    alice_session = start_discovery_session(
        alice_path_a,  # type: ignore[arg-type]
        path_b,  # type: ignore[arg-type]
        alice_id,
    )
    assert alice_session.current_question is not None
    writes_after_start = len(store.path_b_write_calls)

    # Bob cannot read, answer, advance, complete, or abandon Alice's session,
    # and Path B is NEVER invoked when Path A ownership check fails!
    for action in (
        lambda: get_discovery_session(bob_path_a, bob_id, alice_session.id),  # type: ignore[arg-type]
        lambda: generate_next_discovery_question(
            bob_path_a,  # type: ignore[arg-type]
            path_b,  # type: ignore[arg-type]
            bob_id,
            alice_session.id,
        ),
        lambda: submit_discovery_answer(
            bob_path_a,  # type: ignore[arg-type]
            path_b,  # type: ignore[arg-type]
            bob_id,
            alice_session.id,
            alice_session.current_question.id,  # type: ignore[union-attr]
            _answer_payload_for_question(alice_session.current_question),
        ),
        lambda: complete_discovery_session(
            bob_path_a,  # type: ignore[arg-type]
            path_b,  # type: ignore[arg-type]
            bob_id,
            alice_session.id,
        ),
        lambda: abandon_discovery_session(
            bob_path_a,  # type: ignore[arg-type]
            path_b,  # type: ignore[arg-type]
            bob_id,
            alice_session.id,
        ),
    ):
        with pytest.raises(AppError) as ownership_err:
            action()
        assert ownership_err.value.status_code == 404
        assert ownership_err.value.code == "DISCOVERY_SESSION_NOT_FOUND"

    assert len(store.path_b_write_calls) == writes_after_start

    # Alice abandons her session -> Path B update includes (id, student_id, status='in_progress')
    abandoned = abandon_discovery_session(
        alice_path_a,  # type: ignore[arg-type]
        path_b,  # type: ignore[arg-type]
        alice_id,
        alice_session.id,
    )
    assert abandoned.status == "abandoned"
    assert abandoned.completed_at is None
    assert abandoned.current_question is None

    last_table, last_op, _, last_filters = store.path_b_write_calls[-1]
    assert (last_table, last_op) == ("discovery_sessions", "update")
    assert ("id", str(alice_session.id)) in last_filters
    assert ("student_id", str(alice_id)) in last_filters
    assert ("status", "in_progress") in last_filters

    # Terminal session immutability: abandoned/completed session rejects all mutations
    writes_after_abandon = len(store.path_b_write_calls)
    for terminal_mutation in (
        lambda: submit_discovery_answer(
            alice_path_a,  # type: ignore[arg-type]
            path_b,  # type: ignore[arg-type]
            alice_id,
            alice_session.id,
            alice_session.current_question.id,  # type: ignore[union-attr]
            _answer_payload_for_question(alice_session.current_question),
        ),
        lambda: generate_next_discovery_question(
            alice_path_a,  # type: ignore[arg-type]
            path_b,  # type: ignore[arg-type]
            alice_id,
            alice_session.id,
        ),
        lambda: complete_discovery_session(
            alice_path_a,  # type: ignore[arg-type]
            path_b,  # type: ignore[arg-type]
            alice_id,
            alice_session.id,
        ),
        lambda: abandon_discovery_session(
            alice_path_a,  # type: ignore[arg-type]
            path_b,  # type: ignore[arg-type]
            alice_id,
            alice_session.id,
        ),
    ):
        with pytest.raises(AppError) as term_err:
            terminal_mutation()
        assert term_err.value.status_code == 409
        assert term_err.value.code == "SESSION_ALREADY_TERMINAL"

    assert len(store.path_b_write_calls) == writes_after_abandon

    # Alice can now start a fresh session while her abandoned session remains in history
    fresh_session = start_discovery_session(
        alice_path_a,  # type: ignore[arg-type]
        path_b,  # type: ignore[arg-type]
        alice_id,
    )
    assert fresh_session.id != alice_session.id
    history = list_discovery_sessions(alice_path_a, alice_id)  # type: ignore[arg-type]
    assert history.total == 2


def test_get_privileged_db_client_requires_auth_and_never_forwards_student_jwt(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    priv_key = ec.generate_private_key(ec.SECP256R1())
    pub_key = priv_key.public_key()
    student_id = uuid4()
    supabase_url = "https://placeholder-auth.supabase.co"
    publishable_key = "sb_publishable_test_only_placeholder"
    secret_key = "placeholder-secret-key-for-unit-tests"

    settings = Settings(
        supabase_url=supabase_url,
        supabase_publishable_key=publishable_key,
        supabase_secret_key=secret_key,
    )

    @dataclass
    class _SigningKey:
        key: Any

    class _JWKS:
        def get_signing_key_from_jwt(self, _token: str) -> _SigningKey:
            return _SigningKey(key=pub_key)

    monkeypatch.setattr("app.core.security.get_jwks_client", lambda _url: _JWKS())

    test_app = FastAPI()
    register_exception_handlers(test_app)
    test_app.add_middleware(RequestIdMiddleware)
    test_app.dependency_overrides[get_settings] = lambda: settings

    @test_app.get("/dual-clients-check")
    def dual_check(
        student: Annotated[AuthenticatedStudent, Depends(get_current_student)],
        student_db: Annotated[Client, Depends(get_student_db_client)],
        priv_db: Annotated[Client, Depends(get_privileged_db_client)],
    ) -> dict[str, Any]:
        return {
            "distinct_clients": student_db is not priv_db,
            "path_a_uses_student_jwt": (
                student_db.postgrest.headers["Authorization"] == f"Bearer {student.access_token}"
            ),
            "path_b_excludes_student_jwt": (
                student.access_token not in priv_db.postgrest.headers.get("Authorization", "")
            ),
            "path_b_uses_secret_apikey": priv_db.postgrest.headers["apikey"] == secret_key,
        }

    client = TestClient(test_app)

    # Unauthenticated request cannot resolve get_privileged_db_client
    unauth = client.get("/dual-clients-check")
    assert unauth.status_code == 401

    now_ts = int(datetime.now(UTC).timestamp())
    token = jwt.encode(
        {
            "iat": now_ts,
            "exp": now_ts + 3600,
            "sub": str(student_id),
            "role": "authenticated",
            "aud": "authenticated",
            "iss": f"{supabase_url}/auth/v1",
            "email": "student@example.test",
        },
        priv_key,
        algorithm="ES256",
        headers={"kid": "kid-1"},
    )

    authed = client.get("/dual-clients-check", headers={"Authorization": f"Bearer {token}"})
    assert authed.status_code == 200
    assert authed.json() == {
        "distinct_clients": True,
        "path_a_uses_student_jwt": True,
        "path_b_excludes_student_jwt": True,
        "path_b_uses_secret_apikey": True,
    }
