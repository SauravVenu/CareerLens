import type {
  ApiAttributeType,
  ApiCompletionStatus,
  ApiEducationLevel,
  DecimalString,
  UuidString,
} from "./api";

export type { ApiAttributeType, ApiCompletionStatus, ApiEducationLevel };

export type EducationLevel = "" | ApiEducationLevel;

export type CompletionStatus = ApiCompletionStatus;

export type AcademicSectionKey = "c10" | "c12";

export type AcademicRecordRole = "primary" | "secondary";

export type AttributeType = ApiAttributeType;

export interface SubjectRow {
  id: string;
  /** Server-assigned UUID once persisted; omitted/null for unsaved local rows. */
  serverId?: UuidString | null;
  subjectName: string;
  marksObtained: string;
  maxMarks: string;
}

export interface AcademicSectionData {
  /** Server-assigned academic_records.id UUID once persisted. */
  recordId?: UuidString | null;
  /** Independent per-record status ("pursuing" | "completed"). */
  completionStatus?: CompletionStatus;
  /** Optional documented academic_records fields (not currently rendered in UI). */
  stream?: string | null;
  boardOrCurriculum?: string | null;
  academicYear?: number | null;
  /** Read-only backend-computed aggregate percentage string (never sent in requests). */
  serverOverallPercentage?: DecimalString | null;
  rows: SubjectRow[];
}

export interface StudentAttributeEntry {
  id: string;
  /** Server-assigned student_attributes.id UUID once persisted. */
  serverId?: UuidString | null;
  label: string;
  notes: string;
}

export interface StudentProfileState {
  /** Editable profile full name (initially seeded from Supabase metadata when wired). */
  fullName?: string;
  level: EducationLevel;
  board: string;
  about: string;
  acad: Record<AcademicSectionKey, AcademicSectionData>;
  attributes: Record<AttributeType, StudentAttributeEntry[]>;
}

export const MAX_MARKS_VALUE = 9999.99;

export interface SubjectRowValidationError {
  bad: ("n" | "o" | "m")[];
  message: string;
}

export interface SectionAggregate {
  count: number;
  obtained: number;
  max: number;
  percentage: number | null;
}

export interface AcademicSectionMeta {
  key: AcademicSectionKey;
  label: string;
  educationLevel: ApiEducationLevel;
  priority: 1 | 2;
  role: AcademicRecordRole;
  badge: "Primary" | "Supporting";
  sub: string;
}

export interface AttributeMeta {
  type: AttributeType;
  title: string;
  singular: string;
  article: "a" | "an";
  description: string;
  placeholder: string;
  tint: string;
  accent: string;
  suggestions: readonly string[];
}

export const BOARDS: readonly string[] = [
  "CBSE",
  "CISCE (ICSE/ISC)",
  "State Board",
  "NIOS",
  "IB",
  "Cambridge",
  "Other",
];

export const ACADEMIC_SECTION_META: Record<AcademicSectionKey, AcademicSectionMeta> = {
  c12: {
    key: "c12",
    label: "Class 12",
    educationLevel: "12th",
    priority: 1,
    role: "primary",
    badge: "Primary",
    sub: "Your main academic record.",
  },
  c10: {
    key: "c10",
    label: "Class 10",
    educationLevel: "10th",
    priority: 2,
    role: "secondary",
    badge: "Supporting",
    sub: "Supporting information.",
  },
};

export const ATTRIBUTE_ORDER: readonly AttributeType[] = [
  "strength",
  "weakness",
  "interest",
  "skill",
];

