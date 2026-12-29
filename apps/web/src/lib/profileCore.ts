/**
 * Pure, dependency-injected Student Profile API orchestration for CareerLens (`apps/web`).
 *
 * Handles:
 * - Loading authenticated identity (`GET /api/v1/auth/me`) and profile (`GET /api/v1/profile`)
 * - Creating a new student profile (`POST /api/v1/profile`)
 * - Updating an existing student profile (`PATCH /api/v1/profile`) with non-empty diffs
 * - Duplicate creation recovery (409 PROFILE_ALREADY_EXISTS -> fetch & reconcile)
 * - Signup metadata `full_name` extraction
 * - Error normalization without leaking tokens or secrets
 *
 * Zero browser-singleton runtime imports so it runs natively under `node --test`.
 */

import type {
  AuthMeResponse,
  StudentProfileCreateRequest,
  StudentProfilePatchRequest,
  StudentProfileResponse,
} from "../types/api";
import type { StudentProfileState } from "../types/profile";

export type ProfileErrorCode =
  | "SESSION_EXPIRED"
  | "VALIDATION_ERROR"
  | "PROFILE_ALREADY_EXISTS"
  | "NETWORK_ERROR"
  | "API_ERROR"
  | "UNKNOWN";

export class ProfileServiceError extends Error {
  readonly code: ProfileErrorCode;
  readonly status?: number;

  constructor(code: ProfileErrorCode, message: string, status?: number) {
    super(message);
    this.name = "ProfileServiceError";
    this.code = code;
    this.status = status;
  }
}

export type ProfileFields = Pick<
  StudentProfileState,
  "fullName" | "level" | "board" | "about"
>;

export interface ProfileCoreDeps {
  getAuthMe: () => Promise<AuthMeResponse>;
  getProfile: () => Promise<StudentProfileResponse>;
  createProfile: (
    payload: StudentProfileCreateRequest
  ) => Promise<StudentProfileResponse>;
  patchProfile: (
    payload: StudentProfilePatchRequest
  ) => Promise<StudentProfileResponse>;
}

export interface LoadProfileResult {
  authMe: AuthMeResponse;
  profile: StudentProfileResponse | null;
}

export interface SaveProfileInput {
  exists: boolean;
  previous: ProfileFields;
  next: ProfileFields;
}

export interface SaveProfileResult {
  profile: StudentProfileResponse | null;
  created: boolean;
  updated: boolean;
}

