"""Add discovery question metadata columns, uniqueness indexes, and trigger protections.

Revision ID: 0006_discovery_q_metadata
Revises: 0005_challenge_pref_attributes
Create Date: 2027-01-01 18:35:00+00:00

Adds nullable question_key and dimension columns to public.discovery_questions
with a 6-dimension CHECK constraint, a partial unique index preventing duplicate
question templates per session, a partial unique index enforcing at most one
in_progress discovery session per student, and updated immutability checks in
public.protect_discovery_question_update().
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0006_discovery_q_metadata"
down_revision: str | None = "0005_challenge_pref_attributes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE public.discovery_questions
            ADD COLUMN question_key TEXT NULL,
            ADD COLUMN dimension TEXT NULL;
    """)

    op.execute("""
        ALTER TABLE public.discovery_questions
            ADD CONSTRAINT ck_discovery_questions_dimension_valid
            CHECK (
                dimension IS NULL
                OR dimension IN (
                    'activity_interests',
                    'subject_affinity',
                    'learning_and_work_style',
                    'career_values_and_motivators',
                    'pathway_preferences',
                    'open_reflection'
                )
            );
    """)

    op.execute("""
        CREATE UNIQUE INDEX uq_discovery_questions_session_key
            ON public.discovery_questions (session_id, question_key)
            WHERE question_key IS NOT NULL;
    """)

    op.execute("""
        CREATE UNIQUE INDEX uq_discovery_sessions_active_student
            ON public.discovery_sessions (student_id)
            WHERE status = 'in_progress';
    """)

    op.execute("""
        CREATE OR REPLACE FUNCTION public.protect_discovery_question_update()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        VOLATILE
        SET search_path = ''
        AS $$
        DECLARE
            v_status TEXT;
        BEGIN
            SELECT ds.status
              INTO v_status
              FROM public.discovery_sessions AS ds
             WHERE ds.id = OLD.session_id;

            IF v_status IS DISTINCT FROM 'in_progress' THEN
                RAISE EXCEPTION
                    'Cannot modify answers for a discovery session with status %.',
                    v_status;
            END IF;

            IF NEW.id IS DISTINCT FROM OLD.id
               OR NEW.session_id IS DISTINCT FROM OLD.session_id
               OR NEW.question_order IS DISTINCT FROM OLD.question_order
               OR NEW.question_key IS DISTINCT FROM OLD.question_key
               OR NEW.dimension IS DISTINCT FROM OLD.dimension
               OR NEW.prompt_text IS DISTINCT FROM OLD.prompt_text
               OR NEW.question_type IS DISTINCT FROM OLD.question_type
               OR NEW.options IS DISTINCT FROM OLD.options
               OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
                RAISE EXCEPTION
                    'Only answer_text, selected_options, and answered_at may be updated.';
            END IF;

            RETURN NEW;
        END;
        $$;
    """)
    op.execute("""
        REVOKE ALL ON FUNCTION public.protect_discovery_question_update()
            FROM PUBLIC, anon, authenticated, service_role;
    """)


def downgrade() -> None:
    op.execute("""
        CREATE OR REPLACE FUNCTION public.protect_discovery_question_update()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        VOLATILE
        SET search_path = ''
        AS $$
        DECLARE
            v_status TEXT;
        BEGIN
            SELECT ds.status
              INTO v_status
              FROM public.discovery_sessions AS ds
             WHERE ds.id = OLD.session_id;

            IF v_status IS DISTINCT FROM 'in_progress' THEN
                RAISE EXCEPTION
                    'Cannot modify answers for a discovery session with status %.',
                    v_status;
            END IF;

            IF NEW.id IS DISTINCT FROM OLD.id
               OR NEW.session_id IS DISTINCT FROM OLD.session_id
               OR NEW.question_order IS DISTINCT FROM OLD.question_order
               OR NEW.prompt_text IS DISTINCT FROM OLD.prompt_text
               OR NEW.question_type IS DISTINCT FROM OLD.question_type
               OR NEW.options IS DISTINCT FROM OLD.options
               OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
                RAISE EXCEPTION
                    'Only answer_text, selected_options, and answered_at may be updated.';
            END IF;

            RETURN NEW;
        END;
        $$;
    """)
    op.execute("""
        REVOKE ALL ON FUNCTION public.protect_discovery_question_update()
            FROM PUBLIC, anon, authenticated, service_role;
    """)

    op.execute("DROP INDEX IF EXISTS public.uq_discovery_sessions_active_student;")
    op.execute("DROP INDEX IF EXISTS public.uq_discovery_questions_session_key;")
    op.execute("""
        ALTER TABLE public.discovery_questions
            DROP CONSTRAINT IF EXISTS ck_discovery_questions_dimension_valid;
    """)
    op.execute("""
        ALTER TABLE public.discovery_questions
            DROP COLUMN IF EXISTS dimension,
            DROP COLUMN IF EXISTS question_key;
    """)