export const ATTRIBUTE_META: Record<AttributeType, AttributeMeta> = {
  strength: {
    type: "strength",
    title: "Strengths",
    singular: "strength",
    article: "a",
    description:
      "Things that come naturally to you or that teachers, friends, and family often notice.",
    placeholder: "e.g., Logical thinking, Teamwork",
    tint: "#9FE3C5",
    accent: "#5B7A57",
    suggestions: [
      "Problem solving",
      "Active listening",
      "Attention to detail",
      "Creative thinking",
      "Time management",
      "Helping others",
    ],
  },
  weakness: {
    type: "weakness",
    title: "Weaknesses",
    singular: "weakness",
    article: "a",
    description:
      "Areas you find challenging or would like to improve over time.",
    placeholder: "e.g., Public speaking, Procrastination",
    tint: "#FFC2B5",
    accent: "#9E5B68",
    suggestions: [
      "Mathematics",
      "Public speaking",
      "Time management",
      "Writing",
      "Staying focused",
      "Speaking up in groups",
    ],
  },
  interest: {
    type: "interest",
    title: "Interests",
    singular: "interest",
    article: "an",
    description:
      "Topics and activities you enjoy learning about or spending time on.",
    placeholder: "e.g., Robotics, Music",
    tint: "#CDC3F5",
    accent: "#6F5F9A",
    suggestions: [
      "Technology",
      "Science",
      "Design",
      "Business",
      "Reading",
      "Sports",
    ],
  },
  skill: {
    type: "skill",
    title: "Skills",
    singular: "skill",
    article: "a",
    description:
      "Things you have tried or can already do, even if you are still a beginner.",
    placeholder: "e.g., Python, Photography, Public speaking",
    tint: "#FFE08A",
    accent: "#8E6618",
    suggestions: [
      "Basic computer use",
      "Python",
      "Drawing",
      "Presentation",
      "Video editing",
      "Public writing",
    ],
  },
};

export const PARTIAL_ROW_NOTE =
  "Add both marks obtained and maximum marks to include this subject in the aggregate.";

let localIdCounter = 0;

export function createLocalId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  localIdCounter += 1;
  return `${prefix}-${Date.now()}-${localIdCounter}`;
}

export function createSubjectRow(): SubjectRow {
  return {
    id: createLocalId("row"),
    subjectName: "",
    marksObtained: "",
    maxMarks: "",
  };
}

export function getVisibleAcademicKeys(level: EducationLevel): AcademicSectionKey[] {
  if (level === "10th") return ["c10"];
  if (level === "12th") return ["c12", "c10"];
  return [];
}

export function isSubjectRowBlank(row: SubjectRow): boolean {
  return (
    !row.subjectName.trim() &&
    row.marksObtained.trim() === "" &&
    row.maxMarks.trim() === ""
  );
}

export function isValidCompletionStatus(
  value: unknown
): value is CompletionStatus {
  return value === "pursuing" || value === "completed";
}

/**
 * True when an academic section has any non-blank subject row or non-empty
 * metadata, meaning the student has started filling out this academic record.
 */
export function hasAcademicSectionContent(
  section: AcademicSectionData
): boolean {
  const hasNonBlankRow = section.rows.some((row) => !isSubjectRowBlank(row));
  const hasMetadata =
    Boolean(section.stream?.trim()) ||
    Boolean(section.boardOrCurriculum?.trim()) ||
    (section.academicYear !== null && section.academicYear !== undefined);
  return hasNonBlankRow || hasMetadata;
}

/**
 * True when a new, unsaved academic section has content but no explicit
 * completion status ("pursuing" | "completed") selected yet.
 * Persisted records (with recordId) and completely unused sections return false.
 */
export function isAcademicCompletionStatusMissing(
  section: AcademicSectionData
): boolean {
  if (section.recordId) return false;
  if (isValidCompletionStatus(section.completionStatus)) return false;
  return hasAcademicSectionContent(section);
}

/** Matches non-negative decimal strings with at most 2 decimal places. */
const DECIMAL_2_PLACES_PATTERN = /^(?:\d+|\d*\.\d{1,2})$/;

export function isValidDecimalMarksValue(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || !DECIMAL_2_PLACES_PATTERN.test(trimmed)) return false;
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 && num <= MAX_MARKS_VALUE;
}

