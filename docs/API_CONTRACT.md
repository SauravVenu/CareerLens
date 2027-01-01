# CareerLens API Contract

This document defines the communication conventions between the CareerLens frontend (Next.js) and backend (FastAPI).

> **Status:** Phase 2 Auth, Profile, Attributes, and Academic Records endpoints are finalized below. Discovery, Recommendation, and Catalog endpoints will be added in later phases. Do not assume or rely on undocumented endpoints.

## 1. Base URL & Versioning

- All backend API routes are versioned under a consistent prefix: `/api/v1`.
- Environment-specific base URLs (local development, staging, production) are configured via environment variables (e.g., `NEXT_PUBLIC_API_BASE_URL` on the frontend) and never hardcoded in application code.
- Breaking changes require a coordinated update to this contract and, once in production, a version bump or backward-compatible transition plan.

## 2. Transport & Data Format

- **Protocol:** HTTPS in deployed environments; HTTP (`localhost`) in local development.
- **Content-Type:** `application/json; charset=utf-8` for request and response bodies unless explicitly specified otherwise (e.g., file uploads).
- **Field Naming:** Use `snake_case` consistently in JSON request and response payloads to align with Python/FastAPI and PostgreSQL conventions. Frontend code may map to `camelCase` at the API client boundary if desired.
- **Timestamps:** ISO 8601 format in UTC (e.g., `2026-01-15T10:30:00Z`).
- **Identifiers:** UUID strings for database-backed resources where applicable.

## 3. Authentication & Authorization

- Authentication is handled by **Supabase Auth**.
- For protected endpoints, the frontend sends the Supabase JWT in the `Authorization` header:

```http
Authorization: Bearer <supabase_access_token>
```

- The FastAPI backend validates the token on every protected request and derives the authenticated user identity from the verified token—never from a client-supplied user ID in the request body or query string.
- Unauthorized requests return `401 Unauthorized`; authenticated requests lacking permission return `403 Forbidden`.

## 4. Standard Response Conventions

### Success Responses
- Return the resource or result JSON directly with the appropriate `2xx` HTTP status code (`200 OK`, `201 Created`, `204 No Content`).
- Collection endpoints that support pagination should use a consistent structure when introduced:

```json
{
  "items": [],
  "total": 0,
  "limit": 20,
  "offset": 0
}
```

