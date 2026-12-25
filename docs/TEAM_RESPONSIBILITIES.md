# CareerLens Team Responsibilities

CareerLens is developed collaboratively by a two-developer team with clear primary ownership areas and shared responsibility for end-to-end quality.

## Ownership Matrix

| Area | Primary Owner | Directories | Responsibilities |
| --- | --- | --- | --- |
| **Frontend** | **Tarun** | `apps/web/` | Next.js application architecture, React components, TypeScript types, Tailwind CSS styling, responsive UI/UX, client-side validation/state, and consuming backend APIs. |
| **Backend, Database, Auth & AI** | **Sourav** | `apps/api/`, `supabase/` | FastAPI application architecture, Python services, Supabase/PostgreSQL schema and Row-Level Security (RLS), Supabase Auth token verification, and the modular provider-independent AI recommendation engine. |
| **Integration, Testing & Deployment** | **Both (Tarun & Sourav)** | `docs/`, repo-wide | API contract alignment, frontend-backend integration, automated and manual testing, code reviews, CI/CD setup, and production deployment. |

## Detailed Responsibilities

### Tarun — Frontend
- Build and maintain the Next.js, React, TypeScript, and Tailwind CSS codebase.
- Implement user-facing flows for authentication, student profile input (academic background, skills, strengths, weaknesses), and career recommendation views.
- Manage client-side API integration, loading/error states, and accessibility.
- Propose frontend-driven adjustments to [API_CONTRACT.md](./API_CONTRACT.md) when UI requirements evolve.

### Sourav — Backend, Database, Auth & AI
- Build and maintain the FastAPI Python backend.
- Design and manage the PostgreSQL database schema, migrations, and security policies in Supabase.
- Integrate Supabase Auth on the backend to verify user identity and protect user data.
- Architect and implement the modular, provider-independent AI service layer and career recommendation logic.
- Maintain API conventions and document finalized endpoints in [API_CONTRACT.md](./API_CONTRACT.md) as they are built.

### Shared — Integration, Testing & Deployment
- Agree on API request/response conventions before cross-layer implementation.
- Review each other's pull requests promptly and thoroughly.
- Verify end-to-end flows across frontend, backend, Supabase, and AI services.
- Manage environment variable templates (`.env.example`), testing standards, and deployment pipelines.

## Collaboration & Handoff Protocol

- **Before starting cross-layer work:** Align on data shapes and conventions in [API_CONTRACT.md](./API_CONTRACT.md).
- **When a PR changes shared behavior:** Tag the other developer for review and note any required environment or configuration updates in the PR description.
- **When blocked on an unimplemented dependency:** Use agreed mock data or stubs on the consumer side so frontend and backend progress in parallel without waiting.
