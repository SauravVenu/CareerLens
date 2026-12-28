# CareerLens UI Component Specification

> **Status:** Captures actual implemented behavior, client validation, error messages, accessibility, and **explicitly missing async/API states** on `phase-2/frontend-stage2-completion`.
> **Backend Alignment Note:** Schema limits cited below come directly from `docs/API_CONTRACT.md` §7 and `apps/api/app/schemas/{profile,academics}.py`. None of these components execute network requests today.

---

## 1. Cross-Component State Matrix

| State | Auth Forms (`/signup`, `/login`, `/verify-email`, `/forgot-password`) | Student Profile (`/profile`) | Status |
| --- | --- | --- | --- |
| **Default / Idle** | Controlled empty inputs, active primary button | Blank new profile (`Welcome!`, level unselected, sticky note visible, `Discard`/`Save` disabled) | Implemented |
| **Focus / Keyboard Nav** | Global `3px solid #1E1B3A` `:focus-visible`, focus-first-invalid on submit | Arrow/Home/End tab navigation (`StudentAttributesSection`), auto-focus on row add/remove (`SubjectMarksEditor`) | Implemented |
| **Client Validation Error** | Inline field `<p class="auth-field-error">`, `aria-invalid`, `aria-describedby`, summary `role="alert"` | Row-level `<p class="profile-rerr" aria-live="polite">`, `aria-invalid` on bad numeric inputs, focus first invalid on Save | Implemented |
| **Empty State** | Default blank inputs | Prompts to select level, `"No subjects added yet."`, `"No <category> added yet."`, aggregate hint instead of `0%` | Implemented |
| **Success / Saved** | Static placeholder confirmation notice (`role="status"`) | `"✓ Saved for this session"` (in-memory only; **not persisted to backend**) | Implemented (local only) |
| **Async Loading / Hydration** | — | None (no skeleton or loading spinner when fetching `GET /profile`, `/attributes`, `/academics`) | **Missing (Stage 3+)** |
| **Submitting / Pending** | — | None (buttons do not disable/show spinner during network requests) | **Missing (Stage 3+)** |
| **API Error Handling (`401`/`404`/`409`/`422`/`503`)** | — | None (no parsing of `{ error: { code, message, details }, request_id }`) | **Missing (Stage 3+)** |
| **Network Retry UX** | — | None (no retry action on timeout or `503 SERVICE_UNAVAILABLE`) | **Missing (Stage 3+)** |

---

## 2. Authentication Components Specification

### 2.1 `SignupForm` (`apps/web/src/components/auth/SignupForm.tsx`)
- **Fields:** `fullName` (required, `autoComplete="name"`), `email` (required, `autoComplete="email"`), `password` (required, `minLength={8}`, show/hide toggle with `aria-pressed`), `confirmPassword` (required, show/hide toggle). Education level is **intentionally absent**.
- **Implemented validation & messages:**
  - Empty name: `"Please enter your full name."`
  - Empty / malformed email: `"Please enter your email address."` / `"Enter a valid email address, such as you@example.com."`
  - Empty / short password: `"Please create a password."` / `"Password must be at least 8 characters long."`
  - Empty / mismatched confirm: `"Please confirm your password."` / `"Passwords do not match. Enter the same password again."`
  - Form summary (`role="alert"`): `"Please fix the highlighted fields above to continue."`
- **Current submit behavior:** Calls `router.push('/verify-email?email=...')` (UI-only; no account created).
- **Google button notice:** `"Google sign-in is coming soon. Please sign up with your email for now."`
- **Backend gap:** Add `maxLength={200}` on `fullName` to match `StudentProfileCreate.full_name`; wire `supabase.auth.signUp` and handle real Supabase auth errors in Stage 3.

### 2.2 `LoginForm` (`apps/web/src/components/auth/LoginForm.tsx`)
- **Fields:** `email` (`autoComplete="username"`), `password` (`minLength={8}`, show/hide toggle), `Forgot password?` link.
- **Validation:** Same email & min-8-character password checks as `SignupForm`.
- **Current submit behavior:** Displays `"Thanks for entering your details! Account sign-in will be enabled once student accounts go live."` (no session created, no redirect).
- **Google button notice:** `"Google sign-in is coming soon. Please use email for now."`
- **Missing states:** Invalid-credentials error, unverified-email prompt, loading spinner, redirect after login.

### 2.3 `VerifyEmailForm` (`apps/web/src/components/auth/VerifyEmailForm.tsx`)
- **Fields:** Single numeric input (`inputMode="numeric"`, `autoComplete="one-time-code"`, `maxLength={6}`, paste-safe digit stripping) + 6 visual dot indicators + `Resend code` button (disabled while `secondsLeft > 0`, 30s countdown).
- **Validation & messages:** Non-6-digit code → `"Please enter all 6 digits of the verification code."` + summary `"Please enter a complete 6-digit numeric code to continue."`
- **Current submit behavior:** Accepts **any** 6 digits with placeholder message `"Verification code format accepted. Full account activation will be enabled once email verification goes live."` Resend only resets the local 30s timer.
- **Missing states:** Real OTP verification failure, expired code handling, server rate-limit (`429`) notice, post-verify redirect. **Note:** Live Supabase 6-digit OTP setup requires Sourav's confirmation.

### 2.4 `ForgotPasswordForm` (`apps/web/src/components/auth/ForgotPasswordForm.tsx`)
- **Fields:** `email` with same regex validation.
- **Behavior:** Switches locally to confirmation panel with `Return to log in` and `Use a different email` (refocuses input). Sends no email today.
- **Missing states:** Submitting spinner, real error feedback, companion `/reset-password` route.

---