### Error Responses
All non-`2xx` API errors should return a consistent JSON structure so the frontend can handle and display errors predictably:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable summary of what went wrong.",
    "details": []
  },
  "request_id": "optional-trace-id"
}
```

- `error.code`: Stable machine-readable uppercase identifier (e.g., `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_ERROR`, `AI_SERVICE_UNAVAILABLE`, `INTERNAL_ERROR`).
- `error.message`: Safe, user-presentable message (never leak stack traces, SQL queries, or secrets).
- `error.details`: Optional list of field-level validation issues or structured context.
- `request_id`: Optional correlation ID for debugging and log tracing.

## 5. HTTP Status Codes

| Status Code | Meaning |
| --- | --- |
| `200 OK` | Successful read, update, or synchronous action |
| `201 Created` | Resource successfully created |
| `204 No Content` | Successful request with no response body (e.g., delete) |
| `400 Bad Request` | Malformed request or invalid business-rule input |
| `401 Unauthorized` | Missing, invalid, or expired authentication token |
| `403 Forbidden` | Authenticated user does not have permission |
| `404 Not Found` | Requested resource does not exist |
| `409 Conflict` | Resource state conflict (e.g., duplicate record) |
| `422 Unprocessable Entity` | Request schema validation failed |
| `429 Too Many Requests` | Rate limit exceeded |
| `500 Internal Server Error` | Unexpected server failure |
| `503 Service Unavailable` | Upstream dependency (e.g., AI provider or database) temporarily unavailable |

## 6. CORS & Security Conventions

- FastAPI CORS middleware must explicitly allow only configured frontend origins (never wildcard `*` with credentials in production).
- Sensitive credentials (Supabase service role key, AI provider API keys) remain strictly on the backend.

## 7. Finalized Phase 2 Endpoints (`/api/v1`)

All endpoints below require `Authorization: Bearer <supabase_access_token>` and enforce student ownership via verified JWT `sub` + Path A RLS. Client-supplied `id`, `student_id`, `created_at`, `updated_at`, or `overall_percentage` fields are rejected with `422 VALIDATION_ERROR`.

### 7.1 Identity, Profile & Attributes

| Method & Path | Request Body | Success | Key Errors |
| --- | --- | --- | --- |
| `GET /api/v1/auth/me` | — | `200` `{ user_id, email, profile_exists }` | `401` |
| `GET /api/v1/profile` | — | `200` `StudentProfileResponse` | `401`, `404 PROFILE_NOT_FOUND` |
| `POST /api/v1/profile` | `{ full_name, current_education_level, board_or_curriculum?, self_description? }` | `201` `StudentProfileResponse` | `401`, `409 PROFILE_ALREADY_EXISTS`, `422` |
| `PATCH /api/v1/profile` | Non-empty partial subset of `{ full_name, current_education_level, board_or_curriculum, self_description }` | `200` `StudentProfileResponse` | `401`, `404 PROFILE_NOT_FOUND`, `422` |
| `GET /api/v1/profile/attributes` | Optional `?attribute_type=strength\|weakness\|interest\|skill\|challenge\|preference` | `200` `{ items: StudentAttributeResponse[], total }` | `401`, `422` |
| `POST /api/v1/profile/attributes` | `{ attribute_type, label, notes? }` | `201` `StudentAttributeResponse` | `401`, `404 PROFILE_NOT_FOUND`, `409 ATTRIBUTE_ALREADY_EXISTS`, `422` |
| `PATCH /api/v1/profile/attributes/{attribute_id}` | Non-empty partial subset of `{ attribute_type, label, notes }` | `200` `StudentAttributeResponse` | `401`, `404 ATTRIBUTE_NOT_FOUND`, `409`, `422` |
| `DELETE /api/v1/profile/attributes/{attribute_id}` | — | `204 No Content` | `401`, `404 ATTRIBUTE_NOT_FOUND` |

### 7.2 Academic Records & Subject Marks

Each student may have at most one `10th` record and one `12th` record, each with an independent `completion_status` (`"pursuing"` or `"completed"`). `overall_percentage` is computed exclusively on the backend as `ROUND((SUM(marks_obtained) / SUM(max_marks)) * 100, 2)` using `Decimal` arithmetic (`null` when no subjects exist) and recalculated automatically on every subject create, update, or delete.

| Method & Path | Request Body | Success | Key Errors |
| --- | --- | --- | --- |
| `GET /api/v1/academics` | — | `200` `{ items: AcademicRecordResponse[], total }` | `401` |
| `POST /api/v1/academics` | `{ education_level, completion_status?, stream?, board_or_curriculum?, academic_year? }` | `201` `AcademicRecordResponse` | `401`, `404 PROFILE_NOT_FOUND`, `409 ACADEMIC_RECORD_ALREADY_EXISTS`, `422` |
| `GET /api/v1/academics/{record_id}` | — | `200` `AcademicRecordResponse` | `401`, `404 ACADEMIC_RECORD_NOT_FOUND` |
| `PATCH /api/v1/academics/{record_id}` | Non-empty partial subset of `{ completion_status, stream, board_or_curriculum, academic_year }` | `200` `AcademicRecordResponse` | `401`, `404 ACADEMIC_RECORD_NOT_FOUND`, `422` |
| `DELETE /api/v1/academics/{record_id}` | — | `204 No Content` | `401`, `404 ACADEMIC_RECORD_NOT_FOUND` |
| `POST /api/v1/academics/{record_id}/subjects` | `{ subject_name, marks_obtained, max_marks }` | `201` `SubjectMarkResponse` | `401`, `404 ACADEMIC_RECORD_NOT_FOUND`, `409 SUBJECT_ALREADY_EXISTS`, `422` |
| `PATCH /api/v1/academics/{record_id}/subjects/{subject_id}` | Non-empty partial subset of `{ subject_name, marks_obtained, max_marks }` | `200` `SubjectMarkResponse` | `401`, `404 ACADEMIC_RECORD_NOT_FOUND \| SUBJECT_NOT_FOUND`, `409 SUBJECT_ALREADY_EXISTS`, `422` |
| `DELETE /api/v1/academics/{record_id}/subjects/{subject_id}` | — | `204 No Content` | `401`, `404 ACADEMIC_RECORD_NOT_FOUND \| SUBJECT_NOT_FOUND` |

- `AcademicRecordResponse`: `{ id, student_id, education_level, completion_status, stream, board_or_curriculum, academic_year, overall_percentage, subjects: SubjectMarkResponse[], created_at, updated_at }`
- `SubjectMarkResponse`: `{ id, academic_record_id, subject_name, marks_obtained, max_marks, created_at, updated_at }`

## 8. Contract Change Process

1. Before adding or changing an endpoint, update this document in a pull request.
2. Both frontend (Tarun) and backend (Sourav) review contract changes before merging.
3. Keep this document as the single source of truth alongside FastAPI's generated OpenAPI schema once the backend is scaffolded.
