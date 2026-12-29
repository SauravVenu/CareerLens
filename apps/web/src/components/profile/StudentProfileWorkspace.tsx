"use client";

import { useCallback, useMemo, useState } from "react";
import { createInitialStudentProfile } from "@/data/mockStudentProfile";
import {
  ACADEMIC_SECTION_META,
  ATTRIBUTE_ORDER,
  createSubjectRow,
  getVisibleAcademicKeys,
  isAcademicCompletionStatusMissing,
  isSubjectRowBlank,
  validateSubjectRow,
  type AcademicSectionKey,
  type AttributeType,
  type CompletionStatus,
  type EducationLevel,
  type StudentAttributeEntry,
  type StudentProfileState,
} from "@/types/profile";
import AcademicRecordsSection from "./AcademicRecordsSection";
import BasicInfoSection from "./BasicInfoSection";
import ProfileHeader, { ProfileWelcome } from "./ProfileHeader";
import SelfDescriptionSection from "./SelfDescriptionSection";
import StudentAttributesSection from "./StudentAttributesSection";

interface StudentProfileWorkspaceProps {
  initialStudentName?: string | null;
  initialProfile?: Partial<StudentProfileState>;
}

function cloneState(state: StudentProfileState): StudentProfileState {
  return {
    fullName: state.fullName,
    level: state.level,
    board: state.board,
    about: state.about,
    acad: {
      c10: {
        ...state.acad.c10,
        rows: state.acad.c10.rows.map((row) => ({ ...row })),
      },
      c12: {
        ...state.acad.c12,
        rows: state.acad.c12.rows.map((row) => ({ ...row })),
      },
    },
    attributes: {
      strength: state.attributes.strength.map((entry) => ({ ...entry })),
      weakness: state.attributes.weakness.map((entry) => ({ ...entry })),
      interest: state.attributes.interest.map((entry) => ({ ...entry })),
      skill: state.attributes.skill.map((entry) => ({ ...entry })),
    },
  };
}

function ensureVisibleRows(state: StudentProfileState): StudentProfileState {
  const next = cloneState(state);
  for (const key of getVisibleAcademicKeys(next.level)) {
    if (next.acad[key].rows.length === 0) {
      next.acad[key].rows.push(createSubjectRow());
    }
  }
  return next;
}

function normalizeAcademicStatuses(
  state: StudentProfileState
): StudentProfileState {
  if (state.level === "12th" && state.acad.c10.completionStatus !== "completed") {
    return {
      ...state,
      acad: {
        ...state.acad,
        c10: {
          ...state.acad.c10,
          completionStatus: "completed",
        },
      },
    };
  }
  return state;
}

