/**
 * Pure, dependency-injected Student Attributes API orchestration for CareerLens (`apps/web`).
 *
 * Handles:
 * - Loading authenticated student attributes (`GET /api/v1/profile/attributes`)
 * - Case-insensitive duplicate validation per category (`strength`, `weakness`, `interest`, `skill`)
 * - Diff-based CRUD synchronization: DELETE -> PATCH -> POST
 * - Mapping server-assigned UUIDs (`serverId`) back to frontend entries
 * - Error normalization without exposing tokens or secrets
 *
 * Zero browser-singleton runtime imports so it runs natively under `node --test`.
 */

import type {
  ApiAttributeType,
  ApiCollectionResponse,
  StudentAttributeCreateRequest,
  StudentAttributePatchRequest,
  StudentAttributeResponse,
  UuidString,
} from "../types/api";
import type { StudentAttributeEntry } from "../types/profile";

export type AttributesErrorCode =
  | "SESSION_EXPIRED"
  | "DUPLICATE_ATTRIBUTE"
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "NETWORK_ERROR"
  | "API_ERROR"
  | "UNKNOWN";

export class AttributesServiceError extends Error {
  readonly code: AttributesErrorCode;
  readonly status?: number;

  constructor(code: AttributesErrorCode, message: string, status?: number) {
    super(message);
    this.name = "AttributesServiceError";
    this.code = code;
    this.status = status;
  }
}

export type AttributeMap = Record<ApiAttributeType, StudentAttributeEntry[]>;

export const ATTRIBUTE_CATEGORIES: readonly ApiAttributeType[] = [
  "strength",
  "weakness",
  "interest",
  "skill",
];

export interface AttributesCoreDeps {
  listAttributes: () => Promise<ApiCollectionResponse<StudentAttributeResponse>>;
  createAttribute: (
    payload: StudentAttributeCreateRequest
  ) => Promise<StudentAttributeResponse>;
  patchAttribute: (
    attributeId: UuidString,
    payload: StudentAttributePatchRequest
  ) => Promise<StudentAttributeResponse>;
  deleteAttribute: (attributeId: UuidString) => Promise<void>;
}

export interface SyncAttributesInput {
  previous: AttributeMap;
  next: AttributeMap;
}

export interface SyncAttributesResult {
  attributes: AttributeMap;
  createdCount: number;
  updatedCount: number;
  deletedCount: number;
}

export function createEmptyAttributeMap(): AttributeMap {
  return {
    strength: [],
    weakness: [],
    interest: [],
    skill: [],
  };
}

function toNullableTrimmed(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function mapAttributesError(err: unknown): AttributesServiceError {
  if (err instanceof AttributesServiceError) return err;

  const record =
    typeof err === "object" && err !== null
      ? (err as { status?: unknown; code?: unknown; message?: unknown })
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
    return new AttributesServiceError(
      "SESSION_EXPIRED",
      "Your session has expired. Please log in again.",
      401
    );
  }

  if (status === 409 || code === "ATTRIBUTE_ALREADY_EXISTS") {
    return new AttributesServiceError(
      "DUPLICATE_ATTRIBUTE",
      message || "That attribute already exists in this category.",
      409
    );
  }

  if (status === 404 || code === "ATTRIBUTE_NOT_FOUND" || code === "PROFILE_NOT_FOUND") {
    return new AttributesServiceError(
      "NOT_FOUND",
      message || "Attribute or profile was not found.",
      404
    );
  }

  if (status === 422 || code === "VALIDATION_ERROR") {
    return new AttributesServiceError(
      "VALIDATION_ERROR",
      message || "Please check your attribute entries and try again.",
      422
    );
  }

  if (
    status === 0 ||
    message.toLowerCase().includes("failed to fetch") ||
    message.toLowerCase().includes("network")
  ) {
    return new AttributesServiceError(
      "NETWORK_ERROR",
      "Unable to reach the server. Please check your connection and try again.",
      0
    );
  }

  return new AttributesServiceError(
    status ? "API_ERROR" : "UNKNOWN",
    message || "Unable to sync your attributes right now. Please try again.",
    status
  );
}

export function groupAttributesFromResponse(
  items: readonly StudentAttributeResponse[]
): AttributeMap {
  const grouped = createEmptyAttributeMap();
  for (const item of items) {
    if (!ATTRIBUTE_CATEGORIES.includes(item.attribute_type)) continue;
    grouped[item.attribute_type].push({
      id: item.id,
      serverId: item.id,
      label: item.label,
      notes: item.notes ?? "",
    });
  }
  return grouped;
}

