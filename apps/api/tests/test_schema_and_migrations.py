from pathlib import Path

from alembic.config import Config as AlembicConfig
from alembic.script import ScriptDirectory
from sqlalchemy import CheckConstraint, ForeignKeyConstraint, UniqueConstraint
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateIndex, CreateTable

from alembic import command
from app.core.config import API_DIR
from app.db.models import Base

EXPECTED_TABLES = frozenset(
    {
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
    }
)

IMMUTABLE_TABLES = frozenset({"course_careers", "recommendation_runs", "recommendation_items"})


def test_all_14_mvp_tables_registered_and_auth_users_external() -> None:
    app_tables = {
        name for name, table in Base.metadata.tables.items() if not table.info.get("external")
    }
    assert app_tables == EXPECTED_TABLES
    assert len(app_tables) == 14

    auth_users = Base.metadata.tables.get("auth.users")
    assert auth_users is not None
    assert auth_users.info.get("external") is True


def test_immutable_tables_omit_updated_at_and_mutable_tables_include_it() -> None:
    for table_name in EXPECTED_TABLES:
        table = Base.metadata.tables[table_name]
        assert "created_at" in table.columns
        if table_name in IMMUTABLE_TABLES:
            assert "updated_at" not in table.columns, f"{table_name} should omit updated_at"
        else:
            assert "updated_at" in table.columns, f"{table_name} should include updated_at"


def test_composite_foreign_keys_and_unique_targets() -> None:
    expected_composite_fks = {
        "discovery_sessions": (
            ("academic_record_id", "student_id"),
            "academic_records",
            "SET NULL (academic_record_id)",
        ),
        "recommendation_runs": (
            ("session_id", "student_id"),
            "discovery_sessions",
            "CASCADE",
        ),
        "recommendation_items": (
            ("specialization_id", "course_id"),
            "specializations",
            "RESTRICT",
        ),
        "saved_courses": (
            ("specialization_id", "course_id"),
            "specializations",
            "SET NULL (specialization_id)",
        ),
        "course_careers": (
            ("specialization_id", "course_id"),
            "specializations",
            "CASCADE",
        ),
    }

    for table_name, (local_cols, target_table, ondelete) in expected_composite_fks.items():
        table = Base.metadata.tables[table_name]
        matched = [
            fk
            for fk in table.constraints
            if isinstance(fk, ForeignKeyConstraint)
            and tuple(col.name for col in fk.columns) == local_cols
            and all(elem.column.table.name == target_table for elem in fk.elements)
            and fk.ondelete == ondelete
        ]
        assert len(matched) == 1, f"Missing expected composite FK on {table_name}"

    expected_unique_targets = {
        "academic_records": ("id", "student_id"),
        "discovery_sessions": ("id", "student_id"),
        "specializations": ("id", "course_id"),
    }
    for table_name, cols in expected_unique_targets.items():
        table = Base.metadata.tables[table_name]
        matched = [
            c
            for c in table.constraints
            if isinstance(c, UniqueConstraint) and tuple(col.name for col in c.columns) == cols
        ]
        assert len(matched) == 1, f"Missing composite unique target {cols} on {table_name}"


def test_critical_check_constraints_and_functional_unique_indexes() -> None:
    ds_checks = {
        str(c.sqltext)
        for c in Base.metadata.tables["discovery_sessions"].constraints
        if isinstance(c, CheckConstraint)
    }
    assert any("completed_at IS NOT NULL" in sql for sql in ds_checks)
    assert any("BETWEEN 5 AND 10" in sql for sql in ds_checks)

    dq_checks = {
        str(c.sqltext)
        for c in Base.metadata.tables["discovery_questions"].constraints
        if isinstance(c, CheckConstraint)
    }
    assert any("dimension IS NULL OR dimension IN" in sql for sql in dq_checks)

    ds_indexes = {idx.name for idx in Base.metadata.tables["discovery_sessions"].indexes}
    assert "uq_discovery_sessions_active_student" in ds_indexes

    dq_indexes = {idx.name for idx in Base.metadata.tables["discovery_questions"].indexes}
    assert "uq_discovery_questions_session_key" in dq_indexes

    ri_checks = {
        str(c.sqltext)
        for c in Base.metadata.tables["recommendation_items"].constraints
        if isinstance(c, CheckConstraint)
    }
    assert any("specialization_id IS NULL OR course_id IS NOT NULL" in sql for sql in ri_checks)
    assert any(
        "course_id IS NOT NULL OR specialization_id IS NOT NULL OR career_id IS NOT NULL" in sql
        for sql in ri_checks
    )

    sa_indexes = {idx.name for idx in Base.metadata.tables["student_attributes"].indexes}
    assert "uq_student_attributes_student_type_label_lower" in sa_indexes

    sm_indexes = {idx.name for idx in Base.metadata.tables["subject_marks"].indexes}
    assert "uq_subject_marks_record_subject_lower" in sm_indexes

    cc_indexes = {idx.name for idx in Base.metadata.tables["course_careers"].indexes}
    assert "uq_course_careers_course_spec_career" in cc_indexes


