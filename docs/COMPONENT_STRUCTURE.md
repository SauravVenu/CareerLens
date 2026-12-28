# CareerLens Component Structure

> **Status:** Documents the actual component inventory and organization in `apps/web/src/` on `phase-2/frontend-stage2-completion`.
> **Reuse Note:** There is currently **no generic `components/ui/` primitive layer**; components are grouped strictly by domain (`components/auth/` and `components/profile/`).

---

## 1. Organization Overview

| Folder | Purpose | Status |
| --- | --- | --- |
| `apps/web/src/app/` | Next.js App Router route entries, root/scoped CSS, static assets | Implemented |
| `apps/web/src/components/auth/` | Shared auth shell, Google button, and 4 auth form components | Implemented (UI-only placeholders) |
| `apps/web/src/components/profile/` | Profile workspace orchestrator and 7 section/editor components | Implemented (session-only state) |
| `apps/web/src/types/` | Authoritative API contract types (`api.ts`) and internal profile models/validators (`profile.ts`) | Implemented |
| `apps/web/src/lib/` | Pure API serialization/deserialization & CRUD diff mappers (`profileApiMappers.ts`) | Implemented (no network calls) |
| `apps/web/src/data/` | Blank initial profile factory (`mockStudentProfile.ts` — legacy name, contains no mock rows) | Implemented |

---

## 2. Root & Landing Components

| Component | File Path | Type | Responsibility | Props / Outputs | Local State |
| --- | --- | --- | --- | --- | --- |
| `RootLayout` | `apps/web/src/app/layout.tsx` | Server | Loads `DM_Sans` & `Plus_Jakarta_Sans`, sets HTML metadata, imports `globals.css`. | `children: ReactNode` | None |
| `Home` | `apps/web/src/app/page.tsx` | Client | Full landing page (header, hero polaroids, 3-card preview, How It Works, CTA, footer, toast). | None | `currentIndex`, `picks`, `animClass`, `toastMessage`, `toastVisible`, timer refs |

---

## 3. Authentication Components (`apps/web/src/components/auth/`)

| Component | File Path | Type | Responsibility | Props / Outputs | Local State | Relationships |
| --- | --- | --- | --- | --- | --- | --- |
| `AuthLayout` | `AuthLayout.tsx` | Server | Shared yellow-header, cream-card container, footer, contextual top-right link. | `children: ReactNode`, `activePage: "signup" \| "login" \| "verify" \| "forgot"` | None | Wraps all 4 auth route pages |
| `GoogleAuthButton` | `GoogleAuthButton.tsx` | Client | Accessible Google OAuth button with inline SVG icon. | `onClick: () => void`, `label?: string` | None | Used by `SignupForm` & `LoginForm` |
| `SignupForm` | `SignupForm.tsx` | Client | Full name, email, password, confirm password form with visibility toggles. Education level removed (`6b968ec`). | None (routes to `/verify-email?email=...` locally) | `values`, `errors`, `hasSubmitted`, `showPassword`, `showConfirmPassword`, `googleNotice` | Renders `GoogleAuthButton` |
| `LoginForm` | `LoginForm.tsx` | Client | Email & password login form, visibility toggle, Forgot Password link. | None (shows static placeholder message) | `values`, `errors`, `hasSubmitted`, `showPassword`, `statusMessage`, `googleNotice` | Renders `GoogleAuthButton` |
| `VerifyEmailForm` | `VerifyEmailForm.tsx` | Client | Single-input 6-digit numeric OTP input, 6-dot visual indicator, 30s resend countdown. | Reads `?email=` via `useSearchParams()` | `otp`, `error`, `hasSubmitted`, `verifyMessage`, `resendMessage`, `secondsLeft` | Wrapped in `<Suspense>` inside `app/verify-email/page.tsx` |
| `ForgotPasswordForm` | `ForgotPasswordForm.tsx` | Client | Email input + local reset confirmation panel. | None | `email`, `error`, `hasSubmitted`, `submittedEmail` | Standalone inside `AuthLayout` |

---

## 4. Student Profile Components (`apps/web/src/components/profile/`)