function toNullableTrimmed(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function extractSignupFullName(
  userMetadata?: Record<string, unknown> | null
): string {
  if (!userMetadata || typeof userMetadata !== "object") return "";
  const candidate =
    typeof userMetadata.full_name === "string"
      ? userMetadata.full_name
      : typeof userMetadata.name === "string"
        ? userMetadata.name
        : "";
  return candidate.trim().replace(/\s+/g, " ");
}

export function mapProfileError(err: unknown): ProfileServiceError {
  if (err instanceof ProfileServiceError) return err;

  const record =
    typeof err === "object" && err !== null
      ? (err as {
          name?: unknown;
          status?: unknown;
          code?: unknown;
          message?: unknown;
        })
      : null;

  const status = typeof record?.status === "number" ? record.status : undefined;
  const code = typeof record?.code === "string" ? record.code : "";
  const message =
    typeof record?.message === "string"
      ? record.message
      : err instanceof Error
        ? err.message
        : "";

  if (status === 401 || code === "UNAUTHORIZED") {
    return new ProfileServiceError(
      "SESSION_EXPIRED",
      "Your session has expired. Please log in again.",
      401
    );
  }

  if (status === 409 || code === "PROFILE_ALREADY_EXISTS") {
    return new ProfileServiceError(
      "PROFILE_ALREADY_EXISTS",
      "Your profile already exists.",
      409
    );
  }

  if (status === 422 || code === "VALIDATION_ERROR") {
    return new ProfileServiceError(
      "VALIDATION_ERROR",
      message || "Please check your profile details and try again.",
      422
    );
  }

  if (
    status === 0 ||
    message.toLowerCase().includes("failed to fetch") ||
    message.toLowerCase().includes("network")
  ) {
    return new ProfileServiceError(
      "NETWORK_ERROR",
      "Unable to reach the server. Please check your connection and try again.",
      0
    );
  }

  return new ProfileServiceError(
    status ? "API_ERROR" : "UNKNOWN",
    message || "Unable to complete your profile request. Please try again.",
    status
  );
}

export function buildProfileCreatePayload(
  fields: ProfileFields
): StudentProfileCreateRequest {
  const fullName = fields.fullName?.trim() ?? "";
  if (fullName.length < 1 || fullName.length > 200) {
    throw new ProfileServiceError(
      "VALIDATION_ERROR",
      "Please enter your full name (1–200 characters) before saving.",
      422
    );
  }

  if (fields.level !== "10th" && fields.level !== "12th") {
    throw new ProfileServiceError(
      "VALIDATION_ERROR",
      "Please select your current education level (Class 10 or Class 12) before saving.",
      422
    );
  }

  const payload: StudentProfileCreateRequest = {
    full_name: fullName,
    current_education_level: fields.level,
  };

  const board = toNullableTrimmed(fields.board);
  if (board !== null) payload.board_or_curriculum = board;

  const about = toNullableTrimmed(fields.about);
  if (about !== null) payload.self_description = about;

  return payload;
}

export function buildProfilePatchPayload(
  previous: ProfileFields,
  next: ProfileFields
): StudentProfilePatchRequest | null {
  const patch: StudentProfilePatchRequest = {};

  const prevName = previous.fullName?.trim() ?? "";
  const nextName = next.fullName?.trim() ?? "";
  if (nextName !== prevName) {
    if (nextName.length < 1 || nextName.length > 200) {
      throw new ProfileServiceError(
        "VALIDATION_ERROR",
        "Full name must be between 1 and 200 characters.",
        422
      );
    }
    patch.full_name = nextName;
  }

  if (
    next.level !== previous.level &&
    (next.level === "10th" || next.level === "12th")
  ) {
    patch.current_education_level = next.level;
  }

  const prevBoard = toNullableTrimmed(previous.board);
  const nextBoard = toNullableTrimmed(next.board);
  if (nextBoard !== prevBoard) {
    patch.board_or_curriculum = nextBoard;
  }

  const prevAbout = toNullableTrimmed(previous.about);
  const nextAbout = toNullableTrimmed(next.about);
  if (nextAbout !== prevAbout) {
    patch.self_description = nextAbout;
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

export function profileResponseToFields(
  profile: StudentProfileResponse
): ProfileFields {
  return {
    fullName: profile.full_name,
    level: profile.current_education_level,
    board: profile.board_or_curriculum ?? "",
    about: profile.self_description ?? "",
  };
}

export function applyProfileResponseToState(
  base: StudentProfileState,
  profile: StudentProfileResponse
): StudentProfileState {
  return {
    ...base,
    ...profileResponseToFields(profile),
  };
}

export async function coreLoadStudentProfile(
  deps: Pick<ProfileCoreDeps, "getAuthMe" | "getProfile">
): Promise<LoadProfileResult> {
  try {
    const authMe = await deps.getAuthMe();
    if (!authMe.profile_exists) {
      return { authMe, profile: null };
    }

    try {
      const profile = await deps.getProfile();
      return { authMe, profile };
    } catch (err) {
      const record =
        typeof err === "object" && err !== null
          ? (err as { status?: unknown; code?: unknown })
          : null;
      if (record?.status === 404 || record?.code === "PROFILE_NOT_FOUND") {
        return {
          authMe: { ...authMe, profile_exists: false },
          profile: null,
        };
      }
      throw err;
    }
  } catch (err) {
    throw mapProfileError(err);
  }
}

export async function coreSaveStudentProfile(
  input: SaveProfileInput,
  deps: Pick<ProfileCoreDeps, "getProfile" | "createProfile" | "patchProfile">
): Promise<SaveProfileResult> {
  try {
    if (!input.exists) {
      const createPayload = buildProfileCreatePayload(input.next);
      try {
        const created = await deps.createProfile(createPayload);
        return { profile: created, created: true, updated: false };
      } catch (err) {
        const mapped = mapProfileError(err);
        if (mapped.code !== "PROFILE_ALREADY_EXISTS") {
          throw mapped;
        }
        // Concurrent creation protection: fetch existing profile and apply only changed fields.
        const existing = await deps.getProfile();
        const reconcilePatch = buildProfilePatchPayload(
          profileResponseToFields(existing),
          input.next
        );
        if (!reconcilePatch) {
          return { profile: existing, created: false, updated: false };
        }
        const updated = await deps.patchProfile(reconcilePatch);
        return { profile: updated, created: false, updated: true };
      }
    }

    const patchPayload = buildProfilePatchPayload(input.previous, input.next);
    if (!patchPayload) {
      return { profile: null, created: false, updated: false };
    }

    const updated = await deps.patchProfile(patchPayload);
    return { profile: updated, created: false, updated: true };
  } catch (err) {
    throw mapProfileError(err);
  }
}