def test_orm_ddl_compiles_cleanly_for_postgresql_dialect() -> None:
    dialect = postgresql.dialect()
    for table_name in sorted(EXPECTED_TABLES):
        table = Base.metadata.tables[table_name]
        ddl = str(CreateTable(table).compile(dialect=dialect))
        assert f"CREATE TABLE {table_name}" in ddl
        for idx in table.indexes:
            idx_ddl = str(CreateIndex(idx).compile(dialect=dialect))
            assert "CREATE " in idx_ddl


def test_alembic_migration_chain_and_offline_sql_generation(
    monkeypatch,
    capsys,
) -> None:
    alembic_ini = API_DIR / "alembic.ini"
    alembic_cfg = AlembicConfig(str(alembic_ini))
    alembic_cfg.set_main_option("script_location", str(API_DIR / "alembic"))

    script_dir = ScriptDirectory.from_config(alembic_cfg)
    revisions = list(script_dir.walk_revisions())
    assert [rev.revision for rev in revisions] == [
        "0006_discovery_q_metadata",
        "0005_challenge_pref_attributes",
        "0004_aggregate_trigger_secdef",
        "0003_academic_record_rules",
        "0002_security_rls_grants",
        "0001_initial_schema",
    ]
    assert revisions[0].down_revision == "0005_challenge_pref_attributes"
    assert revisions[1].down_revision == "0004_aggregate_trigger_secdef"
    assert revisions[2].down_revision == "0003_academic_record_rules"
    assert revisions[3].down_revision == "0002_security_rls_grants"
    assert revisions[4].down_revision == "0001_initial_schema"
    assert revisions[5].down_revision is None

    # Generate complete offline SQL for upgrade head without connecting to PostgreSQL
    monkeypatch.setenv(
        "DATABASE_URL",
        "postgresql+psycopg://placeholder:placeholder@127.0.0.1:5432/testdb",
    )
    from app.core.config import get_settings

    get_settings.cache_clear()
    try:
        command.upgrade(alembic_cfg, "head", sql=True)
    finally:
        get_settings.cache_clear()

    sql_output = capsys.readouterr().out

    # Every MVP table created and protected by RLS
    for table_name in EXPECTED_TABLES:
        assert f"CREATE TABLE {table_name}" in sql_output
        assert f"ALTER TABLE public.{table_name} ENABLE ROW LEVEL SECURITY;" in sql_output

    # External Supabase auth.users table must never be created by migrations
    assert "CREATE TABLE auth.users" not in sql_output

    # Global & schema-scoped privilege revocations and recommendation DELETE revocation
    assert (
        "ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;"
        in sql_output
    )
    assert (
        "REVOKE UPDATE, DELETE ON public.recommendation_runs, public.recommendation_items "
        "FROM PUBLIC, anon, authenticated, service_role;" in sql_output
    )
    # VOLATILE lifecycle trigger with empty search_path
    assert "FUNCTION public.protect_discovery_session_lifecycle()" in sql_output
    assert "VOLATILE" in sql_output
    assert "SET search_path = ''" in sql_output

    # 0003 academic_records rules & atomic aggregate trigger present in upgrade SQL
    assert "ADD COLUMN completion_status" in sql_output
    assert "uq_academic_records_student_level" in sql_output
    assert "FUNCTION public.recalculate_academic_record_percentage()" in sql_output
    assert "trg_subject_marks_recalculate_aggregate" in sql_output
    assert "FOR NO KEY UPDATE" in sql_output

    # 0004 SECURITY DEFINER cascade fix & privilege revocation present in upgrade SQL
    assert "ALTER FUNCTION public.recalculate_academic_record_percentage()" in sql_output
    assert "SECURITY DEFINER" in sql_output
    assert "REVOKE ALL ON FUNCTION public.recalculate_academic_record_percentage()" in sql_output
    assert "supabase_auth_admin" not in sql_output

    # 0005 challenge & preference attribute categories present in upgrade SQL
    assert "ck_student_attributes_attribute_type_valid" in sql_output
    assert "'challenge'" in sql_output
    assert "'preference'" in sql_output

    # 0006 discovery question metadata, partial unique indexes, and trigger update
    assert "ADD COLUMN question_key TEXT NULL" in sql_output
    assert "ADD COLUMN dimension TEXT NULL" in sql_output
    assert "ck_discovery_questions_dimension_valid" in sql_output
    assert "uq_discovery_questions_session_key" in sql_output
    assert "uq_discovery_sessions_active_student" in sql_output
    assert "NEW.question_key IS DISTINCT FROM OLD.question_key" in sql_output
    assert "NEW.dimension IS DISTINCT FROM OLD.dimension" in sql_output

    # Verify 0006 -> 0005 single-step downgrade drops new metadata and restores trigger
    get_settings.cache_clear()
    try:
        command.downgrade(
            alembic_cfg,
            "0006_discovery_q_metadata:0005_challenge_pref_attributes",
            sql=True,
        )
    finally:
        get_settings.cache_clear()

    downgrade_0006_sql = capsys.readouterr().out
    assert "DROP INDEX IF EXISTS public.uq_discovery_sessions_active_student;" in downgrade_0006_sql
    assert "DROP INDEX IF EXISTS public.uq_discovery_questions_session_key;" in downgrade_0006_sql
    assert "DROP CONSTRAINT IF EXISTS ck_discovery_questions_dimension_valid" in downgrade_0006_sql
    assert "DROP COLUMN IF EXISTS dimension" in downgrade_0006_sql
    assert "DROP COLUMN IF EXISTS question_key" in downgrade_0006_sql
    assert "NEW.question_key" not in downgrade_0006_sql
    assert "NEW.dimension" not in downgrade_0006_sql

    # Verify 0005 -> 0004 single-step downgrade restores 4-category constraint
    get_settings.cache_clear()
    try:
        command.downgrade(
            alembic_cfg,
            "0005_challenge_pref_attributes:0004_aggregate_trigger_secdef",
            sql=True,
        )
    finally:
        get_settings.cache_clear()

    downgrade_0005_sql = capsys.readouterr().out
    assert "ck_student_attributes_attribute_type_valid" in downgrade_0005_sql
    for original_category in ("'strength'", "'weakness'", "'interest'", "'skill'"):
        assert original_category in downgrade_0005_sql
    assert "'challenge'" not in downgrade_0005_sql
    assert "'preference'" not in downgrade_0005_sql

    # Verify downgrade offline SQL also renders cleanly
    get_settings.cache_clear()
    try:
        command.downgrade(alembic_cfg, "head:base", sql=True)
    finally:
        get_settings.cache_clear()

    downgrade_sql = capsys.readouterr().out
    assert "SECURITY INVOKER" in downgrade_sql
    assert "DROP TRIGGER IF EXISTS trg_subject_marks_recalculate_aggregate" in downgrade_sql
    assert (
        "DROP FUNCTION IF EXISTS public.recalculate_academic_record_percentage();" in downgrade_sql
    )
    assert "DROP COLUMN completion_status" in downgrade_sql
    assert "DROP TABLE student_profiles;" in downgrade_sql
    assert "DROP FUNCTION IF EXISTS public.protect_discovery_session_lifecycle();" in downgrade_sql


def test_alembic_env_has_windows_selector_event_loop_handling() -> None:
    env_py = (API_DIR / "alembic" / "env.py").read_text(encoding="utf-8")
    assert "SelectorEventLoop" in env_py
    assert "win32" in env_py
    assert "include_object" in env_py
    assert Path(API_DIR / "alembic" / "versions" / "0001_initial_schema.py").is_file()
    assert Path(API_DIR / "alembic" / "versions" / "0002_security_rls_grants.py").is_file()
    assert Path(API_DIR / "alembic" / "versions" / "0003_academic_record_rules.py").is_file()
    assert Path(
        API_DIR / "alembic" / "versions" / "0004_fix_aggregate_trigger_cascade_security.py"
    ).is_file()
    assert Path(
        API_DIR / "alembic" / "versions" / "0005_add_challenge_preference_attributes.py"
    ).is_file()
    assert Path(API_DIR / "alembic" / "versions" / "0006_discovery_question_metadata.py").is_file()
