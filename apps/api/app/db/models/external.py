"""External Supabase-managed table references for SQLAlchemy FK resolution.

Tables defined here are marked ``info={"external": True}`` so Alembic never
creates, alters, or drops them during migrations.
"""

from sqlalchemy import Column, Table
from sqlalchemy.dialects.postgresql import UUID

from app.db.base import Base

auth_users = Table(
    "users",
    Base.metadata,
    Column("id", UUID(as_uuid=True), primary_key=True),
    schema="auth",
    info={"external": True},
)
