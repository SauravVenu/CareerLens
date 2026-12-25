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

2. **Authentication and Data Security**
   - **Supabase Auth** manages user registration, sign-in, and session tokens (JWTs).
   - The frontend attaches the user's Supabase access token to authenticated requests sent to FastAPI.
   - The backend verifies incoming tokens and enforces user-scoped data access alongside PostgreSQL Row-Level Security (RLS) policies in Supabase.

3. **Modular, Provider-Independent AI Service Layer**
   - AI capabilities (e.g., profile analysis, career matching, and explanation generation) are isolated behind internal service interfaces in the backend.
   - Concrete model providers are implemented as swappable adapters so CareerLens can change models, add fallbacks, or mock AI responses in tests without modifying core domain logic or API handlers.

4. **Contract-First Integration**
   - Frontend and backend teams align on request/response conventions defined in [API_CONTRACT.md](./API_CONTRACT.md) before implementing cross-layer features.

## Planned Repository Structure

As implementation progresses, the repository is structured around clear ownership boundaries:

```text
CareerLens/
├── docs/                  # Architecture, workflow, team, and API documentation
├── frontend/              # Next.js, React, TypeScript, Tailwind CSS application (planned)
├── backend/               # FastAPI Python service and modular AI layer (planned)
├── supabase/              # Database migrations and Supabase configuration (planned)
├── .gitignore
└── README.md
```

*Note: Application directories (`frontend/`, `backend/`, `supabase/`) will be scaffolded in upcoming setup tasks.*