| Component | File Path | Type | Responsibility | Key Props | Local State | Relationships |
| --- | --- | --- | --- | --- | --- | --- |
| `ProfilePage` | `apps/web/src/app/profile/page.tsx` | Server | Imports scoped `profile.css`, sets metadata, renders workspace. | None (does not yet pass `initialStudentName` or `initialProfile`) | None | Entry for `/profile` |
| `StudentProfileWorkspace` | `StudentProfileWorkspace.tsx` | Client | Owns `draft` profile state, dirty snapshot check, completion counter, focus targets, Save/Discard bar. | `initialStudentName?: string \| null`, `initialProfile?: Partial<StudentProfileState>` | `savedSnapshot`, `draft`, `statusMessage`, `focusTargets`, `resetKey` | Composes all 6 child components below |
| `ProfileHeader` | `ProfileHeader.tsx` | Server/Shared | Minimal left-aligned `CareerLens` brand logo linking to `/` + `"Discover Your Potential."` tagline. | None | None | Rendered by `StudentProfileWorkspace` |
| `ProfileWelcome` | `ProfileHeader.tsx` | Server/Shared | Uppercase `Welcome[, Name]!` heading + live `X of 4 sections completed` status. | `studentName?: string \| null`, `completedCount: number` | None | Rendered by `StudentProfileWorkspace` |
| `BasicInfoSection` | `BasicInfoSection.tsx` | Client | Class 10th / Class 12th toggle buttons (`aria-pressed`) + 7-option board `<select>`. | `level`, `board`, `onLevelChange`, `onBoardChange` | None | Controlled by `StudentProfileWorkspace` |
| `AcademicRecordsSection` | `AcademicRecordsSection.tsx` | Client | 2-column `.acadgrid` with sticky sage note + conditional `AcademicRecordCard` list (`10th` → `c10` only; `12th` → `c12` Primary + `c10` Supporting). | `level`, `acad`, `focusTargets`, `onFocusHandled`, `onChangeRow`, `onAddRow`, `onRemoveRow` | None | Renders 0–2 `AcademicRecordCard` instances |
| `AcademicRecordCard` | `AcademicRecordCard.tsx` | Client | Single-level card with optional `Primary`/`Supporting` badge, `SubjectMarksEditor`, and live aggregate bar (`null` state never shows `0%`). | `sectionKey`, `showRoleBadge`, `rows`, `focusRowId`, `onFocusHandled`, `onChangeRow`, `onAddRow`, `onRemoveRow` | None | Renders `SubjectMarksEditor`; uses `ACADEMIC_SECTION_META`, `calculateSectionAggregate` |
| `SubjectMarksEditor` | `SubjectMarksEditor.tsx` | Client | Dynamic subject row table (`subjectName`, `marksObtained`, `maxMarks`, Remove, `+ Add Subject`) + focus restoration. | `sectionKey`, `rows`, `focusRowId`, `onFocusHandled`, `onChangeRow`, `onAddRow`, `onRemoveRow` | DOM refs (`rowInputRefs`, `addBtnRef`) | Uses `validateSubjectRow`, `isSubjectRowPartial` |
| `SelfDescriptionSection` | `SelfDescriptionSection.tsx` | Client | Optional free-text `About you` textarea. | `value`, `onChange` | None | Controlled by `StudentProfileWorkspace` |
| `StudentAttributesSection` | `StudentAttributesSection.tsx` | Client | 4-tab keyboard-navigable ARIA editor (`strength`, `weakness`, `interest`, `skill`), per-tab add form, inline Edit/Done/Remove, 6 quick-add chips per tab. | `attributes`, `onChangeAttributes` | `activeTab`, `editingId`, `pending`, DOM refs | Uses `ATTRIBUTE_META`, `ATTRIBUTE_ORDER` |

---

## 5. Supporting Type, Data & Mapper Modules

| Module | File Path | Purpose |
| --- | --- | --- |
| API Contract Types | `apps/web/src/types/api.ts` | Authoritative `snake_case` request/response interfaces, error envelope, collection response, and individual CRUD operation descriptors matching `docs/API_CONTRACT.md` §7. |
| Internal Profile Model | `apps/web/src/types/profile.ts` | `camelCase` UI state types, optional persistence metadata fields (`serverId`, `recordId`, `completionStatus`, `stream`, `boardOrCurriculum`, `academicYear`, `serverOverallPercentage`, `fullName`), metadata constants, and validators. |
| Profile API Mappers | `apps/web/src/lib/profileApiMappers.ts` | Pure, network-free serializers/deserializers and per-item CRUD diff builders (`snake_case` ↔ `camelCase`, never emits empty PATCH or computed aggregates, keeps incomplete subject rows local). |
| Blank State Factory | `apps/web/src/data/mockStudentProfile.ts` | Exports `createInitialStudentProfile(existing?)` — returns empty default profile state or clones `existing` while preserving optional persistence metadata. |

---

## 6. Reuse & Composition Guidelines (Current & Stage 3+)

- **Keep domain forms controlled from a single state owner** (as `StudentProfileWorkspace` does for profile sections) so dirty checks, validation, and future API error mapping stay centralized.
- **Keep API contract types separate from UI state types:** Import `snake_case` types only in `src/lib/` mappers and future API client modules; components consume `camelCase` types from `src/types/profile.ts`.
- **Stage 3+ Refactor Candidates (Proposed, Not Yet Implemented):**
  - Extract reusable `components/ui/` primitives (alert/error banner, loading skeleton, password field wrapper, submit spinner button) before adding discovery/recommendation pages.
  - Split `apps/web/src/app/page.tsx` (404 lines) into focused landing sections (`HeroSection`, `InteractivePreview`, `HowItWorksSection`).
  - Rename `apps/web/src/data/mockStudentProfile.ts` to reflect that it creates a blank initial profile rather than mock data.
