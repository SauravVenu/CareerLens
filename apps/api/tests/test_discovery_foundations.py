"""Step 3 foundation tests for discovery models, migration 0006, schemas, and question bank."""

from __future__ import annotations

import re
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy import CheckConstraint
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateIndex

from app.db.models import Base
from app.db.models.discovery import DiscoveryQuestion, DiscoverySession
from app.schemas.discovery import (
    DISCOVERY_DIMENSIONS,
    MAX_DISCOVERY_QUESTIONS,
    MAX_OPEN_TEXT_LENGTH,
    MIN_DISCOVERY_QUESTIONS,
    DiscoveryAnswerSubmitRequest,
    DiscoveryProgressResponse,
    DiscoveryQuestionOption,
    DiscoveryQuestionResponse,
    DiscoverySessionCreateRequest,
    DiscoverySessionListResponse,
    DiscoverySessionStateResponse,
    DiscoverySessionSummaryResponse,
)
from app.services.discovery_question_bank import (
    QUESTION_BANK,
    QUESTION_BANK_BY_KEY,
    QUESTION_BANK_VERSION,
    get_question_template,
    get_templates_by_dimension,
    get_templates_for_level,
)

ESCAPE_OPTION_IDS = frozenset({"not_sure", "other", "explore_something_else"})
PROHIBITED_DIAGNOSTIC_TERMS = (
    "iq score",
    "aptitude score",
    "correct answer",
    "wrong answer",
    "personality disorder",
    "clinical diagnosis",
    "pass or fail",
)


def test_discovery_orm_metadata_matches_migration_0006_design() -> None:
    dq_table = Base.metadata.tables["discovery_questions"]
    ds_table = Base.metadata.tables["discovery_sessions"]

    assert DiscoveryQuestion.__table__ is dq_table
    assert DiscoverySession.__table__ is ds_table

    # Nullable question_key and dimension columns preserve legacy record compatibility
    assert "question_key" in dq_table.columns
    assert "dimension" in dq_table.columns
    assert dq_table.columns["question_key"].nullable is True
    assert dq_table.columns["dimension"].nullable is True

    # Check constraint name and allowed dimensions match migration 0006
    dimension_checks = [
        c
        for c in dq_table.constraints
        if isinstance(c, CheckConstraint) and c.name == "ck_discovery_questions_dimension_valid"
    ]
    assert len(dimension_checks) == 1
    check_sql = str(dimension_checks[0].sqltext)
    assert "dimension IS NULL" in check_sql
    for dim in DISCOVERY_DIMENSIONS:
        assert f"'{dim}'" in check_sql

    # Partial unique index for (session_id, question_key) WHERE question_key IS NOT NULL
    dialect = postgresql.dialect()
    session_key_indexes = [
        idx for idx in dq_table.indexes if idx.name == "uq_discovery_questions_session_key"
    ]
    assert len(session_key_indexes) == 1
    session_key_idx = session_key_indexes[0]
    assert session_key_idx.unique is True
    assert tuple(col.name for col in session_key_idx.columns) == ("session_id", "question_key")
    compiled_q_idx = str(CreateIndex(session_key_idx).compile(dialect=dialect))
    assert "WHERE question_key IS NOT NULL" in compiled_q_idx

    # Partial unique index for active in_progress session per student
    active_indexes = [
        idx for idx in ds_table.indexes if idx.name == "uq_discovery_sessions_active_student"
    ]
    assert len(active_indexes) == 1
    active_idx = active_indexes[0]
    assert active_idx.unique is True
    assert tuple(col.name for col in active_idx.columns) == ("student_id",)
    compiled_s_idx = str(CreateIndex(active_idx).compile(dialect=dialect))
    assert "WHERE status = 'in_progress'" in compiled_s_idx


def test_dimension_validation_accepts_approved_dimensions_and_rejects_invalid() -> None:
    assert len(DISCOVERY_DIMENSIONS) == 6
    now = datetime.now(UTC)

    for dim in DISCOVERY_DIMENSIONS:
        response = DiscoveryQuestionResponse(
            id=uuid4(),
            session_id=uuid4(),
            question_order=1,
            question_key="sample_key",
            dimension=dim,
            prompt_text="What interests you?",
            question_type="open_text",
            created_at=now,
            updated_at=now,
        )
        assert response.dimension == dim

    progress = DiscoveryProgressResponse(
        answered_count=3,
        generated_count=4,
        max_questions=8,
        dimensions_covered=list(DISCOVERY_DIMENSIONS[:3]),
        can_complete_early=False,
        is_complete=False,
    )
    assert len(progress.dimensions_covered) == 3

    with pytest.raises(ValidationError):
        DiscoveryQuestionResponse(
            id=uuid4(),
            session_id=uuid4(),
            question_order=1,
            question_key="sample_key",
            dimension="invalid_dimension",  # type: ignore[arg-type]
            prompt_text="What interests you?",
            question_type="open_text",
            created_at=now,
            updated_at=now,
        )


