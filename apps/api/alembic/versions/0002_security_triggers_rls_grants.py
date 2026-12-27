"""PostgreSQL triggers, RLS policies, default-privilege revocations, and least-privilege grants.

Revision ID: 0002_security_triggers_rls_grants
Revises: 0001_initial_schema
Create Date: 2026-12-27 15:16:00+00:00

Implements Sections 4.3, 5.2, and 6 of docs/DATABASE_SCHEMA.md.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0002_security_triggers_rls_grants"
down_revision: str | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ALL_TABLES = (
    "student_profiles",
    "student_attributes",
    "academic_records",
    "subject_marks",
    "discovery_sessions",
    "discovery_questions",
    "courses",
    "specializations",
    "careers",
    "course_careers",
    "recommendation_runs",
    "recommendation_items",
    "saved_courses",
    "saved_careers",
)

# discovery_sessions updates updated_at inside its dedicated lifecycle trigger.
GENERIC_UPDATED_AT_TABLES = (
    "student_profiles",
    "student_attributes",
    "academic_records",
    "subject_marks",
    "discovery_questions",
    "courses",
    "specializations",
    "careers",
    "saved_courses",
    "saved_careers",
)


def upgrade() -> None:
    # ------------------------------------------------------------------
    # 1. Trigger functions (explicit empty search_path, schema-qualified)
    # ------------------------------------------------------------------
    op.execute("""
        CREATE OR REPLACE FUNCTION public.set_updated_at()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        VOLATILE
        SET search_path = ''
        AS $$
        BEGIN
            NEW.updated_at := pg_catalog.now();
            RETURN NEW;
        END;
        $$;
    """)

    op.execute("""
        CREATE OR REPLACE FUNCTION public.validate_discovery_question_insert()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        VOLATILE
        SET search_path = ''
        AS $$
        DECLARE
            v_status TEXT;
            v_max_questions SMALLINT;
        BEGIN
            SELECT ds.status, ds.max_questions
              INTO v_status, v_max_questions
              FROM public.discovery_sessions AS ds
             WHERE ds.id = NEW.session_id;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Referenced discovery session does not exist.';
            END IF;

            IF v_status <> 'in_progress' THEN
                RAISE EXCEPTION
                    'Cannot insert questions into a discovery session with status %.',
                    v_status;
            END IF;

            IF NEW.question_order > v_max_questions THEN
                RAISE EXCEPTION
                    'question_order (%) exceeds session max_questions (%).',
                    NEW.question_order,
                    v_max_questions;
            END IF;

            RETURN NEW;
        END;
        $$;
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

    # VOLATILE is mandatory so PostgreSQL MVCC rules allow observing parent rows
    # already deleted by the calling DELETE command during ON DELETE SET NULL.
    op.execute("""
        CREATE OR REPLACE FUNCTION public.protect_discovery_session_lifecycle()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        VOLATILE
        SET search_path = ''
        AS $$
        BEGIN
            -- Legitimate FK cascade exception: ON DELETE SET NULL (academic_record_id).
            -- Never permit combining this exception with any status or field change.
            IF OLD.academic_record_id IS NOT NULL
               AND NEW.academic_record_id IS NULL
               AND NOT EXISTS (
                   SELECT 1
                     FROM public.academic_records AS ar
                    WHERE ar.id = OLD.academic_record_id
               ) THEN
                IF NEW.id IS DISTINCT FROM OLD.id
                   OR NEW.student_id IS DISTINCT FROM OLD.student_id
                   OR NEW.education_level IS DISTINCT FROM OLD.education_level
                   OR NEW.max_questions IS DISTINCT FROM OLD.max_questions
                   OR NEW.started_at IS DISTINCT FROM OLD.started_at
                   OR NEW.status IS DISTINCT FROM OLD.status
                   OR NEW.completed_at IS DISTINCT FROM OLD.completed_at
                   OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
                    RAISE EXCEPTION
                        'ON DELETE SET NULL on academic_record_id must not alter other fields.';
                END IF;

                NEW.updated_at := pg_catalog.now();
                RETURN NEW;
            END IF;

            -- Reject changes to immutable session fields (including manual academic_record_id).
            IF NEW.id IS DISTINCT FROM OLD.id
               OR NEW.student_id IS DISTINCT FROM OLD.student_id
               OR NEW.education_level IS DISTINCT FROM OLD.education_level
               OR NEW.academic_record_id IS DISTINCT FROM OLD.academic_record_id
               OR NEW.max_questions IS DISTINCT FROM OLD.max_questions
               OR NEW.started_at IS DISTINCT FROM OLD.started_at
               OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
                RAISE EXCEPTION 'Protected discovery_sessions fields cannot be modified.';
            END IF;

            -- Terminal states are immutable outside the FK cascade branch above.
            IF OLD.status IN ('completed', 'abandoned') THEN
                RAISE EXCEPTION
                    'Discovery session in terminal status % cannot be modified.',
                    OLD.status;
            END IF;

            -- Enforce permitted transitions from in_progress.
            IF NEW.status = 'completed' THEN
                NEW.completed_at := pg_catalog.now();
            ELSIF NEW.status = 'abandoned' THEN
                NEW.completed_at := NULL;
            ELSIF NEW.status = 'in_progress' THEN
                NEW.completed_at := NULL;
            ELSE
                RAISE EXCEPTION 'Invalid discovery session status transition to %.', NEW.status;
            END IF;

            NEW.updated_at := pg_catalog.now();
            RETURN NEW;
        END;
        $$;
    """)

    op.execute("""
        CREATE OR REPLACE FUNCTION public.validate_recommendation_run_insert()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        VOLATILE
        SET search_path = ''
        AS $$
        DECLARE
            v_status TEXT;
            v_education_level TEXT;
        BEGIN
            SELECT ds.status, ds.education_level
              INTO v_status, v_education_level
              FROM public.discovery_sessions AS ds
             WHERE ds.id = NEW.session_id
               AND ds.student_id = NEW.student_id;

            IF NOT FOUND THEN
                RAISE EXCEPTION
                    'Referenced discovery session does not exist for this student.';
            END IF;

            IF v_status <> 'completed' THEN
                RAISE EXCEPTION
                    'Recommendations require a completed discovery session (got status %).',
                    v_status;
            END IF;

            IF v_education_level <> NEW.education_level THEN
                RAISE EXCEPTION
                    'Recommendation education_level (%) does not match session (%).',
                    NEW.education_level,
                    v_education_level;
            END IF;

            RETURN NEW;
        END;
        $$;
    """)

    op.execute("""
        CREATE OR REPLACE FUNCTION public.prevent_recommendation_update()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        VOLATILE
        SET search_path = ''
        AS $$
        BEGIN
            RAISE EXCEPTION 'Recommendation history records are immutable and cannot be updated.';
        END;
        $$;
    """)

    # ------------------------------------------------------------------
    # 2. Attach triggers
    # ------------------------------------------------------------------
    for table in GENERIC_UPDATED_AT_TABLES:
        op.execute(f"""
            CREATE TRIGGER trg_{table}_set_updated_at
                BEFORE UPDATE ON public.{table}
                FOR EACH ROW
                EXECUTE FUNCTION public.set_updated_at();
        """)

    op.execute("""
        CREATE TRIGGER trg_discovery_sessions_protect_lifecycle
            BEFORE UPDATE ON public.discovery_sessions
            FOR EACH ROW
            EXECUTE FUNCTION public.protect_discovery_session_lifecycle();
    """)

    op.execute("""
        CREATE TRIGGER trg_discovery_questions_validate_insert
            BEFORE INSERT ON public.discovery_questions
            FOR EACH ROW
            EXECUTE FUNCTION public.validate_discovery_question_insert();
    """)

    op.execute("""
        CREATE TRIGGER trg_discovery_questions_protect_update
            BEFORE UPDATE ON public.discovery_questions
            FOR EACH ROW
            EXECUTE FUNCTION public.protect_discovery_question_update();
    """)

    op.execute("""
        CREATE TRIGGER trg_recommendation_runs_validate_insert
            BEFORE INSERT ON public.recommendation_runs
            FOR EACH ROW
            EXECUTE FUNCTION public.validate_recommendation_run_insert();
    """)

    op.execute("""
        CREATE TRIGGER trg_recommendation_runs_prevent_update
            BEFORE UPDATE ON public.recommendation_runs
            FOR EACH ROW
            EXECUTE FUNCTION public.prevent_recommendation_update();
    """)

    op.execute("""
        CREATE TRIGGER trg_recommendation_items_prevent_update
            BEFORE UPDATE ON public.recommendation_items
            FOR EACH ROW
            EXECUTE FUNCTION public.prevent_recommendation_update();
    """)

    # ------------------------------------------------------------------
    # 3. Enable Row-Level Security on all 14 tables
    # ------------------------------------------------------------------
    for table in ALL_TABLES:
        op.execute(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY;")

    # ------------------------------------------------------------------
    # 4. Revoke default privileges (existing, global PUBLIC, schema-scoped)
    # ------------------------------------------------------------------
    op.execute(
        "REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;"
    )
    op.execute(
        "REVOKE ALL ON ALL SEQUENCES IN SCHEMA public "
        "FROM PUBLIC, anon, authenticated, service_role;"
    )
    op.execute(
        "REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public "
        "FROM PUBLIC, anon, authenticated, service_role;"
    )
    # Unscoped global default revocation for postgres-created functions
    op.execute(
        "ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;"
    )
    # Schema-scoped default revocations in public for postgres-created objects
    op.execute(
        "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public "
        "REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated, service_role;"
    )
    op.execute(
        "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public "
        "REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;"
    )
    op.execute(
        "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public "
        "REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;"
    )

    # ------------------------------------------------------------------
    # 5. Explicit least-privilege GRANTs (Section 6.1)
    # ------------------------------------------------------------------
    # authenticated (Path A)
    op.execute("GRANT SELECT, INSERT ON public.student_profiles TO authenticated;")
    op.execute(
        "GRANT UPDATE (full_name, current_education_level, board_or_curriculum, self_description) "
        "ON public.student_profiles TO authenticated;"
    )
    op.execute(
        "GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_attributes TO authenticated;"
    )
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON public.academic_records TO authenticated;")
    op.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON public.subject_marks TO authenticated;")
    op.execute("GRANT SELECT ON public.discovery_sessions TO authenticated;")
    op.execute("GRANT SELECT ON public.discovery_questions TO authenticated;")
    op.execute(
        "GRANT UPDATE (answer_text, selected_options, answered_at) "
        "ON public.discovery_questions TO authenticated;"
    )
    op.execute("GRANT SELECT ON public.recommendation_runs TO authenticated;")
    op.execute("GRANT SELECT ON public.recommendation_items TO authenticated;")
    op.execute("GRANT SELECT, INSERT, DELETE ON public.saved_courses TO authenticated;")
    op.execute("GRANT UPDATE (specialization_id, notes) ON public.saved_courses TO authenticated;")
    op.execute("GRANT SELECT, INSERT, DELETE ON public.saved_careers TO authenticated;")
    op.execute("GRANT UPDATE (notes) ON public.saved_careers TO authenticated;")
    op.execute(
        "GRANT SELECT ON public.courses, public.specializations, public.careers, "
        "public.course_careers TO authenticated;"
    )

    # service_role (Path B — least privilege; saved_courses/saved_careers have no grant)
    op.execute(
        "GRANT SELECT ON public.student_profiles, public.student_attributes, "
        "public.academic_records, public.subject_marks TO service_role;"
    )
    op.execute("GRANT SELECT, INSERT ON public.discovery_sessions TO service_role;")
    op.execute("GRANT UPDATE (status, completed_at) ON public.discovery_sessions TO service_role;")
    op.execute("GRANT SELECT, INSERT ON public.discovery_questions TO service_role;")
    op.execute("GRANT SELECT, INSERT ON public.recommendation_runs TO service_role;")
    op.execute("GRANT SELECT, INSERT ON public.recommendation_items TO service_role;")
    op.execute(
        "GRANT SELECT, INSERT, UPDATE, DELETE ON public.courses, public.specializations, "
        "public.careers, public.course_careers TO service_role;"
    )

    # Defense-in-depth explicit REVOKE on recommendation immutability
    op.execute(
        "REVOKE UPDATE, DELETE ON public.recommendation_runs, public.recommendation_items "
        "FROM PUBLIC, anon, authenticated, service_role;"
    )

    # ------------------------------------------------------------------
    # 6. Operation-specific RLS policies for authenticated (Section 6.2)
    # ------------------------------------------------------------------
    # student_profiles
    op.execute(
        "CREATE POLICY student_profiles_select_own ON public.student_profiles "
        "FOR SELECT TO authenticated USING (id = auth.uid());"
    )
    op.execute(
        "CREATE POLICY student_profiles_insert_own ON public.student_profiles "
        "FOR INSERT TO authenticated WITH CHECK (id = auth.uid());"
    )
    op.execute(
        "CREATE POLICY student_profiles_update_own ON public.student_profiles "
        "FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());"
    )

    # student_attributes
    op.execute(
        "CREATE POLICY student_attributes_select_own ON public.student_attributes "
        "FOR SELECT TO authenticated USING (student_id = auth.uid());"
    )
    op.execute(
        "CREATE POLICY student_attributes_insert_own ON public.student_attributes "
        "FOR INSERT TO authenticated WITH CHECK (student_id = auth.uid());"
    )
    op.execute(
        "CREATE POLICY student_attributes_update_own ON public.student_attributes "
        "FOR UPDATE TO authenticated "
        "USING (student_id = auth.uid()) WITH CHECK (student_id = auth.uid());"
    )
    op.execute(
        "CREATE POLICY student_attributes_delete_own ON public.student_attributes "
        "FOR DELETE TO authenticated USING (student_id = auth.uid());"
    )

    # academic_records
    op.execute(
        "CREATE POLICY academic_records_select_own ON public.academic_records "
        "FOR SELECT TO authenticated USING (student_id = auth.uid());"
    )
    op.execute(
        "CREATE POLICY academic_records_insert_own ON public.academic_records "
        "FOR INSERT TO authenticated WITH CHECK (student_id = auth.uid());"
    )
    op.execute(
        "CREATE POLICY academic_records_update_own ON public.academic_records "
        "FOR UPDATE TO authenticated "
        "USING (student_id = auth.uid()) WITH CHECK (student_id = auth.uid());"
    )
    op.execute(
        "CREATE POLICY academic_records_delete_own ON public.academic_records "
        "FOR DELETE TO authenticated USING (student_id = auth.uid());"
    )

    # subject_marks (inherited via academic_records)
    op.execute("""
        CREATE POLICY subject_marks_select_own ON public.subject_marks
            FOR SELECT TO authenticated
            USING (EXISTS (
                SELECT 1 FROM public.academic_records ar
                WHERE ar.id = subject_marks.academic_record_id
                  AND ar.student_id = auth.uid()
            ));
    """)
    op.execute("""
        CREATE POLICY subject_marks_insert_own ON public.subject_marks
            FOR INSERT TO authenticated
            WITH CHECK (EXISTS (
                SELECT 1 FROM public.academic_records ar
                WHERE ar.id = subject_marks.academic_record_id
                  AND ar.student_id = auth.uid()
            ));
    """)
    op.execute("""
        CREATE POLICY subject_marks_update_own ON public.subject_marks
            FOR UPDATE TO authenticated
            USING (EXISTS (
                SELECT 1 FROM public.academic_records ar
                WHERE ar.id = subject_marks.academic_record_id
                  AND ar.student_id = auth.uid()
            ))
            WITH CHECK (EXISTS (
                SELECT 1 FROM public.academic_records ar
                WHERE ar.id = subject_marks.academic_record_id
                  AND ar.student_id = auth.uid()
            ));
    """)
    op.execute("""
        CREATE POLICY subject_marks_delete_own ON public.subject_marks
            FOR DELETE TO authenticated
            USING (EXISTS (
                SELECT 1 FROM public.academic_records ar
                WHERE ar.id = subject_marks.academic_record_id
                  AND ar.student_id = auth.uid()
            ));
    """)

    # discovery_sessions (SELECT only for authenticated)
    op.execute(
        "CREATE POLICY discovery_sessions_select_own ON public.discovery_sessions "
        "FOR SELECT TO authenticated USING (student_id = auth.uid());"
    )

    # discovery_questions (SELECT own; UPDATE answer columns only while in_progress)
    op.execute("""
        CREATE POLICY discovery_questions_select_own ON public.discovery_questions
            FOR SELECT TO authenticated
            USING (EXISTS (
                SELECT 1 FROM public.discovery_sessions ds
                WHERE ds.id = discovery_questions.session_id
                  AND ds.student_id = auth.uid()
            ));
    """)
    op.execute("""
        CREATE POLICY discovery_questions_update_own_in_progress ON public.discovery_questions
            FOR UPDATE TO authenticated
            USING (EXISTS (
                SELECT 1 FROM public.discovery_sessions ds
                WHERE ds.id = discovery_questions.session_id
                  AND ds.student_id = auth.uid()
                  AND ds.status = 'in_progress'
            ))
            WITH CHECK (EXISTS (
                SELECT 1 FROM public.discovery_sessions ds
                WHERE ds.id = discovery_questions.session_id
                  AND ds.student_id = auth.uid()
                  AND ds.status = 'in_progress'
            ));
    """)

    # recommendation_runs & recommendation_items (SELECT only for authenticated)
    op.execute(
        "CREATE POLICY recommendation_runs_select_own ON public.recommendation_runs "
        "FOR SELECT TO authenticated USING (student_id = auth.uid());"
    )
    op.execute("""
        CREATE POLICY recommendation_items_select_own ON public.recommendation_items
            FOR SELECT TO authenticated
            USING (EXISTS (
                SELECT 1 FROM public.recommendation_runs rr
                WHERE rr.id = recommendation_items.run_id
                  AND rr.student_id = auth.uid()
            ));
    """)

    # saved_courses
    op.execute(
        "CREATE POLICY saved_courses_select_own ON public.saved_courses "
        "FOR SELECT TO authenticated USING (student_id = auth.uid());"
    )
    op.execute(
        "CREATE POLICY saved_courses_insert_own ON public.saved_courses "
        "FOR INSERT TO authenticated WITH CHECK (student_id = auth.uid());"
    )
    op.execute(
        "CREATE POLICY saved_courses_update_own ON public.saved_courses "
        "FOR UPDATE TO authenticated "
        "USING (student_id = auth.uid()) WITH CHECK (student_id = auth.uid());"
    )
    op.execute(
        "CREATE POLICY saved_courses_delete_own ON public.saved_courses "
        "FOR DELETE TO authenticated USING (student_id = auth.uid());"
    )

    # saved_careers
    op.execute(
        "CREATE POLICY saved_careers_select_own ON public.saved_careers "
        "FOR SELECT TO authenticated USING (student_id = auth.uid());"
    )
    op.execute(
        "CREATE POLICY saved_careers_insert_own ON public.saved_careers "
        "FOR INSERT TO authenticated WITH CHECK (student_id = auth.uid());"
    )
    op.execute(
        "CREATE POLICY saved_careers_update_own ON public.saved_careers "
        "FOR UPDATE TO authenticated "
        "USING (student_id = auth.uid()) WITH CHECK (student_id = auth.uid());"
    )
    op.execute(
        "CREATE POLICY saved_careers_delete_own ON public.saved_careers "
        "FOR DELETE TO authenticated USING (student_id = auth.uid());"
    )

    # Catalog read-only policies (active entries only for authenticated)
    op.execute(
        "CREATE POLICY courses_select_active ON public.courses "
        "FOR SELECT TO authenticated USING (is_active = true);"
    )
    op.execute(
        "CREATE POLICY specializations_select_active ON public.specializations "
        "FOR SELECT TO authenticated USING (is_active = true);"
    )
    op.execute(
        "CREATE POLICY careers_select_active ON public.careers "
        "FOR SELECT TO authenticated USING (is_active = true);"
    )
    op.execute("""
        CREATE POLICY course_careers_select_active ON public.course_careers
            FOR SELECT TO authenticated
            USING (
                EXISTS (
                    SELECT 1 FROM public.courses c
                    WHERE c.id = course_careers.course_id
                      AND c.is_active = true
                )
                AND EXISTS (
                    SELECT 1 FROM public.careers ca
                    WHERE ca.id = course_careers.career_id
                      AND ca.is_active = true
                )
                AND (
                    course_careers.specialization_id IS NULL
                    OR EXISTS (
                        SELECT 1 FROM public.specializations s
                        WHERE s.id = course_careers.specialization_id
                          AND s.is_active = true
                    )
                )
            );
    """)


def downgrade() -> None:
    policies = (
        ("course_careers", "course_careers_select_active"),
        ("careers", "careers_select_active"),
        ("specializations", "specializations_select_active"),
        ("courses", "courses_select_active"),
        ("saved_careers", "saved_careers_delete_own"),
        ("saved_careers", "saved_careers_update_own"),
        ("saved_careers", "saved_careers_insert_own"),
        ("saved_careers", "saved_careers_select_own"),
        ("saved_courses", "saved_courses_delete_own"),
        ("saved_courses", "saved_courses_update_own"),
        ("saved_courses", "saved_courses_insert_own"),
        ("saved_courses", "saved_courses_select_own"),
        ("recommendation_items", "recommendation_items_select_own"),
        ("recommendation_runs", "recommendation_runs_select_own"),
        ("discovery_questions", "discovery_questions_update_own_in_progress"),
        ("discovery_questions", "discovery_questions_select_own"),
        ("discovery_sessions", "discovery_sessions_select_own"),
        ("subject_marks", "subject_marks_delete_own"),
        ("subject_marks", "subject_marks_update_own"),
        ("subject_marks", "subject_marks_insert_own"),
        ("subject_marks", "subject_marks_select_own"),
        ("academic_records", "academic_records_delete_own"),
        ("academic_records", "academic_records_update_own"),
        ("academic_records", "academic_records_insert_own"),
        ("academic_records", "academic_records_select_own"),
        ("student_attributes", "student_attributes_delete_own"),
        ("student_attributes", "student_attributes_update_own"),
        ("student_attributes", "student_attributes_insert_own"),
        ("student_attributes", "student_attributes_select_own"),
        ("student_profiles", "student_profiles_update_own"),
        ("student_profiles", "student_profiles_insert_own"),
        ("student_profiles", "student_profiles_select_own"),
    )
    for table, policy in policies:
        op.execute(f"DROP POLICY IF EXISTS {policy} ON public.{table};")

    for table in ALL_TABLES:
        op.execute(f"ALTER TABLE public.{table} DISABLE ROW LEVEL SECURITY;")

    op.execute(
        "DROP TRIGGER IF EXISTS trg_recommendation_items_prevent_update "
        "ON public.recommendation_items;"
    )
    op.execute(
        "DROP TRIGGER IF EXISTS trg_recommendation_runs_prevent_update "
        "ON public.recommendation_runs;"
    )
    op.execute(
        "DROP TRIGGER IF EXISTS trg_recommendation_runs_validate_insert "
        "ON public.recommendation_runs;"
    )
    op.execute(
        "DROP TRIGGER IF EXISTS trg_discovery_questions_protect_update "
        "ON public.discovery_questions;"
    )
    op.execute(
        "DROP TRIGGER IF EXISTS trg_discovery_questions_validate_insert "
        "ON public.discovery_questions;"
    )
    op.execute(
        "DROP TRIGGER IF EXISTS trg_discovery_sessions_protect_lifecycle "
        "ON public.discovery_sessions;"
    )

    for table in GENERIC_UPDATED_AT_TABLES:
        op.execute(f"DROP TRIGGER IF EXISTS trg_{table}_set_updated_at ON public.{table};")

    op.execute("DROP FUNCTION IF EXISTS public.prevent_recommendation_update();")
    op.execute("DROP FUNCTION IF EXISTS public.validate_recommendation_run_insert();")
    op.execute("DROP FUNCTION IF EXISTS public.protect_discovery_session_lifecycle();")
    op.execute("DROP FUNCTION IF EXISTS public.protect_discovery_question_update();")
    op.execute("DROP FUNCTION IF EXISTS public.validate_discovery_question_insert();")
    op.execute("DROP FUNCTION IF EXISTS public.set_updated_at();")
