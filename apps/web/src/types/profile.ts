export type EducationLevel = "" | "10th" | "12th";

export type AcademicSectionKey = "c10" | "c12";

export type AcademicRecordRole = "primary" | "secondary";

export type AttributeType = "strength" | "weakness" | "interest" | "skill";

export interface SubjectRow {
  id: string;
  subjectName: string;
  marksObtained: string;
  maxMarks: string;
}

export interface AcademicSectionData {
  rows: SubjectRow[];
}

export interface StudentAttributeEntry {
  id: string;
  label: string;
  notes: string;
}

export interface StudentProfileState {
  level: EducationLevel;
  board: string;
  about: string;
  acad: Record<AcademicSectionKey, AcademicSectionData>;
  attributes: Record<AttributeType, StudentAttributeEntry[]>;
}

export interface SubjectRowValidationError {
  bad: ("o" | "m")[];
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
  apiKey: "class_10" | "class_12";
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
    apiKey: "class_12",
    priority: 1,
    role: "primary",
    badge: "Primary",
    sub: "Your main academic record.",
  },
  c10: {
    key: "c10",
    label: "Class 10",
    apiKey: "class_10",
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
  return !row.subjectName.trim() && row.marksObtained === "" && row.maxMarks === "";
}

export function validateSubjectRow(row: SubjectRow): SubjectRowValidationError | null {
  if (isSubjectRowBlank(row)) return null;

  const obtained = row.marksObtained === "" ? null : Number(row.marksObtained);
  const max = row.maxMarks === "" ? null : Number(row.maxMarks);

  if (obtained !== null && !(obtained >= 0)) {
    return { bad: ["o"], message: "Marks obtained cannot be negative." };
  }
  if (max !== null && !(max > 0)) {
    return { bad: ["m"], message: "Maximum marks must be greater than 0." };
  }
  if (obtained !== null && max !== null && obtained > max) {
    return {
      bad: ["o", "m"],
      message: "Marks obtained cannot be more than the maximum marks.",
    };
  }
  return null;
}

export function isSubjectRowPartial(row: SubjectRow): boolean {
  return (
    !isSubjectRowBlank(row) &&
    !validateSubjectRow(row) &&
    (row.marksObtained === "") !== (row.maxMarks === "")
  );
}

export function calculateSectionAggregate(rows: SubjectRow[]): SectionAggregate {
  let count = 0;
  let obtained = 0;
  let max = 0;

  for (const row of rows) {
    if (isSubjectRowBlank(row) || row.marksObtained === "" || row.maxMarks === "") {
      continue;
    }
    const o = Number(row.marksObtained);
    const m = Number(row.maxMarks);
    if (o >= 0 && m > 0 && o <= m) {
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

export function formatNumber(value: number): string {
  return String(+value.toFixed(2));
}

export function buildAcademicPayload(state: StudentProfileState) {
  const keys = getVisibleAcademicKeys(state.level);
  const records = keys.map((key) => {
    const meta = ACADEMIC_SECTION_META[key];
    const agg = calculateSectionAggregate(state.acad[key].rows);
    const subjects = state.acad[key].rows
      .filter((row) => !isSubjectRowBlank(row))
      .map((row) => ({
        name: row.subjectName.trim(),
        marksObtained: row.marksObtained === "" ? null : Number(row.marksObtained),
        maxMarks: row.maxMarks === "" ? null : Number(row.maxMarks),
      }));

    return {
      level: meta.apiKey,
      priority: meta.priority,
      role: meta.role,
      subjects,
      totalObtained: agg.count > 0 ? Number(agg.obtained.toFixed(2)) : null,
      totalMax: agg.count > 0 ? Number(agg.max.toFixed(2)) : null,
      percentage:
        agg.count > 0 && agg.percentage !== null
          ? Number(agg.percentage.toFixed(2))
          : null,
      subjectsCounted: agg.count,
    };
  });

  const currentLevel =
    state.level === "10th"
      ? "class_10"
      : state.level === "12th"
        ? "class_12"
        : null;

  return { currentLevel, records };
}
