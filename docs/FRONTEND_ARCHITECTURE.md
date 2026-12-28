# CareerLens Frontend Architecture

> **Status:** Stage 2 formal frontend architecture documentation reflecting the actual implementation on `phase-2/frontend-stage2-completion` (based on `origin/main` @ `ebb9528`).
> **Integration Status:** **UI-only shell today.** No Supabase SDK, live FastAPI network requests, route protection middleware, or browser storage persistence are implemented yet.

---

## 1. Technology Stack & Tooling

Verified from `apps/web/package.json`, `apps/web/next.config.ts`, and `apps/web/tsconfig.json`:

| Layer | Technology / Setting | Status |
| --- | --- | --- |
| **Framework** | Next.js `16.5.3` (App Router, Turbopack), `cacheComponents: true`, `partialPrefetching: true` | Implemented |
| **UI Library** | React `19.3.1`, `react-dom` `19.3.1` | Implemented |
| **Language** | TypeScript `^5` (`strict: true`, `isolatedModules: true`, `@/*` → `./src/*`) | Implemented |
| **Styling** | Tailwind CSS `4.3.3` via `@tailwindcss/turbopack` loader + scoped CSS stylesheets | Implemented |
| **Typography** | `DM_Sans` (`normal`, `italic`) & `Plus_Jakarta_Sans` via `next/font/google` | Implemented |
| **Linting** | ESLint `^10` with `eslint-config-next` `16.5.3` | Implemented |
| **Auth / API Client** | `@supabase/supabase-js` / `@supabase/ssr` and HTTP client wrapper | Not Implemented (Stage 3+) |
| **Testing** | Unit, component, or E2E test framework (Vitest/Jest/Playwright) | Not Implemented |

---

## 2. Directory Structure (`apps/web/src/`)

```text
apps/web/src/
├── app/
│   ├── layout.tsx                   # RootLayout (Server Component): fonts, metadata, globals.css
│   ├── globals.css                  # Shared tokens, landing page, and auth screen styles
│   ├── page.tsx                     # / — Landing page + interactive 3-card sample preview (Client)
│   ├── signup/page.tsx              # /signup — AuthLayout + SignupForm
│   ├── login/page.tsx               # /login — AuthLayout + LoginForm
│   ├── verify-email/page.tsx        # /verify-email — AuthLayout + Suspense + VerifyEmailForm
│   ├── forgot-password/page.tsx     # /forgot-password — AuthLayout + ForgotPasswordForm
│   └── profile/
│       ├── page.tsx                 # /profile — StudentProfileWorkspace (Server wrapper)
│       └── profile.css              # Scoped stylesheet for /profile
├── components/
│   ├── auth/                        # AuthLayout, GoogleAuthButton, 4 auth form components
│   └── profile/                     # StudentProfileWorkspace + 7 profile section/header components
├── data/
│   └── mockStudentProfile.ts        # Blank initial StudentProfileState factory (legacy filename)
├── lib/
│   └── profileApiMappers.ts         # Pure Stage 2 camelCase <-> snake_case & CRUD diff mappers (no fetch)
└── types/
    ├── api.ts                       # Authoritative snake_case request/response & CRUD operation types
    └── profile.ts                   # Internal camelCase profile models, constants, validators
```

Static image assets for the landing page reside in `apps/web/public/images/` (`data-analytics.jpg`, `electronics-engineering.jpg`, `product-design.jpg`, `software-development.jpg`, `student-robotics.jpg`, `students-campus.jpg`).

---

## 3. Route & Page Responsibilities

| Route | Entry File | Rendering | Current Responsibility | Live Backend? |
| --- | --- | --- | --- | --- |
| `/` | `apps/web/src/app/page.tsx` | Client Component | Marketing hero, 3 polaroid snapshots, interactive 3-card fictional preview, How It Works, CTA, footer. | **No** (static sample data; `Log in` link shows toast placeholder). |
| `/signup` | `apps/web/src/app/signup/page.tsx` | Server wrapper → Client `SignupForm` | Collects full name, email, password, confirm password. Education level intentionally omitted (collected in `/profile`). | **No** (navigates to `/verify-email?email=...` locally only). |
| `/login` | `apps/web/src/app/login/page.tsx` | Server wrapper → Client `LoginForm` | Collects email & password, links to `/forgot-password` and `/signup`. | **No** (displays static placeholder message). |
| `/verify-email` | `apps/web/src/app/verify-email/page.tsx` | Server wrapper (`<Suspense>`) → Client `VerifyEmailForm` | 6-digit numeric OTP input, 6-dot progress visual, 30-second resend timer. | **No** (regex format check only; accepts any 6 digits). |
| `/forgot-password` | `apps/web/src/app/forgot-password/page.tsx` | Server wrapper → Client `ForgotPasswordForm` | Collects email and displays a local confirmation view. | **No** (sends no email). |
| `/profile` | `apps/web/src/app/profile/page.tsx` | Server wrapper → Client `StudentProfileWorkspace` | Education level, board, Class 10/12 academic records & subject marks, self-description, 4-tab attributes editor, session-only Save/Discard bar. | **No** (session-only React state; zero browser storage). |

