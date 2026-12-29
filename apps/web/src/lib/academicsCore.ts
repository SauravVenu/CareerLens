/**
 * Pure, dependency-injected Academic Records & Subject Marks API orchestration
 * for CareerLens (`apps/web`).
 *
 * Handles:
 * - Loading Class 10 & Class 12 records independently (`GET /api/v1/academics`)
 * - Creating / updating academic records (`POST /api/v1/academics`, `PATCH /api/v1/academics/{id}`)
 * - Ordered Subject Marks CRUD (`DELETE` -> `PATCH` -> `POST`)
 * - Case-insensitive duplicate subject prevention & numeric validation
 * - Preserving incomplete local draft rows without sending them to the backend
 * - Refreshing authoritative backend-computed `overall_percentage` (`GET /api/v1/academics/{id}`)
 * - Partial-failure & retry safety (409 recovery + preserving already-created server IDs)
 *
 * Zero browser-singleton runtime imports so it runs natively under `node --test`.
 */

import type {
  AcademicRecordCreateRequest,
  AcademicRecordListResponse,
  AcademicRecordPatchRequest,
  AcademicRecordResponse,
  ApiEducationLevel,
  SubjectMarkCreateRequest,
  SubjectMarkPatchRequest,
  SubjectMarkResponse,
  UuidString,
} from "../types/api";
import type {
  AcademicSectionData,
  AcademicSectionKey,
  SubjectRow,
} from "../types/profile";

export type AcademicsErrorCode =
  | "SESSION_EXPIRED"
  | "DUPLICATE_RECORD"
  | "DUPLICATE_SUBJECT"
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "NETWORK_ERROR"
  | "API_ERROR"
  | "UNKNOWN";

export class AcademicsServiceError extends Error {
  readonly code: AcademicsErrorCode;
  readonly status?: number;
  readonly partialSections?: AcademicSectionsMap;

  constructor(
    code: AcademicsErrorCode,
    message: string,
    status?: number,
    partialSections?: AcademicSectionsMap
  ) {
    super(message);
    this.name = "AcademicsServiceError";
    this.code = code;
    this.status = status;
    this.partialSections = partialSections;
  }
}

export type AcademicSectionsMap = Record<AcademicSectionKey, AcademicSectionData>;

export interface AcademicsCoreDeps {
  listRecords: () => Promise<AcademicRecordListResponse>;
  getRecord: (recordId: UuidString) => Promise<AcademicRecordResponse>;
  createRecord: (
    payload: AcademicRecordCreateRequest
  ) => Promise<AcademicRecordResponse>;
  patchRecord: (
    recordId: UuidString,
    payload: AcademicRecordPatchRequest
  ) => Promise<AcademicRecordResponse>;
  createSubject: (
    recordId: UuidString,
    payload: SubjectMarkCreateRequest
  ) => Promise<SubjectMarkResponse>;
  patchSubject: (
    recordId: UuidString,
    subjectId: UuidString,
    payload: SubjectMarkPatchRequest
  ) => Promise<SubjectMarkResponse>;
  deleteSubject: (recordId: UuidString, subjectId: UuidString) => Promise<void>;
}

export interface SyncAcademicsInput {
  visibleKeys: readonly AcademicSectionKey[];
  previous: AcademicSectionsMap;
  next: AcademicSectionsMap;
}

export interface SyncAcademicsResult {
  sections: AcademicSectionsMap;
  mutated: boolean;
}

export function createEmptyAcademicSections(): AcademicSectionsMap {
  return {
    c10: { rows: [] },
    c12: { rows: [] },
  };
}

function sectionKeyToLevel(key: AcademicSectionKey): ApiEducationLevel {
  return key === "c12" ? "12th" : "10th";
}

function levelToSectionKey(level: ApiEducationLevel): AcademicSectionKey {
  return level === "12th" ? "c12" : "c10";
}

