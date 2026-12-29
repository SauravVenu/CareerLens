/**
 * Authoritative snake_case TypeScript models for CareerLens Phase 2 API contracts.
 *
 * Sources of truth:
 * - docs/API_CONTRACT.md
 * - docs/FRONTEND_INTEGRATION_GUIDE.md
 * - docs/DATABASE_SCHEMA.md
 *
 * Do NOT add undocumented endpoints, bulk payload shapes, or client-computed
 * aggregate/server-managed fields to request interfaces.
 */

export type ApiEducationLevel = "10th" | "12th";

export type ApiCompletionStatus = "pursuing" | "completed";

export type ApiAttributeType = "strength" | "weakness" | "interest" | "skill";

/** UUID v4 string serialized by FastAPI / PostgreSQL. */
export type UuidString = string;

/** ISO 8601 UTC timestamp string serialized by FastAPI / PostgreSQL. */
export type IsoUtcTimestamp = string;

/** Decimal value serialized as a string (e.g., "88.00", "95.50") to preserve precision. */
export type DecimalString = string;

/** Request input accepted by FastAPI for Decimal(6,2) mark fields. */
export type DecimalInput = string | number;

/* -------------------------------------------------------------------------- */
/* Standard Response & Error Envelopes (API_CONTRACT.md §4)                   */
/* -------------------------------------------------------------------------- */

export type ApiErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "PROFILE_NOT_FOUND"
  | "PROFILE_ALREADY_EXISTS"
  | "ATTRIBUTE_NOT_FOUND"
  | "ATTRIBUTE_ALREADY_EXISTS"
  | "ACADEMIC_RECORD_NOT_FOUND"
  | "ACADEMIC_RECORD_ALREADY_EXISTS"
  | "SUBJECT_NOT_FOUND"
  | "SUBJECT_ALREADY_EXISTS"
  | "VALIDATION_ERROR"
  | "AI_SERVICE_UNAVAILABLE"
  | "INTERNAL_ERROR"
  | "SERVICE_UNAVAILABLE";

export interface ApiErrorDetail {
  loc: string[];
  msg: string;
  type: string;
}

export interface ApiErrorBody {
  code: ApiErrorCode | (string & {});
  message: string;
  details?: ApiErrorDetail[];
}

export interface ApiErrorEnvelope {
  error: ApiErrorBody;
  request_id?: string | null;
}

export interface ApiCollectionResponse<T> {
  items: T[];
  total: number;
}

export interface ApiPaginatedResponse<T> extends ApiCollectionResponse<T> {
  limit: number;
  offset: number;
}

/* -------------------------------------------------------------------------- */
/* Identity (GET /api/v1/auth/me)                                             */
/* -------------------------------------------------------------------------- */

export interface AuthMeResponse {
  user_id: UuidString;
  email: string | null;
  profile_exists: boolean;
}

/* -------------------------------------------------------------------------- */
/* Student Profile (/api/v1/profile)                                          */
/* -------------------------------------------------------------------------- */

export interface StudentProfileCreateRequest {
  full_name: string;
  current_education_level: ApiEducationLevel;
  board_or_curriculum?: string | null;
  self_description?: string | null;
}

/** Non-empty partial update. Required fields (full_name, current_education_level) cannot be null. */
export interface StudentProfilePatchRequest {
  full_name?: string;
  current_education_level?: ApiEducationLevel;
  board_or_curriculum?: string | null;
  self_description?: string | null;
}

export interface StudentProfileResponse {
  id: UuidString;
  full_name: string;
  current_education_level: ApiEducationLevel;
  board_or_curriculum: string | null;
  self_description: string | null;
  created_at: IsoUtcTimestamp;
  updated_at: IsoUtcTimestamp;
}

/* -------------------------------------------------------------------------- */
/* Student Attributes (/api/v1/profile/attributes)                            */
/* -------------------------------------------------------------------------- */

export interface StudentAttributeCreateRequest {
  attribute_type: ApiAttributeType;
  label: string;
  notes?: string | null;
}

/** Non-empty partial update. attribute_type and label cannot be null. */
export interface StudentAttributePatchRequest {
  attribute_type?: ApiAttributeType;
  label?: string;
  notes?: string | null;
}

export interface StudentAttributeResponse {
  id: UuidString;
  student_id: UuidString;
  attribute_type: ApiAttributeType;
  label: string;
  notes: string | null;
  created_at: IsoUtcTimestamp;
  updated_at: IsoUtcTimestamp;
}

