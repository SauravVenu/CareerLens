from collections.abc import AsyncIterator
from functools import lru_cache

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import get_settings


def create_db_engine(database_url: str | None = None) -> AsyncEngine:
    """Create a SQLAlchemy 2.x async engine without opening a network connection."""
    url = database_url if database_url is not None else get_settings().sqlalchemy_database_url
    if not url:
        raise RuntimeError(
            "DATABASE_URL is not configured. Set DATABASE_URL before initializing a DB engine."
        )
    return create_async_engine(url, pool_pre_ping=True)


@lru_cache
def get_engine() -> AsyncEngine | None:
    """Return a cached AsyncEngine, or None when DATABASE_URL is not configured."""
    url = get_settings().sqlalchemy_database_url
    if not url:
        return None
    return create_db_engine(url)


def get_session_factory(
    engine: AsyncEngine | None = None,
) -> async_sessionmaker[AsyncSession]:
    """Create an async session factory bound to the given or configured engine."""
    target_engine = engine if engine is not None else get_engine()
    if target_engine is None:
        raise RuntimeError(
            "DATABASE_URL is not configured. Set DATABASE_URL before creating a session factory."
        )
    return async_sessionmaker(
        bind=target_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )


async def get_db_session() -> AsyncIterator[AsyncSession]:
    """Yield an AsyncSession for request-scoped database operations."""
    session_factory = get_session_factory()
    async with session_factory() as session:
        yield session