function isRowBlank(row: SubjectRow): boolean {
  return (
    row.subjectName.trim() === "" &&
    row.marksObtained.trim() === "" &&
    row.maxMarks.trim() === ""
  );
}

function isRowComplete(row: SubjectRow): boolean {
  return (
    row.subjectName.trim() !== "" &&
    row.marksObtained.trim() !== "" &&
    row.maxMarks.trim() !== ""
  );
}

function normalizeDecimal(raw: string): string {
  const num = Number(raw.trim());
  return Number.isFinite(num) ? num.toFixed(2) : raw.trim();
}

function cloneSections(sections: AcademicSectionsMap): AcademicSectionsMap {
  return {
    c10: { ...sections.c10, rows: sections.c10.rows.map((r) => ({ ...r })) },
    c12: { ...sections.c12, rows: sections.c12.rows.map((r) => ({ ...r })) },
  };
}

export function mapAcademicsError(
  err: unknown,
  partialSections?: AcademicSectionsMap
): AcademicsServiceError {
  if (err instanceof AcademicsServiceError) {
    return partialSections && !err.partialSections
      ? new AcademicsServiceError(err.code, err.message, err.status, partialSections)
      : err;
  }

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
    return new AcademicsServiceError(
      "SESSION_EXPIRED",
      "Your session has expired. Please log in again.",
      401,
      partialSections
    );
  }

  if (code === "ACADEMIC_RECORD_ALREADY_EXISTS") {
    return new AcademicsServiceError(
      "DUPLICATE_RECORD",
      message || "An academic record for this class already exists.",
      409,
      partialSections
    );
  }

  if (status === 409 || code === "SUBJECT_ALREADY_EXISTS") {
    return new AcademicsServiceError(
      "DUPLICATE_SUBJECT",
      message || "Duplicate subject names are not allowed in the same record.",
      409,
      partialSections
    );
  }

  if (
    status === 404 ||
    code === "PROFILE_NOT_FOUND" ||
    code === "ACADEMIC_RECORD_NOT_FOUND" ||
    code === "SUBJECT_NOT_FOUND"
  ) {
    return new AcademicsServiceError(
      "NOT_FOUND",
      message || "Academic record or subject was not found.",
      404,
      partialSections
    );
  }

  if (status === 422 || code === "VALIDATION_ERROR") {
    return new AcademicsServiceError(
      "VALIDATION_ERROR",
      message || "Please check your marks and subject entries and try again.",
      422,
      partialSections
    );
  }

  if (
    status === 0 ||
    message.toLowerCase().includes("failed to fetch") ||
    message.toLowerCase().includes("network")
  ) {
    return new AcademicsServiceError(
      "NETWORK_ERROR",
      "Unable to reach the server. Please check your connection and try again.",
      0,
      partialSections
    );
  }

  return new AcademicsServiceError(
    status ? "API_ERROR" : "UNKNOWN",
    message || "Unable to sync your academic records. Please try again.",
    status,
    partialSections
  );
}

export function mapAcademicRecordResponseToSection(
  record: AcademicRecordResponse
): AcademicSectionData {
  return {
    recordId: record.id,
    completionStatus: record.completion_status,
    stream: record.stream,
    boardOrCurriculum: record.board_or_curriculum,
    academicYear: record.academic_year,
    serverOverallPercentage: record.overall_percentage,
    rows: record.subjects.map((subject) => ({
      id: subject.id,
      serverId: subject.id,
      subjectName: subject.subject_name,
      marksObtained: subject.marks_obtained,
      maxMarks: subject.max_marks,
    })),
  };
}

export function mapAcademicRecordsToSections(
  items: readonly AcademicRecordResponse[]
): AcademicSectionsMap {
  const sections = createEmptyAcademicSections();
  for (const item of items) {
    const key = levelToSectionKey(item.education_level);
    sections[key] = mapAcademicRecordResponseToSection(item);
  }
  return sections;
}