export function validateNoDuplicateAttributes(attributes: AttributeMap): void {
  for (const category of ATTRIBUTE_CATEGORIES) {
    const seen = new Set<string>();
    for (const entry of attributes[category]) {
      const normalized = entry.label.trim().toLowerCase();
      if (!normalized) continue;
      if (seen.has(normalized)) {
        throw new AttributesServiceError(
          "DUPLICATE_ATTRIBUTE",
          `Duplicate ${category} "${entry.label.trim()}" is not allowed in the same category.`,
          409
        );
      }
      seen.add(normalized);
    }
  }
}

export async function coreLoadStudentAttributes(
  deps: Pick<AttributesCoreDeps, "listAttributes">
): Promise<AttributeMap> {
  try {
    const response = await deps.listAttributes();
    return groupAttributesFromResponse(response.items);
  } catch (err) {
    const mapped = mapAttributesError(err);
    if (mapped.code === "NOT_FOUND") {
      return createEmptyAttributeMap();
    }
    throw mapped;
  }
}

export async function coreSyncStudentAttributes(
  input: SyncAttributesInput,
  deps: Pick<
    AttributesCoreDeps,
    "createAttribute" | "patchAttribute" | "deleteAttribute"
  >
): Promise<SyncAttributesResult> {
  try {
    validateNoDuplicateAttributes(input.next);

    let createdCount = 0;
    let updatedCount = 0;
    let deletedCount = 0;

    // 1. Delete removed server-backed entries first (avoids 409 on case-insensitive re-add).
    for (const category of ATTRIBUTE_CATEGORIES) {
      const nextServerIds = new Set(
        input.next[category]
          .map((e) => e.serverId)
          .filter((id): id is UuidString => Boolean(id))
      );

      for (const prevEntry of input.previous[category]) {
        if (prevEntry.serverId && !nextServerIds.has(prevEntry.serverId)) {
          await deps.deleteAttribute(prevEntry.serverId);
          deletedCount += 1;
        }
      }
    }

    // 2. Patch modified server-backed entries & create new entries, preserving category order.
    const synced = createEmptyAttributeMap();

    for (const category of ATTRIBUTE_CATEGORIES) {
      const prevByServerId = new Map<UuidString, StudentAttributeEntry>();
      for (const prevEntry of input.previous[category]) {
        if (prevEntry.serverId) {
          prevByServerId.set(prevEntry.serverId, prevEntry);
        }
      }

      for (const nextEntry of input.next[category]) {
        const trimmedLabel = nextEntry.label.trim();
        if (!trimmedLabel) continue;

        if (nextEntry.serverId) {
          const prevEntry = prevByServerId.get(nextEntry.serverId);
          const prevLabel = prevEntry?.label.trim() ?? "";
          const prevNotes = toNullableTrimmed(prevEntry?.notes);
          const nextNotes = toNullableTrimmed(nextEntry.notes);

          const patch: StudentAttributePatchRequest = {};
          if (trimmedLabel !== prevLabel) patch.label = trimmedLabel;
          if (nextNotes !== prevNotes) patch.notes = nextNotes;

          if (Object.keys(patch).length > 0) {
            const updated = await deps.patchAttribute(nextEntry.serverId, patch);
            updatedCount += 1;
            synced[category].push({
              id: updated.id,
              serverId: updated.id,
              label: updated.label,
              notes: updated.notes ?? "",
            });
          } else {
            synced[category].push({
              id: nextEntry.serverId,
              serverId: nextEntry.serverId,
              label: trimmedLabel,
              notes: nextNotes ?? "",
            });
          }
        } else {
          const payload: StudentAttributeCreateRequest = {
            attribute_type: category,
            label: trimmedLabel,
          };
          const notes = toNullableTrimmed(nextEntry.notes);
          if (notes !== null) payload.notes = notes;

          const created = await deps.createAttribute(payload);
          createdCount += 1;
          synced[category].push({
            id: created.id,
            serverId: created.id,
            label: created.label,
            notes: created.notes ?? "",
          });
        }
      }
    }

    return {
      attributes: synced,
      createdCount,
      updatedCount,
      deletedCount,
    };
  } catch (err) {
    throw mapAttributesError(err);
  }
}
