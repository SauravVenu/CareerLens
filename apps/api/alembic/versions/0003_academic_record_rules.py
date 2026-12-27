"""Add completion_status, per-level uniqueness, and atomic aggregate trigger to academics.

Revision ID: 0003_academic_record_rules
Revises: 0002_security_rls_grants
Create Date: 2026-12-27 22:20:00+00:00

Enforces one Class 10 and one Class 12 record per student with independent
completion status ('pursuing' or 'completed'), and maintains
academic_records.overall_percentage atomically via a PostgreSQL trigger.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0003_academic_record_rules"
down_revision: str | None = "0002_security_rls_grants"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "academic_records",
        sa.Column(
            "completion_status",
            sa.Text(),
            server_default=sa.text("'completed'"),
            nullable=False,
        ),
    )
    op.create_check_constraint(
        "ck_academic_records_completion_status_valid",
        "academic_records",
        "completion_status IN ('pursuing', 'completed')",
    )
    op.create_unique_constraint(
        "uq_academic_records_student_level",
        "academic_records",
        ["student_id", "education_level"],
    )

    op.execute("""
        CREATE OR REPLACE FUNCTION public.recalculate_academic_record_percentage()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        VOLATILE
        SECURITY INVOKER
        SET search_path = ''
        AS $$
        DECLARE
            v_record_ids UUID[];
            v_record_id UUID;
            v_new_pct NUMERIC(5, 2);
        BEGIN
            IF TG_OP = 'INSERT' THEN
                v_record_ids := ARRAY[NEW.academic_record_id];
            ELSIF TG_OP = 'DELETE' THEN
                v_record_ids := ARRAY[OLD.academic_record_id];
            ELSIF OLD.academic_record_id IS DISTINCT FROM NEW.academic_record_id THEN
                -- Deterministic lock ordering prevents deadlocks on cross-record moves.
                IF OLD.academic_record_id < NEW.academic_record_id THEN
                    v_record_ids := ARRAY[OLD.academic_record_id, NEW.academic_record_id];
                ELSE
                    v_record_ids := ARRAY[NEW.academic_record_id, OLD.academic_record_id];
                END IF;
            ELSE
                v_record_ids := ARRAY[NEW.academic_record_id];
            END IF;

            FOREACH v_record_id IN ARRAY v_record_ids LOOP
                -- Serialize concurrent subject mutations on the same parent record.
                -- FOR NO KEY UPDATE avoids FK FOR KEY SHARE lock-upgrade deadlocks while
                -- still serializing concurrent overall_percentage updates.
                -- If the parent is being deleted via ON DELETE CASCADE, FOUND is false.
                PERFORM 1
                  FROM public.academic_records AS ar
                 WHERE ar.id = v_record_id
                   FOR NO KEY UPDATE;

                IF FOUND THEN
                    SELECT pg_catalog.round(
                               (pg_catalog.sum(sm.marks_obtained) / pg_catalog.sum(sm.max_marks))
                               * 100.0,
                               2
                           )::NUMERIC(5, 2)
                      INTO v_new_pct
                      FROM public.subject_marks AS sm
                     WHERE sm.academic_record_id = v_record_id
                    HAVING pg_catalog.sum(sm.max_marks) > 0;

                    IF NOT FOUND THEN
                        v_new_pct := NULL;
                    END IF;

                    UPDATE public.academic_records
                       SET overall_percentage = v_new_pct
                     WHERE id = v_record_id;
                END IF;
            END LOOP;

            RETURN NULL;
        END;
        $$;
    """)

    op.execute("""
        CREATE TRIGGER trg_subject_marks_recalculate_aggregate
            AFTER INSERT OR UPDATE OR DELETE ON public.subject_marks
            FOR EACH ROW
            EXECUTE FUNCTION public.recalculate_academic_record_percentage();
    """)


def downgrade() -> None:
    op.execute(
        "DROP TRIGGER IF EXISTS trg_subject_marks_recalculate_aggregate ON public.subject_marks;"
    )
    op.execute("DROP FUNCTION IF EXISTS public.recalculate_academic_record_percentage();")
    op.drop_constraint(
        "uq_academic_records_student_level",
        "academic_records",
        type_="unique",
    )
    op.drop_constraint(
        "ck_academic_records_completion_status_valid",
        "academic_records",
        type_="check",
    )
    op.drop_column("academic_records", "completion_status")