export function validateSectionSubjects(rows: readonly SubjectRow[]): void {
  const seenNames = new Set<string>();
  for (const row of rows) {
    if (isRowBlank(row)) continue;

    const normalizedName = row.subjectName.trim().toLowerCase();
    if (normalizedName) {
      if (seenNames.has(normalizedName)) {
        throw new AcademicsServiceError(
          "DUPLICATE_SUBJECT",
          `Duplicate subject "${row.subjectName.trim()}" is not allowed in the same academic record.`,
          409
        );
      }
      seenNames.add(normalizedName);
    }

    if (isRowComplete(row)) {
      const obtained = Number(row.marksObtained);
      const max = Number(row.maxMarks);
      if (!Number.isFinite(obtained) || obtained < 0) {
        throw new AcademicsServiceError(
          "VALIDATION_ERROR",
          `Marks obtained for "${row.subjectName.trim()}" must be 0 or greater.`,
          422
        );
      }
      if (!Number.isFinite(max) || max <= 0) {
        throw new AcademicsServiceError(
          "VALIDATION_ERROR",
          `Maximum marks for "${row.subjectName.trim()}" must be greater than 0.`,
          422
        );
      }
      if (obtained > max) {
        throw new AcademicsServiceError(
          "VALIDATION_ERROR",
          `Marks obtained cannot exceed maximum marks for "${row.subjectName.trim()}".`,
          422
        );
      }
    }
  }
}

export async function coreLoadAcademicRecords(
  deps: Pick<AcademicsCoreDeps, "listRecords">
): Promise<AcademicSectionsMap> {
  try {
    const response = await deps.listRecords();
    return mapAcademicRecordsToSections(response.items);
  } catch (err) {
    const mapped = mapAcademicsError(err);
    if (mapped.code === "NOT_FOUND") {
      return createEmptyAcademicSections();
    }
    throw mapped;
  }
}