export function validateSubjectRow(
  row: SubjectRow,
  allRows?: SubjectRow[]
): SubjectRowValidationError | null {
  if (isSubjectRowBlank(row)) return null;

  const trimmedName = row.subjectName.trim();
  const rawObtained = row.marksObtained.trim();
  const rawMax = row.maxMarks.trim();

  if (!trimmedName && (rawObtained !== "" || rawMax !== "")) {
    return {
      bad: ["n"],
      message: "Please enter a subject name when adding marks.",
    };
  }

  if (
    trimmedName &&
    allRows?.some(
      (other) =>
        other.id !== row.id &&
        other.subjectName.trim().toLowerCase() === trimmedName.toLowerCase()
    )
  ) {
    return {
      bad: ["n"],
      message: "This subject is already added in this academic record.",
    };
  }

  const obtained = rawObtained === "" ? null : Number(rawObtained);
  const max = rawMax === "" ? null : Number(rawMax);

  if (obtained !== null) {
    if (!Number.isFinite(obtained)) {
      return {
        bad: ["o"],
        message: "Marks obtained must be a valid finite number.",
      };
    }
    if (obtained < 0) {
      return {
        bad: ["o"],
        message: "Marks obtained cannot be negative.",
      };
    }
    if (!DECIMAL_2_PLACES_PATTERN.test(rawObtained)) {
      return {
        bad: ["o"],
        message: "Marks obtained can have at most 2 decimal places.",
      };
    }
    if (obtained > MAX_MARKS_VALUE) {
      return {
        bad: ["o"],
        message: `Marks obtained cannot exceed ${MAX_MARKS_VALUE}.`,
      };
    }
  }

  if (max !== null) {
    if (!Number.isFinite(max)) {
      return {
        bad: ["m"],
        message: "Maximum marks must be a valid finite number.",
      };
    }
    if (max <= 0) {
      return {
        bad: ["m"],
        message: "Maximum marks must be greater than 0.",
      };
    }
    if (!DECIMAL_2_PLACES_PATTERN.test(rawMax)) {
      return {
        bad: ["m"],
        message: "Maximum marks can have at most 2 decimal places.",
      };
    }
    if (max > MAX_MARKS_VALUE) {
      return {
        bad: ["m"],
        message: `Maximum marks cannot exceed ${MAX_MARKS_VALUE}.`,
      };
    }
  }

  if (obtained !== null && max !== null && obtained > max) {
    return {
      bad: ["o", "m"],
      message: "Marks obtained cannot be more than the maximum marks.",
    };
  }
  return null;
}

export function isSubjectRowPartial(
  row: SubjectRow,
  allRows?: SubjectRow[]
): boolean {
  return (
    !isSubjectRowBlank(row) &&
    !validateSubjectRow(row, allRows) &&
    (row.marksObtained.trim() === "") !== (row.maxMarks.trim() === "")
  );
}

export function calculateSectionAggregate(rows: SubjectRow[]): SectionAggregate {
  let count = 0;
  let obtained = 0;
  let max = 0;

  for (const row of rows) {
    const rawObtained = row.marksObtained.trim();
    const rawMax = row.maxMarks.trim();
    if (
      isSubjectRowBlank(row) ||
      rawObtained === "" ||
      rawMax === "" ||
      validateSubjectRow(row, rows) !== null
    ) {
      continue;
    }
    const o = Number(rawObtained);
    const m = Number(rawMax);
    if (Number.isFinite(o) && Number.isFinite(m) && o >= 0 && m > 0 && o <= m) {
      obtained += o;
      max += m;
      count += 1;
    }
  }

  return {
    count,
    obtained,
    max,
    percentage: max > 0 ? (obtained / max) * 100 : null,
  };
}

/**
 * True only when a subject row is complete and safe to serialize for subject_marks APIs.
 * Incomplete or invalid rows remain local in React state until fixed by the student.
 */
export function isSubjectRowCompleteAndValid(row: SubjectRow): boolean {
  const name = row.subjectName.trim();
  if (name.length < 1 || name.length > 120) return false;
  if (row.marksObtained.trim() === "" || row.maxMarks.trim() === "") return false;
  if (
    !isValidDecimalMarksValue(row.marksObtained) ||
    !isValidDecimalMarksValue(row.maxMarks)
  ) {
    return false;
  }
  return validateSubjectRow(row) === null;
}

export function formatNumber(value: number): string {
  return String(+value.toFixed(2));
}