def test_question_bank_keys_are_unique_versioned_and_followups_resolve() -> None:
    assert QUESTION_BANK_VERSION == "1.0.0"
    assert 24 <= len(QUESTION_BANK) <= 30

    keys = [template.question_key for template in QUESTION_BANK]
    assert len(keys) == len(set(keys)), "Duplicate question_key found in QUESTION_BANK"
    assert set(keys) == set(QUESTION_BANK_BY_KEY.keys())

    key_pattern = re.compile(r"^[a-z][a-z0-9_]{3,63}$")
    for template in QUESTION_BANK:
        assert key_pattern.fullmatch(template.question_key)
        assert get_question_template(template.question_key) is template
        assert 1 <= template.base_priority <= 100
        for followup_key in template.followup_question_keys:
            assert followup_key in QUESTION_BANK_BY_KEY, (
                f"Template {template.question_key} references unknown follow-up {followup_key}"
            )
            assert followup_key != template.question_key

    assert get_question_template("non_existent_question_key") is None


def test_question_bank_template_structure_escape_options_and_non_diagnostic_tone() -> None:
    counts_by_dim = {dim: 0 for dim in DISCOVERY_DIMENSIONS}

    for template in QUESTION_BANK:
        counts_by_dim[template.dimension] += 1
        assert len(template.prompt_text.strip()) >= 20

        lower_prompt = template.prompt_text.lower()
        for prohibited in PROHIBITED_DIAGNOSTIC_TERMS:
            assert prohibited not in lower_prompt

        if template.question_type == "open_text":
            assert template.options == ()
            assert template.to_public_options() is None
        else:
            assert len(template.options) >= 4
            opt_ids = template.option_ids
            assert len(opt_ids) == len(set(opt_ids)), (
                f"Duplicate option ID in template {template.question_key}"
            )

            public_options = template.to_public_options()
            assert public_options is not None
            assert len(public_options) == len(template.options)

            escape_opts = [
                opt
                for opt in template.options
                if opt.is_escape_option and opt.id in ESCAPE_OPTION_IDS
            ]
            assert len(escape_opts) >= 1, (
                f"Choice template {template.question_key} must include an escape option"
            )

            if template.question_type == "multi_choice":
                assert template.min_select >= 1
                assert template.max_select is not None
                assert template.min_select <= template.max_select < len(template.options)

    for dim, count in counts_by_dim.items():
        assert count >= 4, f"Dimension {dim} should have at least 4 templates, got {count}"


def test_question_bank_education_level_applicability_filters() -> None:
    level_10_templates = get_templates_for_level("10th")
    level_12_templates = get_templates_for_level("12th")

    assert len(level_10_templates) >= 18
    assert len(level_12_templates) >= 18

    assert all(t.education_applicability in ("10th", "both") for t in level_10_templates)
    assert all(t.education_applicability in ("12th", "both") for t in level_12_templates)

    only_10th = [t for t in QUESTION_BANK if t.education_applicability == "10th"]
    only_12th = [t for t in QUESTION_BANK if t.education_applicability == "12th"]
    both_levels = [t for t in QUESTION_BANK if t.education_applicability == "both"]

    assert len(only_10th) >= 3
    assert len(only_12th) >= 3
    assert len(both_levels) >= 15

    for t in only_10th:
        assert t.applies_to_level("10th") is True
        assert t.applies_to_level("12th") is False
        assert t not in level_12_templates

    for t in only_12th:
        assert t.applies_to_level("12th") is True
        assert t.applies_to_level("10th") is False
        assert t not in level_10_templates

    # Every dimension has templates available for both Class 10 and Class 12 students
    for dim in DISCOVERY_DIMENSIONS:
        dim_all = get_templates_by_dimension(dim)
        dim_10 = get_templates_by_dimension(dim, education_level="10th")
        dim_12 = get_templates_by_dimension(dim, education_level="12th")
        assert len(dim_all) >= 4
        assert len(dim_10) >= 2, f"Dimension {dim} lacks sufficient 10th templates"
        assert len(dim_12) >= 2, f"Dimension {dim} lacks sufficient 12th templates"