export async function coreSyncAcademicRecords(
  input: SyncAcademicsInput,
  deps: AcademicsCoreDeps
): Promise<SyncAcademicsResult> {
  const working = cloneSections(input.next);
  let mutated = false;

  // Validate all visible sections up-front before making any network calls.
  for (const key of input.visibleKeys) {
    validateSectionSubjects(working[key].rows);
  }

  try {
    for (const key of input.visibleKeys) {
      const prevSection = input.previous[key];
      const nextSection = working[key];
      const educationLevel = sectionKeyToLevel(key);
      let sectionMutated = false;

      // 1. Ensure academic record exists if completionStatus is selected, or update metadata.
      let recordId = nextSection.recordId ?? prevSection.recordId ?? null;
      const status = nextSection.completionStatus;

      if (!recordId) {
        if (status !== "pursuing" && status !== "completed") {
          // Incomplete section without status: preserve local draft without calling POST.
          continue;
        }

        const createPayload: AcademicRecordCreateRequest = {
          education_level: educationLevel,
          completion_status: status,
        };
        if (nextSection.stream) createPayload.stream = nextSection.stream;
        if (nextSection.boardOrCurriculum) {
          createPayload.board_or_curriculum = nextSection.boardOrCurriculum;
        }
        if (typeof nextSection.academicYear === "number") {
          createPayload.academic_year = nextSection.academicYear;
        }

        try {
          const created = await deps.createRecord(createPayload);
          recordId = created.id;
          nextSection.recordId = created.id;
          nextSection.serverOverallPercentage = created.overall_percentage;
          sectionMutated = true;
          mutated = true;
        } catch (err) {
          const mapped = mapAcademicsError(err, working);
          if (mapped.code !== "DUPLICATE_RECORD") {
            throw mapped;
          }
          // Retry-safe recovery: adopt existing server record for this education_level.
          const list = await deps.listRecords();
          const existing = list.items.find(
            (item) => item.education_level === educationLevel
          );
          if (!existing) throw mapped;
          recordId = existing.id;
          nextSection.recordId = existing.id;
          nextSection.serverOverallPercentage = existing.overall_percentage;
        }
      } else {
        const patch: AcademicRecordPatchRequest = {};
        if (
          (status === "pursuing" || status === "completed") &&
          status !== prevSection.completionStatus
        ) {
          patch.completion_status = status;
        }
        if ((nextSection.stream ?? null) !== (prevSection.stream ?? null)) {
          patch.stream = nextSection.stream ?? null;
        }
        if (
          (nextSection.boardOrCurriculum ?? null) !==
          (prevSection.boardOrCurriculum ?? null)
        ) {
          patch.board_or_curriculum = nextSection.boardOrCurriculum ?? null;
        }
        if (
          (nextSection.academicYear ?? null) !== (prevSection.academicYear ?? null)
        ) {
          patch.academic_year = nextSection.academicYear ?? null;
        }

        if (Object.keys(patch).length > 0) {
          const updated = await deps.patchRecord(recordId, patch);
          nextSection.serverOverallPercentage = updated.overall_percentage;
          sectionMutated = true;
          mutated = true;
        }
      }

      if (!recordId) continue;

      // 2. Subject Marks CRUD: DELETE removed -> PATCH changed -> POST new complete rows.
      const nextServerIds = new Set(
        nextSection.rows
          .map((r) => r.serverId)
          .filter((id): id is UuidString => Boolean(id))
      );

      for (const prevRow of prevSection.rows) {
        if (prevRow.serverId && !nextServerIds.has(prevRow.serverId)) {
          await deps.deleteSubject(recordId, prevRow.serverId);
          sectionMutated = true;
          mutated = true;
        }
      }

      const prevByServerId = new Map<UuidString, SubjectRow>();
      for (const prevRow of prevSection.rows) {
        if (prevRow.serverId) {
          prevByServerId.set(prevRow.serverId, prevRow);
        }
      }

      const incompleteDraftRows: SubjectRow[] = [];

      for (const row of nextSection.rows) {
        if (isRowBlank(row)) continue;
        if (!isRowComplete(row)) {
          // Keep incomplete draft rows locally without sending to backend.
          incompleteDraftRows.push({ ...row });
          continue;
        }

        const trimmedName = row.subjectName.trim();
        if (row.serverId) {
          const prevRow = prevByServerId.get(row.serverId);
          const patch: SubjectMarkPatchRequest = {};
          if (!prevRow || trimmedName !== prevRow.subjectName.trim()) {
            patch.subject_name = trimmedName;
          }
          if (
            !prevRow ||
            normalizeDecimal(row.marksObtained) !==
              normalizeDecimal(prevRow.marksObtained)
          ) {
            patch.marks_obtained = row.marksObtained.trim();
          }
          if (
            !prevRow ||
            normalizeDecimal(row.maxMarks) !== normalizeDecimal(prevRow.maxMarks)
          ) {
            patch.max_marks = row.maxMarks.trim();
          }

          if (Object.keys(patch).length > 0) {
            await deps.patchSubject(recordId, row.serverId, patch);
            sectionMutated = true;
            mutated = true;
          }
        } else {
          const createdSubject = await deps.createSubject(recordId, {
            subject_name: trimmedName,
            marks_obtained: row.marksObtained.trim(),
            max_marks: row.maxMarks.trim(),
          });
          row.id = createdSubject.id;
          row.serverId = createdSubject.id;
          sectionMutated = true;
          mutated = true;
        }
      }

      // 3. Refresh authoritative backend-computed overall_percentage and persisted subjects.
      if (sectionMutated) {
        const refreshed = await deps.getRecord(recordId);
        const mapped = mapAcademicRecordResponseToSection(refreshed);
        working[key] = {
          ...mapped,
          rows: [...mapped.rows, ...incompleteDraftRows],
        };
      }
    }

    return {
      sections: working,
      mutated,
    };
  } catch (err) {
    throw mapAcademicsError(err, working);
  }
}
