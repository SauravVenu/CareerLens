# CareerLens Frontend Integration Guide (Phase 2)

This guide covers everything the Next.js frontend (`apps/web/`) needs to integrate with Supabase Auth and the CareerLens FastAPI backend (`apps/api/`) for Phase 2: **Authentication, Student Profile, Attributes, and Academic Records**.

> **Security Rule:** The frontend **never** uses `SUPABASE_SECRET_KEY` or `DATABASE_URL`. All privileged operations and database credentials stay strictly on the backend.

---

## 1. Frontend Environment Variables (`apps/web/.env.local`)

Create `apps/web/.env.local` (gitignored) with only these three public variables:

```env
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<sb_publishable_...>
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000
```

- `NEXT_PUBLIC_SUPABASE_URL` must be the **root** Supabase project URL (do **not** append `/rest/v1`).
- CORS on the local backend allows `http://localhost:3000` by default, with methods `GET, POST, PUT, PATCH, DELETE, OPTIONS`, headers `Authorization, Content-Type, Accept, Origin, X-Requested-With, X-Request-ID`, and exposed header `X-Request-ID`.

---

## 2. Authentication Flow (Supabase Auth + FastAPI Bearer JWT)

1. **Install SDK in `apps/web/`:** `@supabase/supabase-js` (and `@supabase/ssr` if using Next.js App Router server components/middleware).
2. **Signup (`SignupForm`):**
   - Call `supabase.auth.signUp({ email, password, options: { data: { full_name, current_education_level }, emailRedirectTo } })`.
   - If email confirmation is enabled, `data.session` will be `null` until the student verifies their email — route to `/verify-email` and do **not** call `POST /api/v1/profile` yet.
3. **Email Verification & Login (`LoginForm`):**
   - Call `supabase.auth.signInWithPassword({ email, password })` (or handle the `/verify-email` callback session).
   - Retrieve the current access token via `const { data: { session } } = await supabase.auth.getSession()`.
   - Attach `Authorization: Bearer ${session.access_token}` to every `/api/v1/...` request.
4. **Onboarding / Post-Login Routing:**
   - Call `GET /api/v1/auth/me`.
   - If `profile_exists === false`, route the student to profile onboarding and submit `POST /api/v1/profile` (mapping `fullName` → `full_name` and `educationLevel` → `current_education_level`).
   - If `profile_exists === true`, route to the student dashboard and load `GET /api/v1/profile`, `GET /api/v1/profile/attributes`, and `GET /api/v1/academics`.
5. **Token Refresh & Expired Sessions:**
   - Supabase's browser client refreshes tokens automatically via `onAuthStateChange`. Always read the latest `session.access_token` per API call rather than caching an old JWT.
   - If any API call returns `401 UNAUTHORIZED`, attempt a session refresh once or sign out and redirect to `/login`.
6. **Logout:**
   - Call `await supabase.auth.signOut()`, clear client state, and redirect to `/login`.

---

## 3. Standard Error Envelope

