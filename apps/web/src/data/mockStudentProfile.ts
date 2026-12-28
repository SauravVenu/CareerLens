import {
  createSubjectRow,
  getVisibleAcademicKeys,
  type StudentProfileState,
} from "@/types/profile";

export function createInitialStudentProfile(
  existing?: Partial<StudentProfileState>
): StudentProfileState {
  const state: StudentProfileState = {
    fullName: existing?.fullName,
    level: existing?.level ?? "",
    board: existing?.board ?? "",
    about: existing?.about ?? "",
    acad: {
      c10: {
        recordId: existing?.acad?.c10?.recordId,
        completionStatus: existing?.acad?.c10?.completionStatus,
        stream: existing?.acad?.c10?.stream,
        boardOrCurriculum: existing?.acad?.c10?.boardOrCurriculum,
        academicYear: existing?.acad?.c10?.academicYear,
        serverOverallPercentage: existing?.acad?.c10?.serverOverallPercentage,
        rows: existing?.acad?.c10?.rows
          ? existing.acad.c10.rows.map((row) => ({ ...row }))
          : [],
      },
      c12: {
        recordId: existing?.acad?.c12?.recordId,
        completionStatus: existing?.acad?.c12?.completionStatus,
        stream: existing?.acad?.c12?.stream,
        boardOrCurriculum: existing?.acad?.c12?.boardOrCurriculum,
        academicYear: existing?.acad?.c12?.academicYear,
        serverOverallPercentage: existing?.acad?.c12?.serverOverallPercentage,
        rows: existing?.acad?.c12?.rows
          ? existing.acad.c12.rows.map((row) => ({ ...row }))
          : [],
      },
    },
    attributes: {
      strength: existing?.attributes?.strength
        ? existing.attributes.strength.map((entry) => ({ ...entry }))
        : [],
      weakness: existing?.attributes?.weakness
        ? existing.attributes.weakness.map((entry) => ({ ...entry }))
        : [],
      interest: existing?.attributes?.interest
        ? existing.attributes.interest.map((entry) => ({ ...entry }))
        : [],
      skill: existing?.attributes?.skill
        ? existing.attributes.skill.map((entry) => ({ ...entry }))
        : [],
    },
  };

  for (const key of getVisibleAcademicKeys(state.level)) {
    if (state.acad[key].rows.length === 0) {
      state.acad[key].rows.push(createSubjectRow());
    }
  }

  return state;
}
