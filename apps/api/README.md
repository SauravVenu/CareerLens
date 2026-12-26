# CareerLens API (`apps/api`)

FastAPI backend service for CareerLens.

## Prerequisites

- **Python 3.14.11** (pinned in the repository root `.python-version`)
- **[uv](https://docs.astral.sh/uv/)** for virtual-environment and dependency management

## Installation

From `apps/api/`:

```bash
uv sync
```

This creates a local virtual environment (`.venv/`) using Python 3.14.11 and installs both runtime and development dependencies from `pyproject.toml` and `uv.lock`.

## Environment Setup

1. Copy `.env.example` to `.env` if you need local overrides:

```bash
cp .env.example .env
```

2. All settings have sensible development defaults and can be overridden via environment variables:

| Variable | Default | Description |
| --- | --- | --- |
| `APP_NAME` | `CareerLens API` | OpenAPI application title |
| `SERVICE_NAME` | `careerlens-api` | Service identifier returned by `/health` |
| `APP_VERSION` | `0.1.0` | Application version |
| `ENVIRONMENT` | `development` | Runtime environment (`development`, `staging`, `production`) |
| `API_V1_PREFIX` | `/api/v1` | Prefix for versioned business endpoints |
| `CORS_ORIGINS` | `["http://localhost:3000"]` | JSON list of allowed frontend origins |
| `DATABASE_URL` | *(unset)* | Optional PostgreSQL connection URL (`postgresql+psycopg://...`) |
| `SUPABASE_URL` | *(unset)* | Optional Supabase project URL (`https://<project>.supabase.co`) |
| `SUPABASE_PUBLISHABLE_KEY` | *(unset)* | Optional Supabase publishable key for Path A student-scoped clients |
| `SUPABASE_SECRET_KEY` | *(unset)* | Optional server-only Supabase secret key for Path B privileged clients |

Never commit `.env` files or real credentials.

## Database, Supabase Clients & Migrations Foundation

- **Runtime Data Access (Approach A):** Isolated Supabase client factories live in `app/core/supabase.py`:
  - `create_student_supabase_client(...)` (**Path A**): fresh per-request client using `SUPABASE_PUBLISHABLE_KEY` + verified student JWT (`persist_session=False`, `auto_refresh_token=False`).
  - `create_privileged_supabase_client(...)` (**Path B**): separately initialized server-only client using `SUPABASE_SECRET_KEY` (never attaches a student JWT).
- **Migrations (Single Source of Truth):** SQLAlchemy 2.x (`app/db/`) and Alembic (`alembic.ini`, `alembic/env.py`, `alembic/versions/`) manage all future schema migrations. SQLAlchemy sessions must not be used for student-scoped requests without an explicitly verified RLS context.
- **Hosted Infrastructure:** Supabase will supply the hosted PostgreSQL database and Supabase Auth; no separate `supabase/migrations/` system is used.
- **Current Stage:** No live Supabase project or database is connected yet, and no migration revisions have been generated. The application starts and runs tests without `DATABASE_URL` or `SUPABASE_*` set.

## Running Locally

From `apps/api/`:

```bash
uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Available endpoints:
- Health check: `GET http://127.0.0.1:8000/health`
- Interactive OpenAPI docs: `http://127.0.0.1:8000/docs`

## Testing & Linting

Run tests with pytest:

```bash
uv run pytest
```

Run Ruff lint and format checks:

```bash
uv run ruff check .
uv run ruff format --check .
```
