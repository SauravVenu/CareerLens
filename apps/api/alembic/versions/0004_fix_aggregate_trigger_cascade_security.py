"""Run academic aggregate trigger function as SECURITY DEFINER for Auth cascade safety.

Revision ID: 0004_aggregate_trigger_secdef
Revises: 0003_academic_record_rules
Create Date: 2026-12-28 10:15:00+00:00

When Supabase Auth deletes a user in auth.users, ON DELETE CASCADE removes
student_profiles -> academic_records -> subject_marks. The AFTER DELETE trigger
on subject_marks fires as supabase_auth_admin, which intentionally has no
privileges on public.academic_records. Converting the trigger function to
SECURITY DEFINER (owned by postgres, with SET search_path = '' and EXECUTE
revoked from PUBLIC/anon/authenticated/service_role) allows the cascade check
to complete cleanly without granting any privileges to supabase_auth_admin.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0004_aggregate_trigger_secdef"
down_revision: str | None = "0003_academic_record_rules"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("""
        ALTER FUNCTION public.recalculate_academic_record_percentage()
            SECURITY DEFINER
            SET search_path = '';
    """)
    op.execute("""
        REVOKE ALL ON FUNCTION public.recalculate_academic_record_percentage()
            FROM PUBLIC, anon, authenticated, service_role;
    """)


def downgrade() -> None:
    op.execute("""
        ALTER FUNCTION public.recalculate_academic_record_percentage()
            SECURITY INVOKER
            SET search_path = '';
    """)
    op.execute("""
        REVOKE ALL ON FUNCTION public.recalculate_academic_record_percentage()
            FROM PUBLIC, anon, authenticated, service_role;
    """)