def test_single_choice_option_and_answer_validation() -> None:
    opt = DiscoveryQuestionOption(
        id="  software_and_ai  ",
        label="  Software and AI  ",
        description="   ",
    )
    assert opt.id == "software_and_ai"
    assert opt.label == "Software and AI"
    assert opt.description is None

    with pytest.raises(ValidationError):
        DiscoveryQuestionOption(id="Invalid-ID!", label="Bad ID")

    with pytest.raises(ValidationError):
        DiscoveryQuestionOption(
            id="valid_id",
            label="Valid",
            unexpected="blocked",  # type: ignore[call-arg]
        )

    template = QUESTION_BANK_BY_KEY["act_tech_software_vs_hardware"]
    assert template.question_type == "single_choice"

    valid_answer = DiscoveryAnswerSubmitRequest(selected_option_ids=["software_and_ai"])
    valid_answer.validate_against_question(
        question_type=template.question_type,
        allowed_option_ids=template.option_ids,
    )

    two_selected = DiscoveryAnswerSubmitRequest(
        selected_option_ids=["software_and_ai", "data_and_patterns"]
    )
    with pytest.raises(ValueError, match="exactly 1"):
        two_selected.validate_against_question(
            question_type="single_choice",
            allowed_option_ids=template.option_ids,
        )

    unknown_selected = DiscoveryAnswerSubmitRequest(selected_option_ids=["nonexistent_option"])
    with pytest.raises(ValueError, match="Unknown option id"):
        unknown_selected.validate_against_question(
            question_type="single_choice",
            allowed_option_ids=template.option_ids,
        )

    text_on_choice = DiscoveryAnswerSubmitRequest(answer_text="I like software")
    with pytest.raises(ValueError, match="require selected_option_ids only"):
        text_on_choice.validate_against_question(
            question_type="single_choice",
            allowed_option_ids=template.option_ids,
        )


def test_multi_choice_selection_limits_and_duplicate_rejection() -> None:
    template = QUESTION_BANK_BY_KEY["act_free_project_domains"]
    assert template.question_type == "multi_choice"
    assert template.min_select == 1
    assert template.max_select == 2

    one_choice = DiscoveryAnswerSubmitRequest(selected_option_ids=["build_apps_or_devices"])
    one_choice.validate_against_question(
        question_type=template.question_type,
        allowed_option_ids=template.option_ids,
        min_select=template.min_select,
        max_select=template.max_select,
    )

    two_choices = DiscoveryAnswerSubmitRequest(
        selected_option_ids=["build_apps_or_devices", "design_visuals_or_stories"]
    )
    two_choices.validate_against_question(
        question_type=template.question_type,
        allowed_option_ids=template.option_ids,
        min_select=template.min_select,
        max_select=template.max_select,
    )

    three_choices = DiscoveryAnswerSubmitRequest(
        selected_option_ids=[
            "build_apps_or_devices",
            "design_visuals_or_stories",
            "plan_business_or_money",
        ]
    )
    with pytest.raises(ValueError, match="between 1 and 2"):
        three_choices.validate_against_question(
            question_type=template.question_type,
            allowed_option_ids=template.option_ids,
            min_select=template.min_select,
            max_select=template.max_select,
        )

    # Duplicate option IDs and empty option arrays are rejected at schema parse time
    with pytest.raises(ValidationError, match="duplicate"):
        DiscoveryAnswerSubmitRequest(selected_option_ids=["not_sure", "not_sure"])

    with pytest.raises(ValidationError, match="at least one"):
        DiscoveryAnswerSubmitRequest(selected_option_ids=[])