export type StudentAttributeListResponse = ApiCollectionResponse<StudentAttributeResponse>;

/* -------------------------------------------------------------------------- */
/* Academic Records (/api/v1/academics)                                       */
/* -------------------------------------------------------------------------- */

/**
 * Frontend create payload for POST /api/v1/academics.
 * Explicitly requires completion_status so new records never rely on the backend's silent "completed" default.
 */
export interface AcademicRecordCreateRequest {
  education_level: ApiEducationLevel;
  completion_status: ApiCompletionStatus;
  stream?: string | null;
  board_or_curriculum?: string | null;
  academic_year?: number | null;
}

/** Non-empty partial update. education_level is immutable; completion_status cannot be null. */
export interface AcademicRecordPatchRequest {
  completion_status?: ApiCompletionStatus;
  stream?: string | null;
  board_or_curriculum?: string | null;
  academic_year?: number | null;
}

export interface SubjectMarkResponse {
  id: UuidString;
  academic_record_id: UuidString;
  subject_name: string;
  marks_obtained: DecimalString;
  max_marks: DecimalString;
  created_at: IsoUtcTimestamp;
  updated_at: IsoUtcTimestamp;
}

export interface AcademicRecordResponse {
  id: UuidString;
  student_id: UuidString;
  education_level: ApiEducationLevel;
  completion_status: ApiCompletionStatus;
  stream: string | null;
  board_or_curriculum: string | null;
  academic_year: number | null;
  overall_percentage: DecimalString | null;
  subjects: SubjectMarkResponse[];
  created_at: IsoUtcTimestamp;
  updated_at: IsoUtcTimestamp;
}

export type AcademicRecordListResponse = ApiCollectionResponse<AcademicRecordResponse>;

/* -------------------------------------------------------------------------- */
/* Subject Marks (/api/v1/academics/{record_id}/subjects)                     */
/* -------------------------------------------------------------------------- */

export interface SubjectMarkCreateRequest {
  subject_name: string;
  marks_obtained: DecimalInput;
  max_marks: DecimalInput;
}

/** Non-empty partial update. Required subject fields cannot be null. */
export interface SubjectMarkPatchRequest {
  subject_name?: string;
  marks_obtained?: DecimalInput;
  max_marks?: DecimalInput;
}

/* -------------------------------------------------------------------------- */
/* Documented Individual CRUD Operation Descriptors (No Network Execution)    */
/* -------------------------------------------------------------------------- */

export type ProfileCrudOperation =
  | { method: "GET"; path: "/api/v1/profile" }
  | { method: "POST"; path: "/api/v1/profile"; body: StudentProfileCreateRequest }
  | { method: "PATCH"; path: "/api/v1/profile"; body: StudentProfilePatchRequest };

export type AttributeCrudOperation =
  | {
      method: "GET";
      path: "/api/v1/profile/attributes";
      query?: { attribute_type?: ApiAttributeType };
    }
  | {
      method: "POST";
      path: "/api/v1/profile/attributes";
      body: StudentAttributeCreateRequest;
    }
  | {
      method: "PATCH";
      path: `/api/v1/profile/attributes/${UuidString}`;
      body: StudentAttributePatchRequest;
    }
  | {
      method: "DELETE";
      path: `/api/v1/profile/attributes/${UuidString}`;
    };

export type AcademicRecordCrudOperation =
  | { method: "GET"; path: "/api/v1/academics" }
  | { method: "POST"; path: "/api/v1/academics"; body: AcademicRecordCreateRequest }
  | { method: "GET"; path: `/api/v1/academics/${UuidString}` }
  | {
      method: "PATCH";
      path: `/api/v1/academics/${UuidString}`;
      body: AcademicRecordPatchRequest;
    }
  | { method: "DELETE"; path: `/api/v1/academics/${UuidString}` };

export type SubjectMarkCrudOperation =
  | {
      method: "POST";
      path: `/api/v1/academics/${UuidString}/subjects`;
      body: SubjectMarkCreateRequest;
    }
  | {
      method: "PATCH";
      path: `/api/v1/academics/${UuidString}/subjects/${UuidString}`;
      body: SubjectMarkPatchRequest;
    }
  | {
      method: "DELETE";
      path: `/api/v1/academics/${UuidString}/subjects/${UuidString}`;
    };
