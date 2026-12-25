# CareerLens

AI-powered personalized career discovery and recommendation platform that helps students identify suitable career paths based on their academic background, skills, strengths and weaknesses.

## Project Overview

CareerLens helps students explore and evaluate career options tailored to their individual profiles. By combining structured student inputs—academic history, technical and soft skills, strengths, and areas for growth—with a modular AI recommendation engine, CareerLens delivers clear, personalized career guidance.

## Technology Stack

- **Frontend:** Next.js, React, TypeScript, Tailwind CSS
- **Backend:** FastAPI, Python
- **Database & Authentication:** Supabase, PostgreSQL, Supabase Auth
- **AI Layer:** Modular, provider-independent AI service layer

## Planned Architecture

CareerLens separates presentation, business logic, data persistence, and AI orchestration into distinct layers:

- **Next.js Frontend (`apps/web/`)** handles user interfaces, onboarding/profile workflows, and recommendation views.
- **FastAPI Backend (`apps/api/`)** enforces validation, authorization, business logic, and API contracts.
- **Supabase (`supabase/`)** provides user authentication (Supabase Auth), PostgreSQL database migrations, and configuration.
- **Modular AI Service Layer** (inside `apps/api/`) abstracts AI/LLM providers behind internal interfaces so models can be swapped or tested independently.

Planned monorepo layout:

- `apps/web/` – Next.js frontend
- `apps/api/` – FastAPI backend
- `supabase/` – Database migrations and configuration
- `docs/` – Project documentation

For full architectural details, see [docs/PROJECT_ARCHITECTURE.md](docs/PROJECT_ARCHITECTURE.md).

## Team Responsibilities

- **Tarun:** Frontend (Next.js, React, TypeScript, Tailwind CSS)
- **Sourav:** Backend, database, authentication, AI, and recommendations (FastAPI, Python, Supabase, AI service layer)
- **Both:** Integration, testing, code reviews, and deployment

See [docs/TEAM_RESPONSIBILITIES.md](docs/TEAM_RESPONSIBILITIES.md) for the full ownership matrix and collaboration protocol.

## Development Workflow

All work follows a branch-and-pull-request workflow targeting `main`—direct commits to `main` are not permitted.

- Branch naming, commit conventions, PR checklists, and conflict prevention are documented in [docs/DEVELOPMENT_WORKFLOW.md](docs/DEVELOPMENT_WORKFLOW.md).
- Frontend–backend communication standards are documented in [docs/API_CONTRACT.md](docs/API_CONTRACT.md).

## Documentation & Setup Reference

| Document | Description |
| --- | --- |
| [Project Architecture](docs/PROJECT_ARCHITECTURE.md) | System layers, tech stack, and planned repository layout |
| [Development Workflow](docs/DEVELOPMENT_WORKFLOW.md) | Branching, commits, PRs, code review, and conflict prevention |
| [Team Responsibilities](docs/TEAM_RESPONSIBILITIES.md) | Developer ownership and collaboration protocol |
| [API Contract](docs/API_CONTRACT.md) | Frontend–backend communication and error-handling conventions |

*Local application setup instructions (frontend, backend, and Supabase environment configuration) will be added once the initial service scaffolds are created.*