**Planned / Not Yet Implemented Routes:** `/auth/callback` (OAuth/email confirmation callback), `/reset-password` (recovery target), `/dashboard` (referenced in `docs/FRONTEND_INTEGRATION_GUIDE.md` §2.4).

---

## 4. Component Hierarchy

```mermaid
flowchart TD
    Root["RootLayout (layout.tsx)"] --> Home["Home (/)"]
    Root --> SignupPage["/signup (page.tsx)"]
    Root --> LoginPage["/login (page.tsx)"]
    Root --> VerifyPage["/verify-email (page.tsx)"]
    Root --> ForgotPage["/forgot-password (page.tsx)"]
    Root --> ProfilePage["/profile (page.tsx)"]

    SignupPage --> AuthLayout1["AuthLayout"] --> SignupForm["SignupForm"] --> GoogleBtn1["GoogleAuthButton"]
    LoginPage --> AuthLayout2["AuthLayout"] --> LoginForm["LoginForm"] --> GoogleBtn2["GoogleAuthButton"]
    VerifyPage --> AuthLayout3["AuthLayout"] --> Suspense["Suspense"] --> VerifyForm["VerifyEmailForm"]
    ForgotPage --> AuthLayout4["AuthLayout"] --> ForgotForm["ForgotPasswordForm"]

    ProfilePage --> Workspace["StudentProfileWorkspace"]
    Workspace --> Header["ProfileHeader"]
    Workspace --> Welcome["ProfileWelcome"]
    Workspace --> Basic["BasicInfoSection"]
    Workspace --> AcadSec["AcademicRecordsSection"]
    Workspace --> SelfDesc["SelfDescriptionSection"]
    Workspace --> Attrs["StudentAttributesSection"]

    AcadSec --> AcadCard["AcademicRecordCard (10th / 12th)"]
    AcadCard --> SubjEditor["SubjectMarksEditor"]
```

---

## 5. State Ownership & Data Flow

1. **Auth Forms (`SignupForm`, `LoginForm`, `VerifyEmailForm`, `ForgotPasswordForm`):** Each form owns its own controlled input values, validation errors, `hasSubmitted` flag, visibility toggles, and placeholder status notices. No global auth context exists yet.
2. **Landing Preview (`Home`):** Owns `currentIndex`, `picks`, `animClass`, and toast state locally. No data leaves the component.
3. **Student Profile (`StudentProfileWorkspace`):** Single source of truth for the profile editor:
   - Holds `draft: StudentProfileState`, `savedSnapshot` (JSON string for dirty detection), `statusMessage`, `focusTargets`, and `resetKey`.
   - Passes slice props and update callbacks down to controlled section components (`BasicInfoSection`, `AcademicRecordsSection`, `SelfDescriptionSection`, `StudentAttributesSection`).
   - `StudentAttributesSection` additionally owns transient UI state (`activeTab`, `editingId`, `pending` inputs per tab). Calling `Discard` increments `resetKey` to remount and cleanly reset tab/edit state.
   - `SubjectMarksEditor` owns only DOM input refs for keyboard focus management after adding/removing rows.
4. **No Browser Storage of Credentials/Profiles:** Neither auth nor profile screens write passwords, OTPs, tokens, or student data to `localStorage`, `sessionStorage`, or cookies.

---

## 6. Frontend / Backend Integration Boundaries

When Stage 3 integration begins (following `docs/API_CONTRACT.md` and `docs/FRONTEND_INTEGRATION_GUIDE.md`):

- **Allowed frontend environment variables (`apps/web/.env.local`, gitignored):** Only `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `NEXT_PUBLIC_API_BASE_URL`. **Never** place `SUPABASE_SECRET_KEY` or `DATABASE_URL` in frontend code or env vars.
- **Boundary serialization:** Internal React state stays `camelCase` (`src/types/profile.ts`). All API request/response contracts use `snake_case` (`src/types/api.ts`), translated solely by pure mappers (`src/lib/profileApiMappers.ts`).
- **Backend-owned integrity:** FastAPI (`apps/api/`) owns JWT verification (JWKS `ES256`/`RS256`), RLS enforcement (Path A student-scoped client), UUID/timestamp generation, case-insensitive uniqueness, and atomic `overall_percentage` calculation (migrations `0003`/`0004`). Frontend mappers never send `id`, `student_id`, `created_at`, `updated_at`, or computed aggregates.
- **Out of scope for Stage 2:** Marksheet uploads, Supabase Storage buckets, OCR pipelines, dashboard screens, discovery/recommendation views, and live network requests.
