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

Never commit `.env` files or real credentials.

## Database & Migrations Foundation

- **ORM & Driver:** SQLAlchemy 2.x (`async`) with `psycopg` (v3) in `app/db/`.
- **Migrations (Single Source of Truth):** Alembic is configured under `apps/api/` (`alembic.ini`, `alembic/env.py`, and `alembic/versions/`). All future schema changes—tables, constraints, indexes, PostgreSQL functions, triggers, RLS policies, and grants—will be managed exclusively via Alembic revisions in `apps/api/alembic/versions/`.
- **Hosted Infrastructure:** Supabase will supply the hosted PostgreSQL database and Supabase Auth; no separate `supabase/migrations/` system is used.
- **Current Stage:** No live database is connected yet, and no migration revisions have been generated. The application starts and runs tests without `DATABASE_URL` set.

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
