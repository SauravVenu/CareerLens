/**
 * Pure Stage 2 serialization, deserialization, and individual CRUD diff mappers
 * between internal camelCase React state (`src/types/profile.ts`) and the
 * authoritative snake_case CareerLens API contract (`src/types/api.ts`).
 *
 * Strictly network-free: no fetch calls, no Supabase client imports, and no
 * undocumented endpoints or bulk payload shapes.
 */

import type {
  AcademicRecordCreateRequest,
  AcademicRecordPatchRequest,
  AcademicRecordResponse,
  ApiEducationLevel,
  ApiErrorEnvelope,
  AttributeCrudOperation,
  StudentAttributeCreateRequest,
  StudentAttributePatchRequest,
  StudentAttributeResponse,
  StudentProfileCreateRequest,
  StudentProfilePatchRequest,
  StudentProfileResponse,
  SubjectMarkCreateRequest,
  SubjectMarkPatchRequest,
  SubjectMarkResponse,
  SubjectMarkCrudOperation,
  UuidString,
} from "@/types/api";
import {
  ATTRIBUTE_ORDER,
  isSubjectRowCompleteAndValid,
  isValidCompletionStatus,
  type AcademicSectionData,
  type AcademicSectionKey,
  type AttributeType,
  type StudentAttributeEntry,
  type StudentProfileState,
  type SubjectRow,
} from "@/types/profile";

