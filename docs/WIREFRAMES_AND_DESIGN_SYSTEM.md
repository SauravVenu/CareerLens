# CareerLens Wireframes & Design System

> **Status:** Reverse-documented directly from implemented CSS and JSX on `phase-2/frontend-stage2-completion`. **No Figma files or external wireframe assets exist inside this repository.** Earlier HTML reference files were approved outside the repo; this document serves as the in-repo visual baseline.
> **Important:** Section 4 clearly separates **Existing Design Decisions** from **Proposed Improvements**.

---

## 1. Existing Design Tokens & Visual Conventions

### 1.1 Color Palette

**Core tokens (`apps/web/src/app/globals.css`):**

| Token | Hex | Primary Usage |
| --- | --- | --- |
| `--yellow` | `#FFD23F` | Site header, auth/profile page backdrop, primary highlights |
| `--yellow-soft` | `#FFF3C4` | Soft hover backgrounds, subtle callouts |
| `--cream` | `#FFFDF7` | Page body, auth cards, profile section cards |
| `--cream-warm` | `#FAF5E8` | Secondary warm card/section surfaces |
| `--ink` | `#1E1B3A` | Primary text, headings, bold borders, focus rings, offset shadows |
| `--ink-muted` | `#4E4A6E` | Secondary descriptions, helper text, muted captions |
| `--coral` | `#FF7B6B` | Primary CTA buttons, energetic accents |
| `--mint` | `#9CE0C2` | Positive/selected highlights |
| `--lavender` | `#D9D2FF` | Secondary/informational accents |
| *(inline)* | `#D94E3B` | `Lens` highlight in the `CareerLens` brand wordmark |

**Profile-scoped tokens (`apps/web/src/app/profile/profile.css`):**

| Token | Hex | Primary Usage |
| --- | --- | --- |
| `--profile-m` | `#5B5876` | Secondary muted label text inside `/profile` |
| `--profile-l` | `#E8E3D5` | Subtle hairline dividers and neutral borders inside `/profile` |

**Attribute Category Tints (`ATTRIBUTE_META` in `apps/web/src/types/profile.ts`):**

| Category | Fill Tint (`--tint`) | Accent (`--acc`) |
| --- | --- | --- |
| Strengths | `#9FE3C5` | `#5B7A57` |
| Weaknesses | `#FFC2B5` | `#9E5B68` |
| Interests | `#CDC3F5` | `#6F5F9A` |
| Skills | `#FFE08A` | `#8E6618` |

### 1.2 Typography

- **Headings, Brand & Buttons:** `Plus Jakarta Sans` (`--font-plus-jakarta-sans`), `letter-spacing: -0.025em` (`-0.03em` on `.brand`), bold/extrabold weights (`700`/`800`).
- **Body & Inputs:** `DM Sans` (`--font-dm-sans`, normal & italic), `line-height: 1.55`.
- **Profile Header Scale:** `.profile-logo` `48px` desktop (`34px` mobile), `.profile-tagline` `18px` desktop (`14px` mobile), `.profile-welcome` `36px` uppercase.

### 1.3 Borders, Shadows, Radius & Controls

- **Global / Auth cards & buttons (`globals.css`):** `--border: 2px solid #1E1B3A`, `--shadow: 4px 4px 0px #1E1B3A`, `--shadow-sm: 3px 3px 0px #1E1B3A`. Primary buttons (`.btn`) are pill-shaped (`border-radius: 999px`) with `transform: translate(-1px, -1px)` hover lift.
- **Profile section cards (`profile.css`):** `border: 1.5px solid var(--ink)`, `border-radius: 18px`, translucent offset shadow `4px 4px 0 #1E1B3A26`, `padding: 32px` desktop (`margin-bottom: 20px`), centered `max-width: 980px`.
- **Global focus ring:** `:focus-visible { outline: 3px solid var(--ink); outline-offset: 2px; }`.

---

## 2. Responsive Breakpoints (Verified in CSS)

| File | Media Query | Key Layout Adaptation |
| --- | --- | --- |
| `globals.css` | `@media (max-width: 900px)` | Landing hero & auth spacing reflow for tablet |
| `globals.css` | `@media (max-width: 600px)` | Landing nav hides `.hide-sm`, single-column card stacks, compact padding |
| `globals.css` | `@media (max-width: 440px)` | Compact auth card typography, OTP letter spacing, narrow-phone fit (360px/390px) |
| `profile.css` | `@media (max-width: 900px)` | `.profile-acadgrid` collapses from 2-column sticky layout to single column |
| `profile.css` | `@media (max-width: 700px)` | Mobile profile logo/tagline sizing, stacked subject rows with inline labels, compact bottom bar |
| `profile.css` | `@media (prefers-reduced-motion: reduce)` | Disables non-essential animations/transitions |

---

## 3. Structural Wireframes of Implemented Pages

### 3.1 Landing Page (`/`)
```text
+-------------------------------------------------------------------+
| CareerLens                 How it works   Log in   [Find options] |  <- Sticky yellow header
+-------------------------------------------------------------------+
| Unsure what comes after 10th or 12th?         [Polaroid 1]        |  <- Hero (cream)
| Supporting copy + [Find my options]          [Polaroid 2] [P 3]   |
+-------------------------------------------------------------------+
| SAMPLE PREVIEW — Try 3 quick cards                                |
|  [ Card X of 3 · • • • ]                                          |
|  [ Stacked Preview Card: Tag / Prompt / Desc / Photo ]            |
|  [ Nah ]   [ Not sure ]   [ Love it ]                             |
|  (After 3 picks → ranked 3-card results + [Try again] + disclaimer)|
+-------------------------------------------------------------------+
| HOW IT WORKS:   [01 Tell us]   [02 Explore]   [03 Next steps]     |
+-------------------------------------------------------------------+
| CTA: You don't need your whole life figured out today. [Button]   |
+-------------------------------------------------------------------+
| CareerLens footer                               Guidance notice   |
+-------------------------------------------------------------------+
```

