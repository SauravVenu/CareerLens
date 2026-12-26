# CareerLens Project Architecture

## Overview

CareerLens is an AI-powered personalized career discovery and recommendation platform that helps students identify suitable career paths based on their academic background, skills, strengths, and weaknesses.

The system is designed as a cleanly separated full-stack web application with a typed frontend, a Python API backend, a managed PostgreSQL database and authentication layer via Supabase, and a provider-independent AI service layer.

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | Next.js, React, TypeScript, Tailwind CSS |
| **Backend** | FastAPI, Python |
| **Database & Authentication** | Supabase, PostgreSQL, Supabase Auth |
| **AI & Recommendations** | Modular, provider-independent AI service layer |

## Planned System Architecture

```text
+-----------------------------------+
|        Frontend (Next.js)         |
|  React, TypeScript, Tailwind CSS  |
+-----------------+-----------------+
                  |
                  | HTTPS / JSON (Bearer JWT)
                  v
+-----------------------------------+       +-------------------------------+
|         Backend (FastAPI)         | ----> |   Modular AI Service Layer    |
|  Validation, Business Logic, API  |       |  (Provider-Independent Core)  |
+-----------------+-----------------+       +---------------+---------------+
                  |                                         |
                  | SQL / Supabase SDK                      | Pluggable Adapters
                  v                                         v
+-----------------------------------+       +-------------------------------+
|      Supabase / PostgreSQL        |       |   External LLM / AI Providers |
|    Database + Supabase Auth       |       +-------------------------------+
+-----------------------------------+
```

## Architectural Principles

1. **Clear Layer Separation**
   - The frontend owns presentation, routing, client-side state, and user interaction.
   - The backend owns business logic, input validation, authorization enforcement, recommendation orchestration, and external AI calls.
   - Sensitive API keys and AI provider credentials are never exposed to the browser.

2. **Authentication, SQLAlchemy, and Data Security**
   - **Supabase Auth** manages user registration, sign-in, and session tokens (JWTs).
   - The frontend attaches the user's Supabase access token to authenticated requests sent to FastAPI.
   - **Critical SQLAlchemy vs. RLS distinction:** SQLAlchemy creates server-side PostgreSQL connections and sessions—it does **not** automatically inherit the authenticated student's JWT identity, and verifying a JWT in FastAPI does **not** automatically establish `auth.uid()` for PostgreSQL RLS. Merely querying through SQLAlchemy does not guarantee student-level row isolation.
   - **Selected runtime integration strategy (Approach A):** CareerLens uses isolated Supabase clients (`apps/api/app/core/supabase.py`) for runtime operations—a per-request student-scoped client (**Path A**, publishable key + verified student JWT, enforced by RLS) and a separately initialized server-only privileged client (**Path B**, secret key, never attaching a student JWT). SQLAlchemy/Alembic remain the database migration foundation; SQLAlchemy sessions must **not** be used for student-scoped requests without an explicitly verified transaction-local RLS context. See [DATABASE_SCHEMA.md](./DATABASE_SCHEMA.md) (Section 6.3) for full details.
   - **Migration governance:** Alembic (`apps/api/alembic/versions/`) is the single migration system, using an appropriately restricted migration credential. Migrations must **never** run automatically during normal API startup.

3. **Modular, Provider-Independent AI Service Layer**
   - AI capabilities (e.g., profile analysis, career matching, and explanation generation) are isolated behind internal service interfaces in the backend.
   - Concrete model providers are implemented as swappable adapters so CareerLens can change models, add fallbacks, or mock AI responses in tests without modifying core domain logic or API handlers.

4. **Contract-First Integration**
   - Frontend and backend teams align on request/response conventions defined in [API_CONTRACT.md](./API_CONTRACT.md) before implementing cross-layer features.

## Planned Repository Structure

As implementation progresses, the repository is structured around clear ownership boundaries:

```text
CareerLens/
├── apps/
│   ├── web/               # Next.js, React, TypeScript, Tailwind CSS frontend
│   └── api/               # FastAPI Python backend, SQLAlchemy 2.x, Alembic migrations (alembic/versions/), and modular AI layer
├── docs/                  # Project documentation
├── .gitignore
└── README.md
```

*Note: **Alembic** (`apps/api/alembic/versions/`) is the single source of truth for all database migrations (tables, constraints, triggers, RLS policies, and grants). SQLAlchemy 2.x handles application database interaction, while Supabase provides the hosted PostgreSQL database and Supabase Auth—do not create a second migration system under `supabase/migrations/`. No live database is connected yet.*