function toNullableTrimmed(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeDecimalForComparison(raw: string): string {
  const num = Number(raw.trim());
  return Number.isFinite(num) ? num.toFixed(2) : raw.trim();
}

export function sectionKeyToEducationLevel(key: AcademicSectionKey): ApiEducationLevel {
  return key === "c12" ? "12th" : "10th";
}

export function educationLevelToSectionKey(level: ApiEducationLevel): AcademicSectionKey {
  return level === "12th" ? "c12" : "c10";
}

/* -------------------------------------------------------------------------- */
/* Error Envelope Guard                                                       */
/* -------------------------------------------------------------------------- */

export function isApiErrorEnvelope(value: unknown): value is ApiErrorEnvelope {
  if (typeof value !== "object" || value === null || !("error" in value)) {
    return false;
  }
  const err = (value as { error?: unknown }).error;
  if (typeof err !== "object" || err === null) return false;
  const record = err as Record<string, unknown>;
  return (
    typeof record.code === "string" &&
    typeof record.message === "string" &&
    (record.details === undefined || Array.isArray(record.details))
  );
}

/* -------------------------------------------------------------------------- */
/* Student Profile Mappers                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Build POST /api/v1/profile payload.
 * Returns null if required fields (fullName or current education level) are missing.
 */
export function toStudentProfileCreateRequest(
  state: Pick<StudentProfileState, "fullName" | "level" | "board" | "about">
): StudentProfileCreateRequest | null {
  const fullName = state.fullName?.trim() ?? "";
  if (fullName.length < 1 || fullName.length > 200) return null;
  if (state.level !== "10th" && state.level !== "12th") return null;

  const payload: StudentProfileCreateRequest = {
    full_name: fullName,
    current_education_level: state.level,
  };

  const board = toNullableTrimmed(state.board);
  if (board !== null) payload.board_or_curriculum = board;

  const selfDescription = toNullableTrimmed(state.about);
  if (selfDescription !== null) payload.self_description = selfDescription;

  return payload;
}

/**
 * Build non-empty PATCH /api/v1/profile payload containing only changed mutable fields.
 * Returns null when nothing changed (API rejects empty `{}` with 422).
 */
export function toStudentProfilePatchRequest(
  previous: Pick<StudentProfileState, "fullName" | "level" | "board" | "about">,
  next: Pick<StudentProfileState, "fullName" | "level" | "board" | "about">
): StudentProfilePatchRequest | null {
  const patch: StudentProfilePatchRequest = {};

  const prevName = previous.fullName?.trim() ?? "";
  const nextName = next.fullName?.trim() ?? "";
  if (nextName !== prevName && nextName.length >= 1 && nextName.length <= 200) {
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

/* -------------------------------------------------------------------------- */
/* Student Attributes Mappers (Individual CRUD)                               */
/* -------------------------------------------------------------------------- */

export function toAttributeCreateRequest(
  attributeType: AttributeType,
  entry: Pick<StudentAttributeEntry, "label" | "notes">
): StudentAttributeCreateRequest | null {
  const label = entry.label.trim();
  if (label.length < 1 || label.length > 120) return null;

  const payload: StudentAttributeCreateRequest = {
    attribute_type: attributeType,
    label,
  };

  const notes = toNullableTrimmed(entry.notes);
  if (notes !== null) payload.notes = notes;

  return payload;
}

export function toAttributePatchRequest(
  previous: Pick<StudentAttributeEntry, "label" | "notes"> & {
    attributeType?: AttributeType;
  },
  next: Pick<StudentAttributeEntry, "label" | "notes"> & {
    attributeType?: AttributeType;
  }
): StudentAttributePatchRequest | null {
  const patch: StudentAttributePatchRequest = {};

  if (
    next.attributeType !== undefined &&
    next.attributeType !== previous.attributeType
  ) {
    patch.attribute_type = next.attributeType;
  }

  const prevLabel = previous.label.trim();
  const nextLabel = next.label.trim();
  if (nextLabel !== prevLabel && nextLabel.length >= 1 && nextLabel.length <= 120) {
    patch.label = nextLabel;
  }

  const prevNotes = toNullableTrimmed(previous.notes);
  const nextNotes = toNullableTrimmed(next.notes);
  if (nextNotes !== prevNotes) {
    patch.notes = nextNotes;
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

export function buildAttributeCrudOperations(
  previous: Record<AttributeType, StudentAttributeEntry[]>,
  next: Record<AttributeType, StudentAttributeEntry[]>
): AttributeCrudOperation[] {
  const ops: AttributeCrudOperation[] = [];

  for (const type of ATTRIBUTE_ORDER) {
    const prevByServerId = new Map<UuidString, StudentAttributeEntry>();
    for (const item of previous[type]) {
      if (item.serverId) prevByServerId.set(item.serverId, item);
    }

    const seenServerIds = new Set<UuidString>();

    for (const entry of next[type]) {
      if (entry.serverId && prevByServerId.has(entry.serverId)) {
        seenServerIds.add(entry.serverId);
        const prevEntry = prevByServerId.get(entry.serverId)!;
        const patch = toAttributePatchRequest(
          { ...prevEntry, attributeType: type },
          { ...entry, attributeType: type }
        );
        if (patch) {
          ops.push({
            method: "PATCH",
            path: `/api/v1/profile/attributes/${entry.serverId}`,
            body: patch,
          });
        }
      } else {
        const create = toAttributeCreateRequest(type, entry);
        if (create) {
          ops.push({
            method: "POST",
            path: "/api/v1/profile/attributes",
            body: create,
          });
        }
      }
    }

    for (const serverId of prevByServerId.keys()) {
      if (!seenServerIds.has(serverId)) {
        ops.push({
          method: "DELETE",
          path: `/api/v1/profile/attributes/${serverId}`,
        });
      }
    }
  }

  return ops;
}

/* -------------------------------------------------------------------------- */
/* Academic Records Mappers                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Build POST /api/v1/academics payload for one academic level.
 * Returns null if completionStatus is missing or invalid so callers never rely
 * on the backend's silent "completed" default for a new record.
 * Never includes client-calculated overall_percentage, totals, IDs, or timestamps.
 */
export function toAcademicRecordCreateRequest(
  sectionKey: AcademicSectionKey,
  section: Pick<
    AcademicSectionData,
    "completionStatus" | "stream" | "boardOrCurriculum" | "academicYear"
  >
): AcademicRecordCreateRequest | null {
  if (!isValidCompletionStatus(section.completionStatus)) {
    return null;
  }

  const payload: AcademicRecordCreateRequest = {
    education_level: sectionKeyToEducationLevel(sectionKey),
    completion_status: section.completionStatus,
  };

  if (section.stream !== undefined) {
    payload.stream = toNullableTrimmed(section.stream);
  }
  if (section.boardOrCurriculum !== undefined) {
    payload.board_or_curriculum = toNullableTrimmed(section.boardOrCurriculum);
  }
  if (section.academicYear !== undefined) {
    payload.academic_year = section.academicYear;
  }

  return payload;
}

/**
 * Build non-empty PATCH /api/v1/academics/{record_id} payload.
 * Returns null when nothing changed (API rejects empty `{}` with 422).
 */
export function toAcademicRecordPatchRequest(
  previous: Pick<
    AcademicSectionData,
    "completionStatus" | "stream" | "boardOrCurriculum" | "academicYear"
  >,
  next: Pick<
    AcademicSectionData,
    "completionStatus" | "stream" | "boardOrCurriculum" | "academicYear"
  >
): AcademicRecordPatchRequest | null {
  const patch: AcademicRecordPatchRequest = {};

  if (
    isValidCompletionStatus(next.completionStatus) &&
    next.completionStatus !== previous.completionStatus
  ) {
    patch.completion_status = next.completionStatus;
  }

  if (next.stream !== previous.stream) {
    const prevStream = toNullableTrimmed(previous.stream);
    const nextStream = toNullableTrimmed(next.stream);
    if (nextStream !== prevStream) patch.stream = nextStream;
  }

  if (next.boardOrCurriculum !== previous.boardOrCurriculum) {
    const prevBoard = toNullableTrimmed(previous.boardOrCurriculum);
    const nextBoard = toNullableTrimmed(next.boardOrCurriculum);
    if (nextBoard !== prevBoard) patch.board_or_curriculum = nextBoard;
  }

  const prevYear = previous.academicYear ?? null;
  const nextYear = next.academicYear ?? null;
  if (nextYear !== prevYear) {
    patch.academic_year = nextYear;
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

/* -------------------------------------------------------------------------- */
/* Subject Marks Mappers (Individual CRUD; Incomplete Rows Stay Local)        */
/* -------------------------------------------------------------------------- */

export function toSubjectMarkCreateRequest(
  row: SubjectRow
): SubjectMarkCreateRequest | null {
  if (!isSubjectRowCompleteAndValid(row)) return null;

  return {
    subject_name: row.subjectName.trim(),
    marks_obtained: row.marksObtained.trim(),
    max_marks: row.maxMarks.trim(),
  };
}

export function toSubjectMarkPatchRequest(
  previous: SubjectRow,
  next: SubjectRow
): SubjectMarkPatchRequest | null {
  if (!isSubjectRowCompleteAndValid(next)) return null;

  const patch: SubjectMarkPatchRequest = {};

  const prevName = previous.subjectName.trim();
  const nextName = next.subjectName.trim();
  if (nextName !== prevName) {
    patch.subject_name = nextName;
  }

  if (
    normalizeDecimalForComparison(next.marksObtained) !==
    normalizeDecimalForComparison(previous.marksObtained)
  ) {
    patch.marks_obtained = next.marksObtained.trim();
  }

  if (
    normalizeDecimalForComparison(next.maxMarks) !==
    normalizeDecimalForComparison(previous.maxMarks)
  ) {
    patch.max_marks = next.maxMarks.trim();
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

export interface SubjectCrudDiffResult {
  operations: SubjectMarkCrudOperation[];
  /** Rows kept strictly in local React state because they are blank, partial, invalid, or duplicates. */
  localOnlyRowIds: string[];
}

/**
 * Produce individual POST / PATCH / DELETE operations for one persisted parent academic record.
 * Incomplete, invalid, or case-insensitively duplicated rows remain local.
 */
export function buildSubjectCrudOperations(
  recordId: UuidString,
  previousRows: SubjectRow[],
  nextRows: SubjectRow[]
): SubjectCrudDiffResult {
  const operations: SubjectMarkCrudOperation[] = [];
  const localOnlyRowIds: string[] = [];

  const prevByServerId = new Map<UuidString, SubjectRow>();
  for (const row of previousRows) {
    if (row.serverId) prevByServerId.set(row.serverId, row);
  }

  const seenServerIds = new Set<UuidString>();
  const seenSubjectNamesLower = new Set<string>();

  for (const row of nextRows) {
    if (!isSubjectRowCompleteAndValid(row)) {
      localOnlyRowIds.push(row.id);
      if (row.serverId && prevByServerId.has(row.serverId)) {
        // Keep persisted server row intact until user either deletes it or completes edits.
        seenServerIds.add(row.serverId);
      }
      continue;
    }

    const lowerName = row.subjectName.trim().toLowerCase();
    if (seenSubjectNamesLower.has(lowerName)) {
      localOnlyRowIds.push(row.id);
      if (row.serverId && prevByServerId.has(row.serverId)) {
        seenServerIds.add(row.serverId);
      }
      continue;
    }
    seenSubjectNamesLower.add(lowerName);

    if (row.serverId && prevByServerId.has(row.serverId)) {
      seenServerIds.add(row.serverId);
      const prevRow = prevByServerId.get(row.serverId)!;
      const patch = toSubjectMarkPatchRequest(prevRow, row);
      if (patch) {
        operations.push({
          method: "PATCH",
          path: `/api/v1/academics/${recordId}/subjects/${row.serverId}`,
          body: patch,
        });
      }
    } else {
      const create = toSubjectMarkCreateRequest(row);
      if (create) {
        operations.push({
          method: "POST",
          path: `/api/v1/academics/${recordId}/subjects`,
          body: create,
        });
      }
    }
  }

  for (const serverId of prevByServerId.keys()) {
    if (!seenServerIds.has(serverId)) {
      operations.push({
        method: "DELETE",
        path: `/api/v1/academics/${recordId}/subjects/${serverId}`,
      });
    }
  }

  return { operations, localOnlyRowIds };
}

/* -------------------------------------------------------------------------- */
/* Deserialization (API Responses -> Internal camelCase React State)          */
/* -------------------------------------------------------------------------- */

function mapSubjectResponseToRow(subject: SubjectMarkResponse): SubjectRow {
  return {
    id: subject.id,
    serverId: subject.id,
    subjectName: subject.subject_name,
    marksObtained: subject.marks_obtained,
    maxMarks: subject.max_marks,
  };
}

function mapAttributeResponseToEntry(
  attribute: StudentAttributeResponse
): StudentAttributeEntry {
  return {
    id: attribute.id,
    serverId: attribute.id,
    label: attribute.label,
    notes: attribute.notes ?? "",
  };
}

function mapAcademicResponseToSection(
  record: AcademicRecordResponse
): AcademicSectionData {
  return {
    recordId: record.id,
    completionStatus: record.completion_status,
    stream: record.stream,
    boardOrCurriculum: record.board_or_curriculum,
    academicYear: record.academic_year,
    serverOverallPercentage: record.overall_percentage,
    rows: record.subjects.map(mapSubjectResponseToRow),
  };
}

export function fromApiToStudentProfileState(
  profile: StudentProfileResponse,
  attributes: StudentAttributeResponse[] = [],
  academics: AcademicRecordResponse[] = []
): StudentProfileState {
  const groupedAttributes: Record<AttributeType, StudentAttributeEntry[]> = {
    strength: [],
    weakness: [],
    interest: [],
    skill: [],
  };

  for (const attribute of attributes) {
    groupedAttributes[attribute.attribute_type].push(
      mapAttributeResponseToEntry(attribute)
    );
  }

  const acad: Record<AcademicSectionKey, AcademicSectionData> = {
    c10: { rows: [] },
    c12: { rows: [] },
  };

  for (const record of academics) {
    const key = educationLevelToSectionKey(record.education_level);
    acad[key] = mapAcademicResponseToSection(record);
  }

  return {
    fullName: profile.full_name,
    level: profile.current_education_level,
    board: profile.board_or_curriculum ?? "",
    about: profile.self_description ?? "",
    acad,
    attributes: groupedAttributes,
  };
}