## 3. Landing Interactive Preview (`apps/web/src/app/page.tsx`)

- **Behavior:** Cycles through 3 static cards with `Nah` (score 1), `Not sure` (score 2), `Love it` (score 3); animates exit over `200ms` (buttons disabled during transition); displays ranked fictional directions with `Try again` reset and clear fictional disclaimer.
- **Known gap:** Header `Log in` anchor (`#login`) triggers a toast placeholder (`"Connect this link to your Next.js /login route."`) instead of navigating to `/login`.

---

## 4. Student Profile Components Specification

### 4.1 `ProfileHeader` & `ProfileWelcome` (`ProfileHeader.tsx`)
- Renders left-aligned `CareerLens` logo (`/` link) + `"Discover Your Potential."` tagline, `Welcome[, <Name>]!` (normalized whitespace; no hardcoded name), and `X of 4 sections completed` (`role="status"`).
- **Missing:** `Sign out` control, hydrated `studentName` in `app/profile/page.tsx`.

### 4.2 `BasicInfoSection` (`BasicInfoSection.tsx`)
- **Controls:** Toggle buttons (`aria-pressed`) for `Class 10th` / `Class 12th` (unselected initially for new profiles) and `Board or curriculum` `<select>` (7 options: `CBSE`, `CISCE (ICSE/ISC)`, `State Board`, `NIOS`, `IB`, `Cambridge`, `Other`).
- **Missing (for API alignment):** Editable **Full name** input (`1..200` chars, seeded from Supabase metadata and editable per confirmed decision); explicit required-level message before first `POST /api/v1/profile`.

### 4.3 `AcademicRecordsSection` & `AcademicRecordCard`
- **Visibility rules:** Unselected level shows prompt; `10th` shows Class 10 card only; `12th` shows Class 12 card (`Primary` badge) first and Class 10 card (`Supporting` badge) second.
- **Sticky reassurance note:** `role="note"` card titled `NOTE – Marks Not Published Yet?` encouraging estimated/pre-board marks editable later.
- **Aggregate display (`aria-live="polite"`):** Shows `Total` + `Aggregate %` + progress meter when at least one valid complete row exists; otherwise shows empty helper message (never `0%`).
- **Missing (for API alignment):** Explicit **`completion_status` selector** (`"pursuing"` | `"completed"`) per card (backend defaults to `"completed"` when omitted on `POST`); parsing backend decimal string `overall_percentage` instead of trusting local calculation as authoritative.

### 4.4 `SubjectMarksEditor` (`SubjectMarksEditor.tsx`)
- **Controls:** `Subject name` (`maxLength={60}`, backend allows `120`), `Marks obtained` (`type="number"`, `min={0}`, `step="any"`, `inputMode="decimal"`), `Maximum marks` (`type="number"`, `min={0}`, `step="any"`, `inputMode="decimal"`), Remove button, `+ Add Subject` button.
- **Implemented validation & messages (`validateSubjectRow`):**
  - `obtained < 0`: `"Marks obtained cannot be negative."`
  - `max <= 0`: `"Maximum marks must be greater than 0."`
  - `obtained > max`: `"Marks obtained cannot be more than the maximum marks."`
  - Partial row (`marksObtained` XOR `maxMarks` filled): `"Add both marks obtained and maximum marks to include this subject in the aggregate."`
- **Missing (for API alignment):**
  - Rejecting blank `subjectName` when marks are present (note: new helper `isSubjectRowCompleteAndValid()` in `src/types/profile.ts` guards API serialization).
  - Inline case-insensitive duplicate subject-name check (prevents `409 SUBJECT_ALREADY_EXISTS`).
  - `Decimal(6,2)` precision/digit validation (max 2 decimal places, max 4 integer digits) before submission (guarded in `isValidDecimalMarksValue()`).
  - Note: Incomplete rows **intentionally stay local** in React state until complete and valid.

### 4.5 `SelfDescriptionSection` (`SelfDescriptionSection.tsx`)
- Optional textarea (`About you`).
- **Missing:** `maxLength={2000}` indicator/guard to match `StudentProfileCreate.self_description` / `StudentProfileUpdate.self_description`.

### 4.6 `StudentAttributesSection` (`StudentAttributesSection.tsx`)
- **Controls:** 4 ARIA tabs (`role="tablist"`, `role="tab"`, `role="tabpanel"`, ArrowLeft/ArrowRight/Home/End keyboard nav), per-tab add inputs (`label` + optional `notes`, Enter submits), inline `Edit` / `Done` / `Remove` list, 6 toggleable quick-add chips (`aria-pressed`) per tab.
- **Implemented behavior:** Trims whitespace; blocks empty label adds; case-insensitive duplicate guard on add; clears empty edited entry on tab switch or `Done`.
- **Missing (for API alignment):** `maxLength={120}` on label & `maxLength={1000}` on notes; duplicate check when *renaming* an existing entry inline; mapping Add/Edit/Remove/Chip actions to individual `POST`/`PATCH`/`DELETE /api/v1/profile/attributes` calls with error feedback (`409 ATTRIBUTE_ALREADY_EXISTS`, `404 PROFILE_NOT_FOUND`).

### 4.7 Save / Discard Status Bar (`StudentProfileWorkspace.tsx`)
- Fixed bottom bar displaying `No changes yet`, `Unsaved changes`, `Please correct the highlighted marks before saving.`, or `✓ Saved for this session` (`role="status"`). `Discard` and `Save profile` are disabled while `!isDirty`.
- **Missing:** Per-resource persistence, async saving indicator, API error alert + retry control, clear distinction between unsaved local rows (e.g., incomplete subject rows) and persisted server state.
