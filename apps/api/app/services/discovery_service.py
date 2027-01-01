"""Service-layer orchestration for adaptive discovery sessions and questions.

Dual-client security architecture:
- Path A (student_db):
    * Authenticated student context governed by Supabase RLS and least-privilege grants.
    * Used for all profile/attribute/academic reads (via existing services), session and
      question transcript reads, ownership checks, and student answer updates
      (answer_text, selected_options, answered_at).
- Path B (privileged_db):
    * Server-only client used strictly where database grants prohibit direct student writes:
      inserting discovery_sessions, inserting discovery_questions, and updating
      discovery_sessions lifecycle columns (status, completed_at).
    * Every Path B write is preceded by Path A ownership + 'in_progress' verification and
      constrains privileged filters by verified student_id, session_id, and status.
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import UUID

from fastapi import status
from postgrest.exceptions import APIError
from supabase import Client

from app.core.errors import AppError
from app.schemas.academics import AcademicRecordResponse
from app.schemas.discovery import (
    MIN_DISCOVERY_QUESTIONS,
    DiscoveryAnswerSubmitRequest,
    DiscoveryQuestionResponse,
    DiscoverySessionCreateRequest,
    DiscoverySessionListResponse,
    DiscoverySessionStateResponse,
    DiscoverySessionStatus,
    DiscoverySessionSummaryResponse,
)
from app.schemas.profile import StudentProfileResponse
from app.services.academics_service import list_academic_records
from app.services.discovery_engine import (
    StudentDiscoveryContext,
    build_student_discovery_context,
    build_transcript_signals_from_questions,
    compute_discovery_progress,
    select_next_question,
)
from app.services.discovery_question_bank import QUESTION_BANK_BY_KEY, QuestionTemplate
from app.services.profile_service import get_student_profile, list_student_attributes

logger = logging.getLogger(__name__)

_SESSION_SELECT = (
    "id, student_id, academic_record_id, education_level, status, "
    "max_questions, started_at, completed_at, created_at, updated_at"
)
_QUESTION_SELECT = (
    "id, session_id, question_order, question_key, dimension, prompt_text, "
    "question_type, options, answer_text, selected_options, answered_at, "
    "created_at, updated_at"
)

_TerminalStatus = Literal["completed", "abandoned"]


def _ensure_distinct_clients(student_db: Client, privileged_db: Client) -> None:
    """Guard against accidental wiring of the same client instance for Path A and Path B."""
    if student_db is privileged_db:
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="SERVICE_UNAVAILABLE",
            message="Database access paths must use isolated Path A and Path B clients.",
        )


def _translate_discovery_error(
    exc: APIError,
    *,
    conflict_code: str = "CONFLICT",
    conflict_message: str = "A conflicting discovery record already exists.",
    fk_not_found_code: str = "DISCOVERY_SESSION_NOT_FOUND",
    fk_not_found_message: str = "Discovery session not found.",
) -> AppError:
    """Translate PostgREST APIError codes into sanitized AppErrors."""
    pg_code = getattr(exc, "code", None)
    if pg_code == "23505":
        return AppError(
            status_code=status.HTTP_409_CONFLICT,
            code=conflict_code,
            message=conflict_message,
        )
    if pg_code == "23503":
        return AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code=fk_not_found_code,
            message=fk_not_found_message,
        )
    if pg_code == "42501":
        return AppError(
            status_code=status.HTTP_403_FORBIDDEN,
            code="FORBIDDEN",
            message="You do not have permission to perform this operation.",
        )

    logger.error("Unexpected database error in discovery service (pg_code=%s)", pg_code)
    return AppError(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        code="SERVICE_UNAVAILABLE",
        message="Database service is temporarily unavailable.",
    )


def _load_student_context_and_record_id(
    student_db: Client,
    student_id: UUID,
) -> tuple[StudentProfileResponse, StudentDiscoveryContext, UUID | None]:
    """Load student profile, attributes, and academic records via existing Path A services."""
    profile = get_student_profile(student_db, student_id)
    attributes = list_student_attributes(student_db, student_id).items
    academics = list_academic_records(student_db, student_id).items

    matched_record: AcademicRecordResponse | None = next(
        (rec for rec in academics if rec.education_level == profile.current_education_level),
        None,
    )
    academic_record_id = matched_record.id if matched_record is not None else None
    context = build_student_discovery_context(
        profile=profile,
        attributes=attributes,
        academic_records=academics,
    )
    return profile, context, academic_record_id


def _find_active_session_row(
    student_db: Client,
    student_id: UUID,
) -> dict[str, Any] | None:
    """Check via Path A whether the student already has an in_progress session."""
    try:
        response = (
            student_db.table("discovery_sessions")
            .select(_SESSION_SELECT)
            .eq("student_id", str(student_id))
            .eq("status", "in_progress")
            .limit(1)
            .execute()
        )
    except APIError as exc:
        raise _translate_discovery_error(exc) from exc

    if not response.data:
        return None
    return dict(response.data[0])


def _require_owned_session_row(
    student_db: Client,
    student_id: UUID,
    session_id: UUID,
) -> dict[str, Any]:
    """Verify via Path A that session_id exists and belongs to student_id."""
    try:
        response = (
            student_db.table("discovery_sessions")
            .select(_SESSION_SELECT)
            .eq("id", str(session_id))
            .eq("student_id", str(student_id))
            .limit(1)
            .execute()
        )
    except APIError as exc:
        raise _translate_discovery_error(exc) from exc

    if not response.data:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="DISCOVERY_SESSION_NOT_FOUND",
            message="Discovery session not found.",
        )
    return dict(response.data[0])


def _require_in_progress_owned_session(
    student_db: Client,
    student_id: UUID,
    session_id: UUID,
) -> dict[str, Any]:
    """Verify via Path A that the student owns session_id and it is still in_progress."""
    row = _require_owned_session_row(student_db, student_id, session_id)
    current_status = row.get("status")
    if current_status != "in_progress":
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="SESSION_ALREADY_TERMINAL",
            message=(f"Discovery session is already {current_status} and cannot be modified."),
        )
    return row


def _fetch_session_questions(
    student_db: Client,
    session_id: UUID,
) -> list[DiscoveryQuestionResponse]:
    """Load ordered discovery_questions for a verified session via Path A."""
    try:
        response = (
            student_db.table("discovery_questions")
            .select(_QUESTION_SELECT)
            .eq("session_id", str(session_id))
            .order("question_order", desc=False)
            .execute()
        )
    except APIError as exc:
        raise _translate_discovery_error(exc) from exc

    questions = [DiscoveryQuestionResponse.model_validate(row) for row in (response.data or [])]
    questions.sort(key=lambda q: q.question_order)
    return questions


def _build_session_state_response(
    session_row: dict[str, Any],
    questions: Sequence[DiscoveryQuestionResponse],
) -> DiscoverySessionStateResponse:
    """Assemble DiscoverySessionStateResponse with consistent progress and current_question."""
    ordered_questions = sorted(questions, key=lambda q: q.question_order)
    summary = DiscoverySessionSummaryResponse.model_validate(session_row)
    transcript_signals = build_transcript_signals_from_questions(ordered_questions)
    progress = compute_discovery_progress(
        status=summary.status,
        max_questions=summary.max_questions,
        transcript=transcript_signals,
    )

    current_question: DiscoveryQuestionResponse | None = None
    if summary.status == "in_progress":
        current_question = next((q for q in ordered_questions if not q.is_answered), None)

    return DiscoverySessionStateResponse(
        **summary.model_dump(),
        progress=progress,
        current_question=current_question,
        questions=ordered_questions,
    )


def _verify_privileged_session_scope(
    privileged_db: Client,
    *,
    student_id: UUID,
    session_id: UUID,
) -> None:
    """Confirm (id, student_id, status='in_progress') filter on Path B before question writes."""
    try:
        check_resp = (
            privileged_db.table("discovery_sessions")
            .select("id")
            .eq("id", str(session_id))
            .eq("student_id", str(student_id))
            .eq("status", "in_progress")
            .limit(1)
            .execute()
        )
    except APIError as exc:
        raise _translate_discovery_error(exc) from exc

    if not check_resp.data:
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="SESSION_ALREADY_TERMINAL",
            message="Discovery session is no longer in progress.",
        )


def _insert_next_question_with_recovery(
    *,
    student_db: Client,
    privileged_db: Client,
    student_id: UUID,
    session_id: UUID,
    template: QuestionTemplate,
) -> list[DiscoveryQuestionResponse]:
    """Persist the selected next question via Path B, recovering cleanly from 23505 races.

    Enforces:
    1. Path A ownership + in_progress verification before touching privileged_db.
    2. At most one unanswered question at a time.
    3. No duplicate question_key within the session.
    4. If a concurrent request triggers PostgreSQL 23505 on (session_id, question_order)
       or (session_id, question_key), re-reads the transcript via Path A and returns the
       already-created question instead of inserting another.
    """
    session_row = _require_in_progress_owned_session(student_db, student_id, session_id)
    existing_questions = _fetch_session_questions(student_db, session_id)

    if any(not q.is_answered for q in existing_questions):
        return existing_questions

    if any(q.question_key == template.question_key for q in existing_questions):
        return existing_questions

    max_questions = int(session_row["max_questions"])
    next_order = len(existing_questions) + 1
    if next_order > max_questions:
        return existing_questions

    _verify_privileged_session_scope(
        privileged_db,
        student_id=student_id,
        session_id=session_id,
    )

    public_options = template.to_public_options()
    record: dict[str, Any] = {
        "session_id": str(session_id),
        "question_order": next_order,
        "question_key": template.question_key,
        "dimension": template.dimension,
        "prompt_text": template.prompt_text,
        "question_type": template.question_type,
        "options": (
            [opt.model_dump() for opt in public_options] if public_options is not None else None
        ),
    }

    try:
        insert_resp = privileged_db.table("discovery_questions").insert(record).execute()
    except APIError as exc:
        if getattr(exc, "code", None) == "23505":
            recovered = _fetch_session_questions(student_db, session_id)
            has_recovered_question = any(
                (not q.is_answered)
                or q.question_order == next_order
                or q.question_key == template.question_key
                for q in recovered
            )
            if has_recovered_question:
                return recovered
        raise _translate_discovery_error(
            exc,
            conflict_code="DUPLICATE_DISCOVERY_QUESTION",
            conflict_message="Discovery question already exists for this session.",
        ) from exc

    if not insert_resp.data:
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="SERVICE_UNAVAILABLE",
            message="Failed to persist generated discovery question.",
        )

    return _fetch_session_questions(student_db, session_id)


def _transition_session_status(
    *,
    student_db: Client,
    privileged_db: Client,
    student_id: UUID,
    session_id: UUID,
    target_status: _TerminalStatus,
) -> dict[str, Any]:
    """Transition an owned in_progress session to completed or abandoned via Path B."""
    _require_in_progress_owned_session(student_db, student_id, session_id)

    update_payload: dict[str, Any] = {
        "status": target_status,
        "completed_at": datetime.now(UTC).isoformat() if target_status == "completed" else None,
    }

    try:
        response = (
            privileged_db.table("discovery_sessions")
            .update(update_payload)
            .eq("id", str(session_id))
            .eq("student_id", str(student_id))
            .eq("status", "in_progress")
            .execute()
        )
    except APIError as exc:
        raise _translate_discovery_error(exc) from exc

    if not response.data:
        latest = _require_owned_session_row(student_db, student_id, session_id)
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="SESSION_ALREADY_TERMINAL",
            message=(
                f"Discovery session is already {latest.get('status')} and cannot be modified."
            ),
        )

    return _require_owned_session_row(student_db, student_id, session_id)


def _advance_session_after_answers(
    *,
    student_db: Client,
    privileged_db: Client,
    student_id: UUID,
    session_id: UUID,
    session_row: dict[str, Any],
    questions: list[DiscoveryQuestionResponse],
) -> DiscoverySessionStateResponse:
    """Generate the next question when all current questions are answered, or complete if done."""
    if any(not q.is_answered for q in questions):
        return _build_session_state_response(session_row, questions)

    max_questions = int(session_row["max_questions"])
    if len(questions) >= max_questions:
        completed_row = _transition_session_status(
            student_db=student_db,
            privileged_db=privileged_db,
            student_id=student_id,
            session_id=session_id,
            target_status="completed",
        )
        return _build_session_state_response(completed_row, questions)

    _, base_context, _ = _load_student_context_and_record_id(student_db, student_id)
    # Lock question selection to the session's persisted education_level snapshot so
    # mid-session profile edits never mix incompatible Class 10 / Class 12 templates.
    session_context = StudentDiscoveryContext(
        education_level=session_row["education_level"],
        board_or_curriculum=base_context.board_or_curriculum,
        self_description=base_context.self_description,
        attributes=base_context.attributes,
        academic_streams=base_context.academic_streams,
        academic_subjects=base_context.academic_subjects,
    )

    transcript_signals = build_transcript_signals_from_questions(questions)
    candidate = select_next_question(
        context=session_context,
        transcript=transcript_signals,
        max_questions=max_questions,
    )

    if candidate is None:
        completed_row = _transition_session_status(
            student_db=student_db,
            privileged_db=privileged_db,
            student_id=student_id,
            session_id=session_id,
            target_status="completed",
        )
        return _build_session_state_response(completed_row, questions)

    updated_questions = _insert_next_question_with_recovery(
        student_db=student_db,
        privileged_db=privileged_db,
        student_id=student_id,
        session_id=session_id,
        template=candidate.template,
    )
    latest_session = _require_owned_session_row(student_db, student_id, session_id)
    return _build_session_state_response(latest_session, updated_questions)


def start_discovery_session(
    student_db: Client,
    privileged_db: Client,
    student_id: UUID,
    payload: DiscoverySessionCreateRequest | None = None,
) -> DiscoverySessionStateResponse:
    """Start a new adaptive discovery session and generate its first question."""
    _ensure_distinct_clients(student_db, privileged_db)
    request_payload = payload if payload is not None else DiscoverySessionCreateRequest()

    if _find_active_session_row(student_db, student_id) is not None:
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="ACTIVE_SESSION_EXISTS",
            message=(
                "An in-progress discovery session already exists. "
                "Resume, complete, or abandon it before starting a new session."
            ),
        )

    profile, context, academic_record_id = _load_student_context_and_record_id(
        student_db,
        student_id,
    )

    first_candidate = select_next_question(
        context=context,
        transcript=(),
        max_questions=request_payload.max_questions,
    )
    if first_candidate is None:
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="SERVICE_UNAVAILABLE",
            message="No eligible discovery questions are configured for this education level.",
        )

    session_insert: dict[str, Any] = {
        "student_id": str(student_id),
        "academic_record_id": str(academic_record_id) if academic_record_id else None,
        "education_level": profile.current_education_level,
        "status": "in_progress",
        "max_questions": request_payload.max_questions,
    }

    try:
        insert_resp = privileged_db.table("discovery_sessions").insert(session_insert).execute()
    except APIError as exc:
        raise _translate_discovery_error(
            exc,
            conflict_code="ACTIVE_SESSION_EXISTS",
            conflict_message=(
                "An in-progress discovery session already exists. "
                "Resume, complete, or abandon it before starting a new session."
            ),
            fk_not_found_code="PROFILE_NOT_FOUND",
            fk_not_found_message="Student profile must be created before starting discovery.",
        ) from exc

    if not insert_resp.data:
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="SERVICE_UNAVAILABLE",
            message="Failed to create discovery session.",
        )

    session_id = UUID(str(insert_resp.data[0]["id"]))
    questions = _insert_next_question_with_recovery(
        student_db=student_db,
        privileged_db=privileged_db,
        student_id=student_id,
        session_id=session_id,
        template=first_candidate.template,
    )
    session_row = _require_owned_session_row(student_db, student_id, session_id)
    return _build_session_state_response(session_row, questions)


def list_discovery_sessions(
    student_db: Client,
    student_id: UUID,
    *,
    status_filter: DiscoverySessionStatus | None = None,
    limit: int = 20,
    offset: int = 0,
) -> DiscoverySessionListResponse:
    """List discovery sessions owned by the authenticated student via Path A."""
    if limit < 1 or limit > 50 or offset < 0:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="VALIDATION_ERROR",
            message="limit must be between 1 and 50 and offset must be non-negative.",
        )

    try:
        query = (
            student_db.table("discovery_sessions")
            .select(_SESSION_SELECT, count="exact")
            .eq("student_id", str(student_id))
        )
        if status_filter is not None:
            query = query.eq("status", status_filter)
        response = query.order("created_at", desc=True).range(offset, offset + limit - 1).execute()
    except APIError as exc:
        raise _translate_discovery_error(exc) from exc

    items = [DiscoverySessionSummaryResponse.model_validate(row) for row in (response.data or [])]
    raw_count = getattr(response, "count", None)
    total = int(raw_count) if isinstance(raw_count, int) else len(items)
    return DiscoverySessionListResponse(
        items=items,
        total=total,
        limit=limit,
        offset=offset,
    )


def get_discovery_session(
    student_db: Client,
    student_id: UUID,
    session_id: UUID,
) -> DiscoverySessionStateResponse:
    """Retrieve an owned discovery session, full ordered transcript, and progress via Path A."""
    session_row = _require_owned_session_row(student_db, student_id, session_id)
    questions = _fetch_session_questions(student_db, session_id)
    return _build_session_state_response(session_row, questions)


def generate_next_discovery_question(
    student_db: Client,
    privileged_db: Client,
    student_id: UUID,
    session_id: UUID,
) -> DiscoverySessionStateResponse:
    """Select and persist the next adaptive question if none is currently pending.

    Idempotently returns the existing unanswered question when one is already active,
    enforcing at most one unanswered question at a time.
    """
    _ensure_distinct_clients(student_db, privileged_db)
    session_row = _require_in_progress_owned_session(student_db, student_id, session_id)
    questions = _fetch_session_questions(student_db, session_id)
    return _advance_session_after_answers(
        student_db=student_db,
        privileged_db=privileged_db,
        student_id=student_id,
        session_id=session_id,
        session_row=session_row,
        questions=questions,
    )


def submit_discovery_answer(
    student_db: Client,
    privileged_db: Client,
    student_id: UUID,
    session_id: UUID,
    question_id: UUID,
    payload: DiscoveryAnswerSubmitRequest,
) -> DiscoverySessionStateResponse:
    """Validate and save a student answer via Path A, then advance or complete the session."""
    _ensure_distinct_clients(student_db, privileged_db)
    session_row = _require_in_progress_owned_session(student_db, student_id, session_id)
    questions = _fetch_session_questions(student_db, session_id)

    target_question = next((q for q in questions if q.id == question_id), None)
    if target_question is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="DISCOVERY_QUESTION_NOT_FOUND",
            message="Discovery question not found in this session.",
        )

    template = (
        QUESTION_BANK_BY_KEY.get(target_question.question_key)
        if target_question.question_key
        else None
    )
    allowed_option_ids: tuple[str, ...] | None = None
    min_select = 1
    max_select: int | None = None

    if target_question.options is not None:
        allowed_option_ids = tuple(opt.id for opt in target_question.options)
    elif template is not None and template.question_type != "open_text":
        allowed_option_ids = template.option_ids

    if template is not None:
        min_select = template.min_select
        max_select = template.max_select

    try:
        payload.validate_against_question(
            question_type=target_question.question_type,
            allowed_option_ids=allowed_option_ids,
            min_select=min_select,
            max_select=max_select,
        )
    except ValueError as exc:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="VALIDATION_ERROR",
            message=str(exc),
        ) from exc

    # Path A update restricted strictly to granted student answer columns
    answer_update: dict[str, Any] = {
        "answer_text": payload.answer_text,
        "selected_options": payload.selected_option_ids,
        "answered_at": datetime.now(UTC).isoformat(),
    }

    try:
        update_resp = (
            student_db.table("discovery_questions")
            .update(answer_update)
            .eq("id", str(question_id))
            .eq("session_id", str(session_id))
            .execute()
        )
    except APIError as exc:
        raise _translate_discovery_error(exc) from exc

    if not update_resp.data:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="DISCOVERY_QUESTION_NOT_FOUND",
            message="Discovery question not found or session is no longer editable.",
        )

    refreshed_questions = _fetch_session_questions(student_db, session_id)
    return _advance_session_after_answers(
        student_db=student_db,
        privileged_db=privileged_db,
        student_id=student_id,
        session_id=session_id,
        session_row=session_row,
        questions=refreshed_questions,
    )


def complete_discovery_session(
    student_db: Client,
    privileged_db: Client,
    student_id: UUID,
    session_id: UUID,
) -> DiscoverySessionStateResponse:
    """Voluntarily complete an owned in_progress session once at least 5 questions are answered."""
    _ensure_distinct_clients(student_db, privileged_db)
    _require_in_progress_owned_session(student_db, student_id, session_id)
    questions = _fetch_session_questions(student_db, session_id)
    answered_count = sum(1 for q in questions if q.is_answered)

    if answered_count < MIN_DISCOVERY_QUESTIONS:
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            code="INSUFFICIENT_ANSWERS",
            message=(
                f"At least {MIN_DISCOVERY_QUESTIONS} questions must be answered "
                "before completing a discovery session."
            ),
        )

    completed_row = _transition_session_status(
        student_db=student_db,
        privileged_db=privileged_db,
        student_id=student_id,
        session_id=session_id,
        target_status="completed",
    )
    return _build_session_state_response(completed_row, questions)


def abandon_discovery_session(
    student_db: Client,
    privileged_db: Client,
    student_id: UUID,
    session_id: UUID,
) -> DiscoverySessionStateResponse:
    """Abandon an owned in_progress discovery session while preserving its transcript history."""
    _ensure_distinct_clients(student_db, privileged_db)
    _require_in_progress_owned_session(student_db, student_id, session_id)
    questions = _fetch_session_questions(student_db, session_id)

    abandoned_row = _transition_session_status(
        student_db=student_db,
        privileged_db=privileged_db,
        student_id=student_id,
        session_id=session_id,
        target_status="abandoned",
    )
    return _build_session_state_response(abandoned_row, questions)


__all__ = [
    "abandon_discovery_session",
    "complete_discovery_session",
    "generate_next_discovery_question",
    "get_discovery_session",
    "list_discovery_sessions",
    "start_discovery_session",
    "submit_discovery_answer",
]