export default function StudentProfileWorkspace({
  initialStudentName,
  initialProfile,
}: StudentProfileWorkspaceProps) {
  const [draft, setDraft] = useState<StudentProfileState>(() =>
    normalizeAcademicStatuses(createInitialStudentProfile(initialProfile))
  );
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() =>
    JSON.stringify(draft)
  );
  const [statusMessage, setStatusMessage] = useState("");
  const [completionStatusErrors, setCompletionStatusErrors] = useState<
    Partial<Record<AcademicSectionKey, string>>
  >({});
  const [focusTargets, setFocusTargets] = useState<
    Partial<Record<AcademicSectionKey, string | null>>
  >({});
  const [resetKey, setResetKey] = useState(0);

  const visibleCompletionStatusErrors = useMemo(() => {
    const active: Partial<Record<AcademicSectionKey, string>> = {};
    for (const key of getVisibleAcademicKeys(draft.level)) {
      const message = completionStatusErrors[key];
      if (message && isAcademicCompletionStatusMissing(draft.acad[key])) {
        active[key] = message;
      }
    }
    return active;
  }, [completionStatusErrors, draft.acad, draft.level]);

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== savedSnapshot,
    [draft, savedSnapshot]
  );

  const completedCount = useMemo(() => {
    const basicOk = Boolean(draft.level && draft.board);
    const acadOk = getVisibleAcademicKeys(draft.level).some((key) => {
      const rows = draft.acad[key].rows;
      return rows.some(
        (row) =>
          !isSubjectRowBlank(row) &&
          row.marksObtained.trim() !== "" &&
          row.maxMarks.trim() !== "" &&
          !validateSubjectRow(row, rows)
      );
    });
    const aboutOk = Boolean(draft.about.trim());
    const attrOk = ATTRIBUTE_ORDER.some((type) => draft.attributes[type].length > 0);
    return [basicOk, acadOk, aboutOk, attrOk].filter(Boolean).length;
  }, [draft]);

  function handleLevelChange(nextLevel: Exclude<EducationLevel, "">) {
    setStatusMessage("");
    setCompletionStatusErrors({});
    setDraft((prev) => {
      const next = ensureVisibleRows({ ...prev, level: nextLevel });
      if (nextLevel === "12th") {
        next.acad.c10.completionStatus = "completed";
      } else if (
        nextLevel === "10th" &&
        prev.level === "12th" &&
        !prev.acad.c10.recordId
      ) {
        next.acad.c10.completionStatus = undefined;
      }
      return next;
    });
  }

  function handleBoardChange(board: string) {
    setStatusMessage("");
    setDraft((prev) => ({ ...prev, board }));
  }

  function handleChangeCompletionStatus(
    sectionKey: AcademicSectionKey,
    completionStatus: CompletionStatus
  ) {
    setStatusMessage("");
    setCompletionStatusErrors((prev) => {
      if (!prev[sectionKey]) return prev;
      const next = { ...prev };
      delete next[sectionKey];
      return next;
    });
    setDraft((prev) => {
      if (sectionKey === "c10" && prev.level === "12th") {
        return prev;
      }
      return {
        ...prev,
        acad: {
          ...prev.acad,
          [sectionKey]: {
            ...prev.acad[sectionKey],
            completionStatus,
          },
        },
      };
    });
  }

  function handleAboutChange(about: string) {
    setStatusMessage("");
    setDraft((prev) => ({ ...prev, about }));
  }

  function handleChangeRow(
    sectionKey: AcademicSectionKey,
    rowId: string,
    field: "subjectName" | "marksObtained" | "maxMarks",
    value: string
  ) {
    setStatusMessage("");
    setDraft((prev) => ({
      ...prev,
      acad: {
        ...prev.acad,
        [sectionKey]: {
          ...prev.acad[sectionKey],
          rows: prev.acad[sectionKey].rows.map((row) =>
            row.id === rowId ? { ...row, [field]: value } : row
          ),
        },
      },
    }));
  }

  function handleAddRow(sectionKey: AcademicSectionKey) {
    setStatusMessage("");
    const newRow = createSubjectRow();
    setDraft((prev) => ({
      ...prev,
      acad: {
        ...prev.acad,
        [sectionKey]: {
          ...prev.acad[sectionKey],
          rows: [...prev.acad[sectionKey].rows, newRow],
        },
      },
    }));
    setFocusTargets((prev) => ({ ...prev, [sectionKey]: newRow.id }));
  }

  function handleRemoveRow(sectionKey: AcademicSectionKey, rowId: string) {
    setStatusMessage("");
    setDraft((prev) => ({
      ...prev,
      acad: {
        ...prev.acad,
        [sectionKey]: {
          ...prev.acad[sectionKey],
          rows: prev.acad[sectionKey].rows.filter((row) => row.id !== rowId),
        },
      },
    }));
    setFocusTargets((prev) => ({ ...prev, [sectionKey]: "__add__" }));
  }

  const handleFocusHandled = useCallback((sectionKey: AcademicSectionKey) => {
    setFocusTargets((prev) => ({ ...prev, [sectionKey]: null }));
  }, []);

  function handleChangeAttributes(
    category: AttributeType,
    entries: StudentAttributeEntry[]
  ) {
    setStatusMessage("");
    setDraft((prev) => ({
      ...prev,
      attributes: {
        ...prev.attributes,
        [category]: entries,
      },
    }));
  }

  function handleSave() {
    const missingStatusErrors: Partial<Record<AcademicSectionKey, string>> = {};
    let firstMissingStatusKey: AcademicSectionKey | null = null;
    for (const key of getVisibleAcademicKeys(draft.level)) {
      if (isAcademicCompletionStatusMissing(draft.acad[key])) {
        missingStatusErrors[key] = `Please select whether ${ACADEMIC_SECTION_META[key].label} is Pursuing or Completed.`;
        if (!firstMissingStatusKey) {
          firstMissingStatusKey = key;
        }
      }
    }
    if (firstMissingStatusKey) {
      setCompletionStatusErrors(missingStatusErrors);
      setStatusMessage(
        "Please select Pursuing or Completed for your academic records before saving."
      );
      const targetId = `status-${firstMissingStatusKey}-pursuing`;
      window.setTimeout(() => {
        const selectorBtn = document.getElementById(
          targetId
        ) as HTMLButtonElement | null;
        selectorBtn?.focus();
      }, 0);
      return;
    }
    setCompletionStatusErrors({});

    for (const key of getVisibleAcademicKeys(draft.level)) {
      const rows = draft.acad[key].rows;
      for (const row of rows) {
        if (validateSubjectRow(row, rows)) {
          setStatusMessage(
            "Please correct the highlighted academic entries before saving."
          );
          window.setTimeout(() => {
            const firstInvalid = document.querySelector<HTMLInputElement>(
              ".profile-subj input[aria-invalid='true']"
            );
            firstInvalid?.focus();
          }, 0);
          return;
        }
      }
    }

    const cleaned: StudentProfileState = cloneState(draft);
    cleaned.acad.c10.rows = cleaned.acad.c10.rows.filter(
      (row) => !isSubjectRowBlank(row)
    );
    cleaned.acad.c12.rows = cleaned.acad.c12.rows.filter(
      (row) => !isSubjectRowBlank(row)
    );
    const prepared = ensureVisibleRows(cleaned);

    setDraft(prepared);
    setSavedSnapshot(JSON.stringify(prepared));
    setStatusMessage("✓ Saved for this session");
  }

  function handleDiscard() {
    const restored = JSON.parse(savedSnapshot) as StudentProfileState;
    setDraft(restored);
    setCompletionStatusErrors({});
    setStatusMessage("");
    setResetKey((prev) => prev + 1);
  }

  return (
    <div className="profile-shell">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <ProfileHeader />

      <main id="main-content" className="profile-page">
        <ProfileWelcome
          studentName={initialStudentName ?? draft.fullName}
          completedCount={completedCount}
        />

        <div>
          <BasicInfoSection
            level={draft.level}
            board={draft.board}
            onLevelChange={handleLevelChange}
            onBoardChange={handleBoardChange}
          />

          <AcademicRecordsSection
            level={draft.level}
            acad={draft.acad}
            completionStatusErrors={visibleCompletionStatusErrors}
            focusTargets={focusTargets}
            onFocusHandled={handleFocusHandled}
            onChangeCompletionStatus={handleChangeCompletionStatus}
            onChangeRow={handleChangeRow}
            onAddRow={handleAddRow}
            onRemoveRow={handleRemoveRow}
          />

          <SelfDescriptionSection
            value={draft.about}
            onChange={handleAboutChange}
          />

          <StudentAttributesSection
            key={resetKey}
            attributes={draft.attributes}
            onChangeAttributes={handleChangeAttributes}
          />
        </div>
      </main>

      <div className="profile-bar">
        <span id="profile-st" role="status">
          {statusMessage || (isDirty ? "Unsaved changes" : "No changes yet")}
        </span>
        <button
          type="button"
          className="profile-btn-plain"
          disabled={!isDirty}
          onClick={handleDiscard}
        >
          Discard
        </button>
        <button
          type="button"
          className="profile-btn-plain profile-btn-save"
          disabled={!isDirty}
          onClick={handleSave}
        >
          Save profile
        </button>
      </div>
    </div>
  );
}
