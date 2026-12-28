# CareerLens Navigation Flow

> **Status:** Distinguishes **currently implemented client-side navigation** on `phase-2/frontend-stage2-completion` from **planned Stage 3+ authenticated routing** defined by `docs/FRONTEND_INTEGRATION_GUIDE.md`. Unimplemented redirects and guards are explicitly marked.

---

## 1. Current Implemented Navigation (UI-Only)

```mermaid
flowchart LR
    Landing["/ (Landing)"] -- "#preview anchor" --> Landing
    Landing -. "Log in (#login toast placeholder)" .-> Login["/login"]
    Signup["/signup"] -- "Next Link" --> Login
    Login -- "Next Link" --> Signup
    Login -- "Forgot password?" --> Forgot["/forgot-password"]
    Forgot -- "Next Link" --> Login
    Signup -- "router.push on valid local form (NO account created)" --> Verify["/verify-email?email=..."]
    Verify -- "Back to signup" --> Signup
    Verify -- "Log in" --> Login
    AuthBack["/signup, /login, /verify-email, /forgot-password"] -- "Brand / Back link" --> Landing
    Profile["/profile"] -- "CareerLens logo" --> Landing
```

### Verified Link-by-Link Matrix

| From | Control | Actual Current Behavior | Status |
| --- | --- | --- | --- |
| `/` | Header `How it works` | Smooth scroll to `#how-it-works` | Implemented |
| `/` | Header `Find my options` / Hero & CTA buttons | Smooth scroll to `#preview` | Implemented |
| `/` | Header `Log in` | Calls `handleLoginClick` (`href="#login"`) showing toast: *"Connect this link to your Next.js /login route."* | **Broken Placeholder** |
| `/` | Any link to `/signup` or `/profile` | None exist on `/` | Missing |
| `/signup` | Valid form submit | `router.push('/verify-email?email=...')` locally (no account created) | Placeholder |
| `/signup` | `Log in` links / `← Back to landing page` | `next/link` to `/login` / `/` | Implemented |
| `/login` | Valid form submit | Displays static message; **does not redirect** | Placeholder |
| `/login` | `Forgot password?` / `Sign up` / `← Back to landing page` | `next/link` to `/forgot-password` / `/signup` / `/` | Implemented |
| `/verify-email` | Valid 6-digit OTP submit | Displays static message; **does not redirect** | Placeholder |
| `/verify-email` | `← Back to signup` / `Log in` / `Back to landing page` | `next/link` to `/signup` / `/login` / `/` | Implemented |
| `/forgot-password` | Valid submit | Switches to local confirmation view (`Return to log in` → `/login`) | Placeholder |
| `/profile` | `CareerLens` logo | `next/link` to `/` | Implemented |
| `/profile` | Inbound link from any other page | **None** — reachable only by typing `/profile` directly | Missing |
| `/profile` | `Sign out` control | **None** | Missing |

---

## 2. Planned Authenticated & Verification Flow (Stage 3 — Not Implemented)

Based on `docs/FRONTEND_INTEGRATION_GUIDE.md` §2 and confirmed decisions:

```mermaid
flowchart TD
    Landing["/"] --> Signup["/signup"]
    Landing --> Login["/login"]
    Signup -- "supabase.auth.signUp (full_name metadata)" --> Verify["/verify-email"]
    Verify -- "OTP verify (Requires Supabase Confirmation)" --> CheckMe["GET /api/v1/auth/me"]
    Login -- "supabase.auth.signInWithPassword" --> CheckMe
    Signup -. "Google OAuth" .-> Callback["/auth/callback (MISSING)"]
    Login -. "Google OAuth" .-> Callback
    Callback --> CheckMe
    Login --> Forgot["/forgot-password"]
    Forgot -- "resetPasswordForEmail" --> Reset["/reset-password (MISSING)"]
    Reset --> Login
    CheckMe -- "profile_exists === false" --> ProfileOnboard["/profile (Onboarding: POST /profile)"]
    CheckMe -- "profile_exists === true" --> Returning["/dashboard (MISSING) or /profile (TBD)"]
    ProfileOnboard --> Returning
```

---

## 3. Missing Routes, Guards & Dependencies

| Item | Status | Impact / Dependency |
| --- | --- | --- |
| **Landing `Log in` → `/login` link** | Missing | Users cannot navigate from `/` to `/login` without editing `page.tsx`. |
| **Auth Route Guards / Middleware** | Not Implemented | `/profile` is currently publicly accessible with no session check. Stage 3 must guard authenticated routes and redirect unauthenticated visitors to `/login`. |
| **Session Expiry (`401`) Redirect** | Not Implemented | No handler yet to refresh expired Supabase JWT once or sign out and redirect to `/login`. |
| **`/auth/callback` route** | Not Implemented | Required for Google OAuth PKCE/code exchange (and link-based email confirmation if selected). |
| **`/reset-password` route** | Not Implemented | Required target for Supabase `resetPasswordForEmail({ redirectTo })`. |
| **`/dashboard` route** | Not Implemented | Referenced by `docs/FRONTEND_INTEGRATION_GUIDE.md` §2.4 as the returning-student destination. Joint confirmation needed on whether returning students temporarily land on `/profile`. |
| **OTP vs. Link Verification Config** | Requires Confirmation | `VerifyEmailForm.tsx` assumes 6-digit OTP (`verifyOtp`), whereas `docs/FRONTEND_INTEGRATION_GUIDE.md` §2.2 currently describes `emailRedirectTo` link confirmation. Live Supabase Auth config must be confirmed with Sourav. |
| **Post-Login Sign Out Action** | Not Implemented | Needed in `/profile` (and future `/dashboard`) header to call `supabase.auth.signOut()` and redirect to `/login`. |
