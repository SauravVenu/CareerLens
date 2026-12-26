"""Central ORM model registry for Alembic metadata discovery.

Future tasks will import SQLAlchemy model modules here so that ``Base.metadata``
contains all mapped tables when Alembic runs.
"""

from app.db.base import Base

__all__ = ["Base"]
