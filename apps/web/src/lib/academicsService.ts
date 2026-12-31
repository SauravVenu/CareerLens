/**
 * Browser-bound Academic Records & Subject Marks API service for CareerLens (`apps/web`).
 *
 * Uses the single typed FastAPI transport client (`apiClient.ts`) for:
 * - `GET /api/v1/academics`
 * - `GET /api/v1/academics/{record_id}`
 * - `POST /api/v1/academics`
 * - `PATCH /api/v1/academics/{record_id}`
 * - `POST /api/v1/academics/{record_id}/subjects`
 * - `PATCH /api/v1/academics/{record_id}/subjects/{subject_id}`
 * - `DELETE /api/v1/academics/{record_id}/subjects/{subject_id}`
 */

import type {
  AcademicRecordCreateRequest,
  AcademicRecordListResponse,
  AcademicRecordPatchRequest,
  AcademicRecordResponse,
  SubjectMarkCreateRequest,
  SubjectMarkPatchRequest,
  SubjectMarkResponse,
  UuidString,
} from "@/types/api";
import { apiDelete, apiGet, apiPatch, apiPost } from "./apiClient";
import {
  AcademicsServiceError,
  coreLoadAcademicRecords,
  coreSyncAcademicRecords,
  type AcademicsErrorCode,
  type AcademicSectionsMap,
  type SyncAcademicsInput,
  type SyncAcademicsResult,
} from "./academicsCore";

export {
  AcademicsServiceError,
  type AcademicsErrorCode,
  type AcademicSectionsMap,
  type SyncAcademicsInput,
  type SyncAcademicsResult,
};

const browserDeps = {
  listRecords: () => apiGet<AcademicRecordListResponse>("/api/v1/academics"),
  getRecord: (recordId: UuidString) =>
    apiGet<AcademicRecordResponse>(
      `/api/v1/academics/${encodeURIComponent(recordId)}`
    ),
  createRecord: (payload: AcademicRecordCreateRequest) =>
    apiPost<AcademicRecordResponse>("/api/v1/academics", payload),
  patchRecord: (recordId: UuidString, payload: AcademicRecordPatchRequest) =>
    apiPatch<AcademicRecordResponse>(
      `/api/v1/academics/${encodeURIComponent(recordId)}`,
      payload
    ),
  createSubject: (recordId: UuidString, payload: SubjectMarkCreateRequest) =>
    apiPost<SubjectMarkResponse>(
      `/api/v1/academics/${encodeURIComponent(recordId)}/subjects`,
      payload
    ),
  patchSubject: (
    recordId: UuidString,
    subjectId: UuidString,
    payload: SubjectMarkPatchRequest
  ) =>
    apiPatch<SubjectMarkResponse>(
      `/api/v1/academics/${encodeURIComponent(recordId)}/subjects/${encodeURIComponent(subjectId)}`,
      payload
    ),
  deleteSubject: (recordId: UuidString, subjectId: UuidString) =>
    apiDelete(
      `/api/v1/academics/${encodeURIComponent(recordId)}/subjects/${encodeURIComponent(subjectId)}`
    ),
};

export async function loadAcademicRecords(): Promise<AcademicSectionsMap> {
  return coreLoadAcademicRecords(browserDeps);
}

export async function syncAcademicRecords(
  input: SyncAcademicsInput
): Promise<SyncAcademicsResult> {
  return coreSyncAcademicRecords(input, browserDeps);
}