Every non-`2xx` response from FastAPI uses the exact envelope from [API_CONTRACT.md](./API_CONTRACT.md):

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed.",
    "details": []
  },
  "request_id": "550e8400-e29b-41d4-a716-446655440000"
}
```

- Always handle `401 UNAUTHORIZED`, `404` (`PROFILE_NOT_FOUND`, `ATTRIBUTE_NOT_FOUND`, `ACADEMIC_RECORD_NOT_FOUND`, `SUBJECT_NOT_FOUND`), `409` (`PROFILE_ALREADY_EXISTS`, `ATTRIBUTE_ALREADY_EXISTS`, `ACADEMIC_RECORD_ALREADY_EXISTS`, `SUBJECT_ALREADY_EXISTS`), `422 VALIDATION_ERROR`, and `503 SERVICE_UNAVAILABLE`.
- **Never send** `id`, `student_id`, `created_at`, `updated_at`, or `overall_percentage` in request bodies — all request schemas reject unknown/immutable fields with `422 VALIDATION_ERROR`.
- **Never send** an empty `{}` body to any `PATCH` endpoint (`422 VALIDATION_ERROR`).

---

## 4. Endpoint-by-Endpoint Reference (`/api/v1`)

All endpoints require `Authorization: Bearer <supabase_access_token>` and `Content-Type: application/json` (for request bodies).

### 4.1 Identity
- **`GET /api/v1/auth/me`** → `200 OK`
  ```json
  { "user_id": "uuid", "email": "student@example.com", "profile_exists": true }
  ```

### 4.2 Student Profile
- **`GET /api/v1/profile`** → `200 OK` (`404 PROFILE_NOT_FOUND` if not created yet)
- **`POST /api/v1/profile`** → `201 Created` (`409 PROFILE_ALREADY_EXISTS` on duplicate)
  ```json
  {
    "full_name": "Rohan Verma",
    "current_education_level": "12th",
    "board_or_curriculum": "CBSE",
    "self_description": "Interested in robotics and AI."
  }
  ```
- **`PATCH /api/v1/profile`** → `200 OK` (send any non-empty subset of the 4 fields above)

### 4.3 Strengths, Weaknesses, Interests, Skills, Challenges & Preferences
Allowed `attribute_type` values: `"strength" | "weakness" | "interest" | "skill" | "challenge" | "preference"`.

- **`GET /api/v1/profile/attributes`** (optional `?attribute_type=skill`) → `200 OK` `{ "items": [...], "total": 2 }`
- **`POST /api/v1/profile/attributes`** → `201 Created` (`404 PROFILE_NOT_FOUND` if no profile; `409 ATTRIBUTE_ALREADY_EXISTS` on case-insensitive duplicate within the same category)
  ```json
  { "attribute_type": "skill", "label": "Python", "notes": "2 years" }
  ```
- **`PATCH /api/v1/profile/attributes/{attribute_id}`** → `200 OK` (partial subset of `attribute_type`, `label`, `notes`)
- **`DELETE /api/v1/profile/attributes/{attribute_id}`** → `204 No Content`

### 4.4 Academic Records & Subject Marks
- At most **one** `"10th"` record and **one** `"12th"` record per student.
- Independent `completion_status`: `"pursuing" | "completed"` (defaults to `"completed"`).
- **`overall_percentage` is always calculated on the backend** (`SUM(marks_obtained) / SUM(max_marks) * 100`, rounded to 2 decimal places) and recalculated automatically on every subject create, update, or delete.
- When a record has **no subjects yet**, `overall_percentage` is `null` (display an empty/pending state rather than `0%`).
- **Decimal serialization note:** `marks_obtained`, `max_marks`, and `overall_percentage` are returned as decimal strings (e.g., `"88.00"`, `"95.50"`) or `null` to preserve exact precision. Request bodies accept either strings or numbers.
- Marks remain editable so students can replace estimated marks when official results are published.

- **`GET /api/v1/academics`** → `200 OK` `{ "items": [AcademicRecordResponse], "total": 2 }`
- **`POST /api/v1/academics`** → `201 Created` (`409 ACADEMIC_RECORD_ALREADY_EXISTS` on duplicate level)
  ```json
  {
    "education_level": "12th",
    "completion_status": "pursuing",
    "stream": "Science",
    "board_or_curriculum": "CBSE",
    "academic_year": 2026
  }
  ```
- **`GET /api/v1/academics/{record_id}`** → `200 OK` `AcademicRecordResponse` (includes nested `subjects: []`)
- **`PATCH /api/v1/academics/{record_id}`** → `200 OK` (partial subset of `completion_status`, `stream`, `board_or_curriculum`, `academic_year`)
- **`DELETE /api/v1/academics/{record_id}`** → `204 No Content`
- **`POST /api/v1/academics/{record_id}/subjects`** → `201 Created` (`409 SUBJECT_ALREADY_EXISTS` on case-insensitive duplicate; `422` if `marks_obtained < 0`, `max_marks <= 0`, or `marks_obtained > max_marks`)
  ```json
  { "subject_name": "Mathematics", "marks_obtained": "92", "max_marks": "100" }
  ```
- **`PATCH /api/v1/academics/{record_id}/subjects/{subject_id}`** → `200 OK` (partial subset of `subject_name`, `marks_obtained`, `max_marks`)
- **`DELETE /api/v1/academics/{record_id}/subjects/{subject_id}`** → `204 No Content`
