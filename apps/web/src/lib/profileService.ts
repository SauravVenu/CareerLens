/**
 * Browser-bound Student Profile API service for CareerLens (`apps/web`).
 *
 * Uses the single typed FastAPI transport client (`apiClient.ts`) for:
 * - `GET /api/v1/auth/me`
 * - `GET /api/v1/profile`
 * - `POST /api/v1/profile`
 * - `PATCH /api/v1/profile`
 */

import type {
  AuthMeResponse,
  StudentProfileCreateRequest,
  StudentProfilePatchRequest,
  StudentProfileResponse,
} from "@/types/api";
import { apiGet, apiPatch, apiPost } from "./apiClient";
import {
  applyProfileResponseToState,
  coreLoadStudentProfile,
  coreSaveStudentProfile,
  extractSignupFullName,
  ProfileServiceError,
  type LoadProfileResult,
  type ProfileErrorCode,
  type ProfileFields,
  type SaveProfileInput,
  type SaveProfileResult,
} from "./profileCore";

export {
  applyProfileResponseToState,
  extractSignupFullName,
  ProfileServiceError,
  type LoadProfileResult,
  type ProfileErrorCode,
  type ProfileFields,
  type SaveProfileInput,
  type SaveProfileResult,
};

const browserDeps = {
  getAuthMe: () => apiGet<AuthMeResponse>("/api/v1/auth/me"),
  getProfile: () => apiGet<StudentProfileResponse>("/api/v1/profile"),
  createProfile: (payload: StudentProfileCreateRequest) =>
    apiPost<StudentProfileResponse>("/api/v1/profile", payload),
  patchProfile: (payload: StudentProfilePatchRequest) =>
    apiPatch<StudentProfileResponse>("/api/v1/profile", payload),
};

export async function loadStudentProfile(): Promise<LoadProfileResult> {
  return coreLoadStudentProfile(browserDeps);
}

export async function saveStudentProfile(
  input: SaveProfileInput
): Promise<SaveProfileResult> {
  return coreSaveStudentProfile(input, browserDeps);
}