def test_open_text_answer_validation_and_mutually_exclusive_fields() -> None:
    valid_text = DiscoveryAnswerSubmitRequest(
        answer_text="  I enjoy robotics and building small solar gadgets.  "
    )
    assert valid_text.answer_text == "I enjoy robotics and building small solar gadgets."
    valid_text.validate_against_question(question_type="open_text")

    max_len_text = DiscoveryAnswerSubmitRequest(answer_text="a" * MAX_OPEN_TEXT_LENGTH)
    assert len(max_len_text.answer_text or "") == MAX_OPEN_TEXT_LENGTH

    with pytest.raises(ValidationError, match="must not be empty"):
        DiscoveryAnswerSubmitRequest(answer_text="   \n\t  ")

    with pytest.raises(ValidationError, match=str(MAX_OPEN_TEXT_LENGTH)):
        DiscoveryAnswerSubmitRequest(answer_text="a" * (MAX_OPEN_TEXT_LENGTH + 1))

    with pytest.raises(ValidationError, match="Either selected_option_ids or answer_text"):
        DiscoveryAnswerSubmitRequest()

    with pytest.raises(ValidationError, match="not both"):
        DiscoveryAnswerSubmitRequest(
            selected_option_ids=["not_sure"],
            answer_text="Also some free text",
        )

    choice_on_open_text = DiscoveryAnswerSubmitRequest(selected_option_ids=["not_sure"])
    with pytest.raises(ValueError, match="open_text questions require answer_text only"):
        choice_on_open_text.validate_against_question(question_type="open_text")


def test_request_schemas_forbid_student_id_and_enforce_question_bounds() -> None:
    default_create = DiscoverySessionCreateRequest()
    assert default_create.max_questions == MAX_DISCOVERY_QUESTIONS

    min_create = DiscoverySessionCreateRequest(max_questions=MIN_DISCOVERY_QUESTIONS)
    assert min_create.max_questions == MIN_DISCOVERY_QUESTIONS

    with pytest.raises(ValidationError):
        DiscoverySessionCreateRequest(max_questions=MIN_DISCOVERY_QUESTIONS - 1)

    with pytest.raises(ValidationError):
        DiscoverySessionCreateRequest(max_questions=MAX_DISCOVERY_QUESTIONS + 1)

    # Security boundary: student_id must never be accepted from request bodies
    with pytest.raises(ValidationError):
        DiscoverySessionCreateRequest(
            max_questions=8,
            student_id=str(uuid4()),  # type: ignore[call-arg]
        )

    with pytest.raises(ValidationError):
        DiscoveryAnswerSubmitRequest(
            answer_text="Valid answer",
            student_id=str(uuid4()),  # type: ignore[call-arg]
        )


def test_legacy_discovery_record_backward_compatibility_and_state_responses() -> None:
    now = datetime.now(UTC)
    session_id = uuid4()
    student_id = uuid4()

    # Pre-0006 legacy question row with question_key=None and dimension=None
    legacy_unanswered = DiscoveryQuestionResponse(
        id=uuid4(),
        session_id=session_id,
        question_order=1,
        question_key=None,
        dimension=None,
        prompt_text="Legacy question before migration 0006?",
        question_type="open_text",
        options=None,
        selected_options=None,
        answer_text=None,
        answered_at=None,
        created_at=now,
        updated_at=now,
    )
    assert legacy_unanswered.question_key is None
    assert legacy_unanswered.dimension is None
    assert legacy_unanswered.is_answered is False

    answered_choice = DiscoveryQuestionResponse(
        id=uuid4(),
        session_id=session_id,
        question_order=2,
        question_key="act_tech_software_vs_hardware",
        dimension="activity_interests",
        prompt_text="Within technology and engineering, which side feels more exciting?",
        question_type="single_choice",
        options=QUESTION_BANK_BY_KEY["act_tech_software_vs_hardware"].to_public_options(),
        selected_options=["software_and_ai"],
        answer_text=None,
        answered_at=now,
        created_at=now,
        updated_at=now,
    )
    assert answered_choice.is_answered is True

    summary = DiscoverySessionSummaryResponse(
        id=session_id,
        student_id=student_id,
        academic_record_id=None,
        education_level="12th",
        status="in_progress",
        max_questions=8,
        started_at=now,
        completed_at=None,
        created_at=now,
        updated_at=now,
    )
    state = DiscoverySessionStateResponse(
        **summary.model_dump(),
        progress=DiscoveryProgressResponse(
            answered_count=1,
            generated_count=2,
            max_questions=8,
            dimensions_covered=["activity_interests"],
            can_complete_early=False,
            is_complete=False,
        ),
        current_question=legacy_unanswered,
        questions=[legacy_unanswered, answered_choice],
    )
    assert state.progress.total_dimensions == 6
    assert len(state.questions) == 2

    listing = DiscoverySessionListResponse(items=[summary], total=1, limit=20, offset=0)
    assert listing.total == 1
    assert listing.items[0].id == session_id
