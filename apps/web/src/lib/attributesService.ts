/**
 * Browser-bound Student Attributes API service for CareerLens (`apps/web`).
 *
 * Uses the single typed FastAPI transport client (`apiClient.ts`) for:
 * - `GET /api/v1/profile/attributes`
 * - `POST /api/v1/profile/attributes`
 * - `PATCH /api/v1/profile/attributes/{attribute_id}`
 * - `DELETE /api/v1/profile/attributes/{attribute_id}`
 */

import type {
  ApiCollectionResponse,
  StudentAttributeCreateRequest,
  StudentAttributePatchRequest,
  StudentAttributeResponse,
  UuidString,
} from "@/types/api";
import { apiDelete, apiGet, apiPatch, apiPost } from "./apiClient";
import {
  AttributesServiceError,
  coreLoadStudentAttributes,
  coreSyncStudentAttributes,
  type AttributeMap,
  type AttributesErrorCode,
  type SyncAttributesInput,
  type SyncAttributesResult,
} from "./attributesCore";

export {
  AttributesServiceError,
  type AttributeMap,
  type AttributesErrorCode,
  type SyncAttributesInput,
  type SyncAttributesResult,
};

const browserDeps = {
  listAttributes: () =>
    apiGet<ApiCollectionResponse<StudentAttributeResponse>>(
      "/api/v1/profile/attributes"
    ),
  createAttribute: (payload: StudentAttributeCreateRequest) =>
    apiPost<StudentAttributeResponse>("/api/v1/profile/attributes", payload),
  patchAttribute: (
    attributeId: UuidString,
    payload: StudentAttributePatchRequest
  ) =>
    apiPatch<StudentAttributeResponse>(
      `/api/v1/profile/attributes/${encodeURIComponent(attributeId)}`,
      payload
    ),
  deleteAttribute: (attributeId: UuidString) =>
    apiDelete(`/api/v1/profile/attributes/${encodeURIComponent(attributeId)}`),
};

export async function loadStudentAttributes(): Promise<AttributeMap> {
  return coreLoadStudentAttributes(browserDeps);
}

export async function syncStudentAttributes(
  input: SyncAttributesInput
): Promise<SyncAttributesResult> {
  return coreSyncStudentAttributes(input, browserDeps);
}
