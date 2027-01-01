from pathlib import Path

import pytest
from alembic.config import Config as AlembicConfig
from alembic.script import ScriptDirectory
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.config import API_DIR, Settings, get_settings
from app.db import Base, create_db_engine, get_engine, get_session_factory
from app.db import session as db_session
from app.db.models import Base as ModelsBase


def test_sqlalchemy_base_importable_with_naming_convention() -> None:
    assert Base is ModelsBase
    assert "pk" in Base.metadata.naming_convention
    assert "fk" in Base.metadata.naming_convention
    assert "uq" in Base.metadata.naming_convention


def test_database_url_optional_and_blank_normalized_to_none() -> None:
    settings_default = Settings(database_url=None)
    assert settings_default.database_url is None
    assert settings_default.sqlalchemy_database_url is None

    settings_blank = Settings(database_url="   ")
    assert settings_blank.database_url is None
    assert settings_blank.sqlalchemy_database_url is None


def test_missing_database_url_returns_none_engine_without_breaking_startup(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    empty_settings = Settings(database_url=None)
    monkeypatch.setattr(db_session, "get_settings", lambda: empty_settings)
    get_settings.cache_clear()
    get_engine.cache_clear()
    try:
        assert get_engine() is None
    finally:
        get_engine.cache_clear()
        get_settings.cache_clear()


def test_placeholder_database_url_validates_and_normalizes_scheme() -> None:
    settings = Settings(database_url="postgresql://placeholder_user:placeholder@localhost:5432/app")
    assert settings.database_url == "postgresql://placeholder_user:placeholder@localhost:5432/app"
    assert (
        settings.sqlalchemy_database_url
        == "postgresql+psycopg://placeholder_user:placeholder@localhost:5432/app"
    )


def test_invalid_database_url_rejected_without_leaking_credentials() -> None:
    secret_marker = "do_not_leak_secret_123"
    with pytest.raises(ValidationError) as exc_info:
        Settings(database_url=f"mysql://user:{secret_marker}@localhost:3306/app")

    assert secret_marker not in str(exc_info.value)


def test_engine_and_session_factory_initialize_without_network_connection() -> None:
    engine = create_db_engine("postgresql+psycopg://placeholder:placeholder@127.0.0.1:5432/testdb")
    assert isinstance(engine, AsyncEngine)

    session_factory = get_session_factory(engine)
    assert isinstance(session_factory, async_sessionmaker)


def test_alembic_config_and_metadata_load_without_database_connection() -> None:
    alembic_ini = API_DIR / "alembic.ini"
    assert alembic_ini.is_file()

    alembic_cfg = AlembicConfig(str(alembic_ini))
    assert alembic_cfg.get_main_option("sqlalchemy.url") == ""

    script_location = alembic_cfg.get_main_option("script_location")
    assert script_location == "alembic"
    alembic_cfg.set_main_option("script_location", str(API_DIR / script_location))

    script_dir = ScriptDirectory.from_config(alembic_cfg)
    assert Path(script_dir.versions).is_dir()
    assert script_dir.get_heads() == ["0005_challenge_pref_attributes"]
