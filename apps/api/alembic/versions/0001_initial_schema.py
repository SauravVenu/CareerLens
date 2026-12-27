"""Initial 14-table CareerLens database schema.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-27 15:15:00+00:00

Implements the normalized relational schema specified in docs/DATABASE_SCHEMA.md.
Requires Supabase/PostgreSQL 15+ (uses column-specific ON DELETE SET NULL).
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0001_initial_schema"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 1. student_profiles (1:1 extension of Supabase auth.users)
    op.create_table(
        "student_profiles",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("full_name", sa.Text(), nullable=False),
        sa.Column("current_education_level", sa.Text(), nullable=False),
        sa.Column("board_or_curriculum", sa.Text(), nullable=True),
        sa.Column("self_description", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "current_education_level IN ('10th', '12th')",
            name=op.f("ck_student_profiles_current_education_level_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["id"],
            ["auth.users.id"],
            name=op.f("fk_student_profiles_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_student_profiles")),
    )

    # 2. student_attributes
    op.create_table(
        "student_attributes",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("student_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("attribute_type", sa.Text(), nullable=False),
        sa.Column("label", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "attribute_type IN ('strength', 'weakness', 'interest', 'skill')",
            name=op.f("ck_student_attributes_attribute_type_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["student_profiles.id"],
            name=op.f("fk_student_attributes_student_id_student_profiles"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_student_attributes")),
    )
    op.create_index(
        "uq_student_attributes_student_type_label_lower",
        "student_attributes",
        ["student_id", "attribute_type", sa.text("lower(label)")],
        unique=True,
    )
    op.create_index(
        "ix_student_attributes_student_id_type",
        "student_attributes",
        ["student_id", "attribute_type"],
        unique=False,
    )

    # 3. academic_records
    op.create_table(
        "academic_records",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("student_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("education_level", sa.Text(), nullable=False),
        sa.Column("stream", sa.Text(), nullable=True),
        sa.Column("board_or_curriculum", sa.Text(), nullable=True),
        sa.Column("academic_year", sa.SmallInteger(), nullable=True),
        sa.Column("overall_percentage", sa.Numeric(precision=5, scale=2), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "education_level IN ('10th', '12th')",
            name=op.f("ck_academic_records_education_level_valid"),
        ),
        sa.CheckConstraint(
            "academic_year IS NULL OR academic_year BETWEEN 2000 AND 2100",
            name=op.f("ck_academic_records_academic_year_range"),
        ),
        sa.CheckConstraint(
            "overall_percentage IS NULL OR overall_percentage BETWEEN 0 AND 100",
            name=op.f("ck_academic_records_overall_percentage_range"),
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["student_profiles.id"],
            name=op.f("fk_academic_records_student_id_student_profiles"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_academic_records")),
        sa.UniqueConstraint("id", "student_id", name="uq_academic_records_id_student_id"),
    )
    op.create_index(
        "ix_academic_records_student_id_level",
        "academic_records",
        ["student_id", "education_level"],
        unique=False,
    )

    # 4. subject_marks
    op.create_table(
        "subject_marks",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("academic_record_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("subject_name", sa.Text(), nullable=False),
        sa.Column("marks_obtained", sa.Numeric(precision=6, scale=2), nullable=False),
        sa.Column("max_marks", sa.Numeric(precision=6, scale=2), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "marks_obtained >= 0",
            name=op.f("ck_subject_marks_marks_obtained_non_negative"),
        ),
        sa.CheckConstraint(
            "max_marks > 0 AND marks_obtained <= max_marks",
            name=op.f("ck_subject_marks_max_marks_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["academic_record_id"],
            ["academic_records.id"],
            name=op.f("fk_subject_marks_academic_record_id_academic_records"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_subject_marks")),
    )
    op.create_index(
        "uq_subject_marks_record_subject_lower",
        "subject_marks",
        ["academic_record_id", sa.text("lower(subject_name)")],
        unique=True,
    )
    op.create_index(
        "ix_subject_marks_academic_record_id",
        "subject_marks",
        ["academic_record_id"],
        unique=False,
    )

    # 5. discovery_sessions
    op.create_table(
        "discovery_sessions",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("student_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("academic_record_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("education_level", sa.Text(), nullable=False),
        sa.Column(
            "status",
            sa.Text(),
            server_default=sa.text("'in_progress'"),
            nullable=False,
        ),
        sa.Column(
            "max_questions",
            sa.SmallInteger(),
            server_default=sa.text("10"),
            nullable=False,
        ),
        sa.Column(
            "started_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "education_level IN ('10th', '12th')",
            name=op.f("ck_discovery_sessions_education_level_valid"),
        ),
        sa.CheckConstraint(
            "status IN ('in_progress', 'completed', 'abandoned')",
            name=op.f("ck_discovery_sessions_status_valid"),
        ),
        sa.CheckConstraint(
            "max_questions BETWEEN 5 AND 10",
            name=op.f("ck_discovery_sessions_max_questions_range"),
        ),
        sa.CheckConstraint(
            "(status = 'completed' AND completed_at IS NOT NULL) "
            "OR (status <> 'completed' AND completed_at IS NULL)",
            name=op.f("ck_discovery_sessions_completed_at_matches_status"),
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["student_profiles.id"],
            name=op.f("fk_discovery_sessions_student_id_student_profiles"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["academic_record_id", "student_id"],
            ["academic_records.id", "academic_records.student_id"],
            name="fk_discovery_sessions_academic_record_student",
            ondelete="SET NULL (academic_record_id)",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_discovery_sessions")),
        sa.UniqueConstraint("id", "student_id", name="uq_discovery_sessions_id_student_id"),
    )
    op.create_index(
        "ix_discovery_sessions_student_created_desc",
        "discovery_sessions",
        ["student_id", sa.text("created_at DESC")],
        unique=False,
    )

    # 6. discovery_questions
    op.create_table(
        "discovery_questions",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("session_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("question_order", sa.SmallInteger(), nullable=False),
        sa.Column("prompt_text", sa.Text(), nullable=False),
        sa.Column("question_type", sa.Text(), nullable=False),
        sa.Column("options", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("answer_text", sa.Text(), nullable=True),
        sa.Column("selected_options", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("answered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "question_order BETWEEN 1 AND 10",
            name=op.f("ck_discovery_questions_question_order_range"),
        ),
        sa.CheckConstraint(
            "question_type IN ('single_choice', 'multi_choice', 'open_text')",
            name=op.f("ck_discovery_questions_question_type_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["session_id"],
            ["discovery_sessions.id"],
            name=op.f("fk_discovery_questions_session_id_discovery_sessions"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_discovery_questions")),
        sa.UniqueConstraint(
            "session_id",
            "question_order",
            name="uq_discovery_questions_session_order",
        ),
    )

    # 7. courses
    op.create_table(
        "courses",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("slug", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("target_education_level", sa.Text(), nullable=False),
        sa.Column("category", sa.Text(), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("eligibility_notes", sa.Text(), nullable=True),
        sa.Column("typical_duration", sa.Text(), nullable=True),
        sa.Column(
            "is_active",
            sa.Boolean(),
            server_default=sa.text("true"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "target_education_level IN ('10th', '12th')",
            name=op.f("ck_courses_target_education_level_valid"),
        ),
        sa.CheckConstraint(
            "category IN ('stream', 'diploma', 'undergraduate', 'vocational')",
            name=op.f("ck_courses_category_valid"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_courses")),
        sa.UniqueConstraint("slug", name=op.f("uq_courses_slug")),
    )
    op.create_index(
        "ix_courses_target_level_active",
        "courses",
        ["target_education_level", "is_active"],
        unique=False,
    )

    # 8. specializations
    op.create_table(
        "specializations",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("course_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("slug", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column(
            "is_active",
            sa.Boolean(),
            server_default=sa.text("true"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["course_id"],
            ["courses.id"],
            name=op.f("fk_specializations_course_id_courses"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_specializations")),
        sa.UniqueConstraint("course_id", "slug", name="uq_specializations_course_id_slug"),
        sa.UniqueConstraint("id", "course_id", name="uq_specializations_id_course_id"),
    )
    op.create_index(
        "ix_specializations_course_id_active",
        "specializations",
        ["course_id", "is_active"],
        unique=False,
    )

    # 9. careers
    op.create_table(
        "careers",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("slug", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("domain", sa.Text(), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("typical_roles", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("growth_outlook", sa.Text(), nullable=True),
        sa.Column(
            "is_active",
            sa.Boolean(),
            server_default=sa.text("true"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_careers")),
        sa.UniqueConstraint("slug", name=op.f("uq_careers_slug")),
    )

    # 10. course_careers (immutable mapping table; no updated_at)
    op.create_table(
        "course_careers",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("course_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("specialization_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("career_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("relevance_note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["course_id"],
            ["courses.id"],
            name=op.f("fk_course_careers_course_id_courses"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["career_id"],
            ["careers.id"],
            name=op.f("fk_course_careers_career_id_careers"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["specialization_id", "course_id"],
            ["specializations.id", "specializations.course_id"],
            name="fk_course_careers_specialization_course",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_course_careers")),
    )
    op.create_index(
        "uq_course_careers_course_spec_career",
        "course_careers",
        [
            "course_id",
            sa.text("COALESCE(specialization_id, '00000000-0000-0000-0000-000000000000'::uuid)"),
            "career_id",
        ],
        unique=True,
    )
    op.create_index("ix_course_careers_course_id", "course_careers", ["course_id"], unique=False)
    op.create_index("ix_course_careers_career_id", "course_careers", ["career_id"], unique=False)

    # 11. recommendation_runs (immutable; no updated_at)
    op.create_table(
        "recommendation_runs",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("session_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("student_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("education_level", sa.Text(), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("ai_provider", sa.Text(), nullable=True),
        sa.Column("model_name", sa.Text(), nullable=True),
        sa.Column("prompt_version", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "education_level IN ('10th', '12th')",
            name=op.f("ck_recommendation_runs_education_level_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["student_profiles.id"],
            name=op.f("fk_recommendation_runs_student_id_student_profiles"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["session_id", "student_id"],
            ["discovery_sessions.id", "discovery_sessions.student_id"],
            name="fk_recommendation_runs_session_student",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_recommendation_runs")),
    )
    op.create_index(
        "ix_recommendation_runs_student_created_desc",
        "recommendation_runs",
        ["student_id", sa.text("created_at DESC")],
        unique=False,
    )
    op.create_index(
        "ix_recommendation_runs_session_id",
        "recommendation_runs",
        ["session_id"],
        unique=False,
    )

    # 12. recommendation_items (immutable; no updated_at)
    op.create_table(
        "recommendation_items",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("run_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("recommendation_tier", sa.Text(), nullable=False),
        sa.Column("rank_order", sa.SmallInteger(), nullable=False),
        sa.Column("course_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("specialization_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("career_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("title_snapshot", sa.Text(), nullable=False),
        sa.Column("summary_snapshot", sa.Text(), nullable=True),
        sa.Column("explanation", sa.Text(), nullable=False),
        sa.Column("aligned_factors", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "recommendation_tier IN ('primary', 'alternative')",
            name=op.f("ck_recommendation_items_recommendation_tier_valid"),
        ),
        sa.CheckConstraint(
            "rank_order >= 1",
            name=op.f("ck_recommendation_items_rank_order_positive"),
        ),
        sa.CheckConstraint(
            "specialization_id IS NULL OR course_id IS NOT NULL",
            name=op.f("ck_recommendation_items_specialization_requires_course"),
        ),
        sa.CheckConstraint(
            "course_id IS NOT NULL OR specialization_id IS NOT NULL OR career_id IS NOT NULL",
            name=op.f("ck_recommendation_items_target_present"),
        ),
        sa.ForeignKeyConstraint(
            ["run_id"],
            ["recommendation_runs.id"],
            name=op.f("fk_recommendation_items_run_id_recommendation_runs"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["course_id"],
            ["courses.id"],
            name=op.f("fk_recommendation_items_course_id_courses"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["career_id"],
            ["careers.id"],
            name=op.f("fk_recommendation_items_career_id_careers"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["specialization_id", "course_id"],
            ["specializations.id", "specializations.course_id"],
            name="fk_recommendation_items_specialization_course",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_recommendation_items")),
        sa.UniqueConstraint(
            "run_id",
            "recommendation_tier",
            "rank_order",
            name="uq_recommendation_items_run_tier_rank",
        ),
    )

    # 13. saved_courses
    op.create_table(
        "saved_courses",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("student_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("course_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("specialization_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["student_profiles.id"],
            name=op.f("fk_saved_courses_student_id_student_profiles"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["course_id"],
            ["courses.id"],
            name=op.f("fk_saved_courses_course_id_courses"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["specialization_id", "course_id"],
            ["specializations.id", "specializations.course_id"],
            name="fk_saved_courses_specialization_course",
            ondelete="SET NULL (specialization_id)",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_saved_courses")),
        sa.UniqueConstraint("student_id", "course_id", name="uq_saved_courses_student_course"),
    )
    op.create_index(
        "ix_saved_courses_student_created_desc",
        "saved_courses",
        ["student_id", sa.text("created_at DESC")],
        unique=False,
    )

    # 14. saved_careers
    op.create_table(
        "saved_careers",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("student_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("career_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["student_profiles.id"],
            name=op.f("fk_saved_careers_student_id_student_profiles"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["career_id"],
            ["careers.id"],
            name=op.f("fk_saved_careers_career_id_careers"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_saved_careers")),
        sa.UniqueConstraint("student_id", "career_id", name="uq_saved_careers_student_career"),
    )
    op.create_index(
        "ix_saved_careers_student_created_desc",
        "saved_careers",
        ["student_id", sa.text("created_at DESC")],
        unique=False,
    )


def downgrade() -> None:
    op.drop_table("saved_careers")
    op.drop_table("saved_courses")
    op.drop_table("recommendation_items")
    op.drop_table("recommendation_runs")
    op.drop_table("course_careers")
    op.drop_table("careers")
    op.drop_table("specializations")
    op.drop_table("courses")
    op.drop_table("discovery_questions")
    op.drop_table("discovery_sessions")
    op.drop_table("subject_marks")
    op.drop_table("academic_records")
    op.drop_table("student_attributes")
    op.drop_table("student_profiles")
