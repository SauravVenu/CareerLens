"""Add completion_status and per-level uniqueness to academic_records.

Revision ID: 0003_academic_record_rules
Revises: 0002_security_rls_grants
Create Date: 2026-12-27 22:20:00+00:00

Enforces one Class 10 and one Class 12 record per student with independent
completion status ('pursuing' or 'completed').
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


def downgrade() -> None:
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