### 3.2 Auth Pages (`/signup`, `/login`, `/verify-email`, `/forgot-password`)
All 4 share `AuthLayout` (yellow sticky header, yellow full-height backdrop, centered cream `.auth-card`, footer).

```text
/signup                                 /login
+-----------------------------+         +-----------------------------+
| Student signup              |         | Welcome back                |
| Create your account         |         | Log in to CareerLens        |
| Full name       [         ] |         | Email address   [         ] |
| Email address   [         ] |         | Password  Forgot? [  Show ] |
| Password        [    Show ] |         | [       Log in  ->        ] |
| Confirm pass    [    Show ] |         | --------- or -------------- |
| [   Create account  ->    ] |         | [ G  Continue with Google ] |
| --------- or -------------- |         | New? Sign up · <- Landing   |
| [ G  Continue with Google ] |         +-----------------------------+
| Already registered? Log in  |
| <- Back to landing page     |
+-----------------------------+

/verify-email                           /forgot-password
+-----------------------------+         +-----------------------------+
| Email verification          |         | Password reset              |
| Verify your email           |         | Forgot your password?       |
| [code for user@example.com] |         | Email address   [         ] |
| 6-digit OTP     [ 000000  ] |         | [    Send reset link ->   ] |
| ( •  •  •  ○  ○  ○ )        |         |  (or confirmation view +    |
| [    Verify email  ->     ] |         |   Return to log in /        |
| Didn't get it? Resend (30s) |         |   Use a different email)    |
| <- Back to signup / Log in  |         | Remembered? Log in · <- Home|
+-----------------------------+         +-----------------------------+
```

### 3.3 Student Profile Page (`/profile`)
```text
+-------------------------------------------------------------------+
| CareerLens                                                        |  <- Static yellow header
| Discover Your Potential.                                          |
+-------------------------------------------------------------------+
| YOUR PROFILE                                                      |
| WELCOME[, STUDENT NAME]!                                          |
| X of 4 sections completed                                         |
|                                                                   |
| +---------------------------------------------------------------+ |
| | 1. Basic information                                          | |
| |    [Class 10th]  [Class 12th]      Board: [ Select v ]        | |
| +---------------------------------------------------------------+ |
| | 2. Academic records                                           | |
| | +---------------+ +-----------------------------------------+ | |
| | | NOTE – Marks  | | Class 12 records [Primary]  (if 12th)   | | |
| | | Not Published | | Subject | Obtained | Max | [x]          | | |
| | | Yet? (sticky) | | [+ Add Subject]   Total / Aggregate bar | | |
| | +---------------+ +-----------------------------------------+ | |
| |                   | Class 10 records [Supporting if 12th]   | | |
| |                   | (same row editor & separate aggregate)  | | |
| |                   +-----------------------------------------+ | |
| +---------------------------------------------------------------+ |
| | 3. About you — Self-description textarea (optional)           | |
| +---------------------------------------------------------------+ |
| | 4. Strengths, weaknesses, interests & skills                  | |
| | [Strengths] [Weaknesses] [Interests] [Skills]  (pastel tabs)  | |
| | Added entries list (Edit / Remove) · Add label + notes form   | |
| | Quick-add idea chips (+ / ✓ toggle)                           | |
| +---------------------------------------------------------------+ |
+-------------------------------------------------------------------+
| Status: No changes / Unsaved / Saved  |  [Discard]  [Save profile]|  <- Fixed bottom bar
+-------------------------------------------------------------------+
```

---

## 4. Existing Decisions vs. Proposed Improvements

### Existing Design Decisions (Implemented)
- Consistent warm yellow/cream/dark-ink/coral CareerLens aesthetic across all 6 routes.
- No student-facing dev disclaimers on `/login` or `/signup`.
- Education level selected in `/profile` (not `/signup`).
- Separate per-level academic cards and aggregates (Class 12 `Primary` above Class 10 `Supporting`; never combined; never `0%` when empty).
- Optional marks reassurance note (`NOTE – Marks Not Published Yet?`) kept sticky alongside academic cards on desktop.
- Session-only `Save profile` / `Discard` bar without mandatory marksheet uploads.

### Proposed Improvements (Not Yet Implemented)
1. Consolidate design tokens split across `globals.css`, `profile.css`, and `ATTRIBUTE_META` (`types/profile.ts`) into a single documented token source.
2. Add `data-scroll-behavior="smooth"` to `<html>` in `layout.tsx` to silence the Next.js dev warning from `globals.css`.
3. Add editable **Full name** control inside `BasicInfoSection` (matching confirmed editable `full_name` decision).
4. Add explicit **Completion status** selector (`Pursuing` / `Completed`) inside `AcademicRecordCard` so pursuing students are not silently defaulted to `completed` on `POST /api/v1/academics`.
5. Design standardized async UI states (loading skeletons, submit spinners, API error banners, retry buttons) for Stage 3 integration.
