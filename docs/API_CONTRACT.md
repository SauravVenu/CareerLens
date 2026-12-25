# CareerLens API Contract

This document defines the communication conventions between the CareerLens frontend (Next.js) and backend (FastAPI).

> **Status:** Foundation conventions only. Concrete endpoint paths and payload schemas will be added here as each feature is designed and implemented. Do not assume or rely on undocumented endpoints.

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

## 7. Contract Change Process

1. Before adding or changing an endpoint, update this document in a pull request.
2. Both frontend (Tarun) and backend (Sourav) review contract changes before merging.
3. Keep this document as the single source of truth alongside FastAPI's generated OpenAPI schema once the backend is scaffolded.
