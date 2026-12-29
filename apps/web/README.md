# CareerLens Web (`apps/web`)

Frontend web application for **CareerLens**, built with **Next.js 16 (App Router, Turbopack)**, **React 19**, **TypeScript**, and **Tailwind CSS 4**.

In the CareerLens monorepo:
- `apps/web/` — Next.js student-facing frontend
- `apps/api/` — FastAPI backend service
- `docs/` — Architecture, API contract, design, and integration documentation

---

## Prerequisites

- **Node.js** **22+** and **npm** (required by `@supabase/supabase-js` `2.121.0`, whose package metadata specifies `engines.node: ">=22.0.0"`; no root `engines` field or `.nvmrc` is pinned in this repository yet, and `@types/node` currently targets `^20`).
- **Tests note:** Running `npm test` directly against TypeScript modules uses Node.js's built-in test runner and type stripping (Node.js 22.18+ / 24+). On Node.js 22.6–22.17, run `node --experimental-strip-types --test "src/**/*.test.mjs"`.
- **Windows PowerShell note:** If script execution policy blocks `npm` or `npx` `.ps1` shims, use `npm.cmd` and `npx.cmd`.

---

## Installation & Local Development

Run commands from `apps/web/`:

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. That origin matches the FastAPI backend's default local CORS allowlist (`http://localhost:3000`) documented in [docs/FRONTEND_INTEGRATION_GUIDE.md](../../docs/FRONTEND_INTEGRATION_GUIDE.md).

---

## Environment Setup

1. Copy `.env.example` to `.env.local` (gitignored):

   **PowerShell:**
   ```powershell
   Copy-Item .env.example .env.local
   ```

   **macOS / Linux / Git Bash:**
   ```bash
   cp .env.example .env.local
   ```

2. Fill in the three public variables using values from your shared Supabase dev project and backend environment:

| Variable | Example / Default | Purpose & Validation (`src/lib/env.ts`) |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | *(set locally)* | Root Supabase project URL. Must be a clean origin with no path (do **not** append `/rest/v1`), query string, or fragment. Requires `https://` for non-local hosts (`http://` allowed only for `localhost` / loopback). |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | *(set locally)* | Supabase publishable key for browser-side auth via `@supabase/ssr`. Accepts `sb_publishable_*` keys and legacy `anon` JWT keys; rejects `sb_secret_*`, legacy `service_role` JWTs, malformed JWTs, and unknown key formats. |
| `NEXT_PUBLIC_API_BASE_URL` | `http://127.0.0.1:8000` | Base URL for the FastAPI backend. Must **not** end in `/api/v1` (routes add `/api/v1` themselves). Requires `https://` for non-local hosts (`http://` allowed only for `localhost` / loopback). |

Validation runs lazily inside `src/lib/env.ts` getters so `next build` does not crash if `.env.local` is absent. Restart `npm run dev` after editing `.env.local`.

---

## Security Notes

- **Never commit `.env.local`** or any file containing real credentials (`apps/web/.gitignore` ignores `.env*` while explicitly allowing `!.env.example`).
- **Never expose server-only secrets in `apps/web/`:** `SUPABASE_SECRET_KEY`, `DATABASE_URL`, and AI provider API keys must remain strictly on the backend (`apps/api/`) and must never use a `NEXT_PUBLIC_` prefix.

---

## Scripts & Verification Commands

Defined in `apps/web/package.json`:

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js development server on `http://localhost:3000` |
| `npm run lint` | Run ESLint (`eslint` with `eslint-config-next`) |
| `npm test` | Run focused Node.js built-in tests (`node --test "src/**/*.test.mjs"`) |
| `npm run build` | Run the production build (`next build`) |
| `npm run start` | Serve the production build locally (`next start`) |

Run TypeScript validation directly (no `typecheck` script is currently defined in `package.json`):

```bash
npx tsc --noEmit
```

*(On Windows PowerShell where `.ps1` shims are blocked, use `npx.cmd tsc --noEmit` and `npm.cmd run ...`.)*

---

## Current Integration Status

### Implemented Foundations
- **UI routes:** `/` (landing page + fictional 3-card interactive preview), `/signup`, `/login`, `/verify-email`, `/forgot-password`, and `/profile`.
- **Stage 2 contract alignment:** Authoritative `snake_case` API interfaces (`src/types/api.ts`), internal `camelCase` profile models/validators (`src/types/profile.ts`), and pure `camelCase` ↔ `snake_case` / individual CRUD diff mappers (`src/lib/profileApiMappers.ts`).
- **Client infrastructure:**
  - `src/lib/env.ts` — validated public env getters (`NEXT_PUBLIC_*` only).
  - `src/lib/supabase.ts` — browser-guarded `@supabase/ssr` `createBrowserClient` singleton foundation.
  - `src/lib/apiClient.ts` — typed HTTP transport layer attaching `Authorization: Bearer <token>`, deduplicated single `401` session refresh & retry, `X-Request-ID` tracing, `ApiErrorEnvelope` normalization via `isApiErrorEnvelope()`, HTTP `204` handling, and empty `PATCH` body rejection.
- **Stage 2 documentation:** Complete architecture, component, design-system, navigation, and UI specification docs under `docs/`.

### Pending Live Integration (Awaiting Shared Supabase Config & Stage 3+ Wiring)
- Connecting `/signup`, `/login`, `/verify-email`, `/forgot-password`, and Google sign-in to live Supabase Auth (currently UI-only placeholders).
- Confirming live Supabase email verification mode (6-digit OTP vs. confirmation link).
- Adding `/auth/callback`, `/reset-password`, `/dashboard`, route protection middleware, and a `Sign out` control.
- Wiring `/profile` to live `/api/v1/auth/me`, `/api/v1/profile`, `/api/v1/profile/attributes`, and `/api/v1/academics` CRUD endpoints (currently session-only React state).
- Replacing the landing page `#login` toast placeholder in `src/app/page.tsx` with a real `/login` link.

---

## Related Documentation

- [Frontend Architecture](../../docs/FRONTEND_ARCHITECTURE.md)
- [Component Structure](../../docs/COMPONENT_STRUCTURE.md)
- [Wireframes & Design System](../../docs/WIREFRAMES_AND_DESIGN_SYSTEM.md)
- [Navigation Flow](../../docs/NAVIGATION_FLOW.md)
- [UI Component Specification](../../docs/UI_COMPONENT_SPECIFICATION.md)
- [API Contract](../../docs/API_CONTRACT.md)
- [Frontend Integration Guide](../../docs/FRONTEND_INTEGRATION_GUIDE.md)
