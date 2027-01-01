"""Expand student_attributes.attribute_type CHECK constraint with challenge and preference.

Revision ID: 0005_challenge_pref_attributes
Revises: 0004_aggregate_trigger_secdef
Create Date: 2027-01-01 14:20:00+00:00

Adds 'challenge' and 'preference' to public.student_attributes.attribute_type
while preserving existing 'strength', 'weakness', 'interest', and 'skill'
categories and all student records.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0005_challenge_pref_attributes"
down_revision: str | None = "0004_aggregate_trigger_secdef"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE public.student_attributes
            DROP CONSTRAINT IF EXISTS ck_student_attributes_attribute_type_valid;
    """)
    op.execute("""
        ALTER TABLE public.student_attributes
            ADD CONSTRAINT ck_student_attributes_attribute_type_valid
            CHECK (
                attribute_type IN (
                    'strength',
                    'weakness',
                    'interest',
                    'skill',
                    'challenge',
                    'preference'
                )
            );
    """)


def downgrade() -> None:
    op.execute("""
        ALTER TABLE public.student_attributes
            DROP CONSTRAINT IF EXISTS ck_student_attributes_attribute_type_valid;
    """)
    op.execute("""
        ALTER TABLE public.student_attributes
            ADD CONSTRAINT ck_student_attributes_attribute_type_valid
            CHECK (
                attribute_type IN (
                    'strength',
                    'weakness',
                    'interest',
                    'skill'
                )
            );
    """)
