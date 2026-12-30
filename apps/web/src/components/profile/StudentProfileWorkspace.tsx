"use client";

import Link from "next/link";
import { useCallback, useMemo, useRef, useState } from "react";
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
import StudentAttributesSection, {
  type StudentAttributesSectionHandle,
} from "./StudentAttributesSection";

const UNFINISHED_ATTRIBUTE_EDIT_MESSAGE =
  "Please click Done or Cancel on your unfinished attribute edit before saving.";

export interface StudentProfileWorkspaceProps {
  initialStudentName?: string | null;
  initialProfile?: Partial<StudentProfileState>;
  /** Optional presentational auth state slot for future auth wiring (defaults to "signed-in"). */
  authState?: "loading" | "signed-out" | "signed-in";
  /** Optional profile loading state slot for future API wiring. */
  isLoading?: boolean;
  /** Optional profile load error banner slot for future API wiring. */
  loadError?: string | null;
  /** Optional retry handler for load errors. */
  onRetryLoad?: () => void;
  /** Optional save error banner slot for future API wiring. */
  saveError?: string | null;
  /** Optional retry handler for save errors. */
  onRetrySave?: () => void;
  /** Optional saving state slot for future API wiring. */
  isSaving?: boolean;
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
  authState = "signed-in",
  isLoading = false,
  loadError = null,
  onRetryLoad,
  saveError = null,
  onRetrySave,
  isSaving = false,
}: StudentProfileWorkspaceProps) {
  const [draft, setDraft] = useState<StudentProfileState>(() =>
    normalizeAcademicStatuses(createInitialStudentProfile(initialProfile))
  );
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() =>
    JSON.stringify(draft)
  );
  const [statusMessage, setStatusMessage] = useState("");
  const [hasUnfinishedAttributeEdits, setHasUnfinishedAttributeEdits] =
    useState(false);
  const [completionStatusErrors, setCompletionStatusErrors] = useState<
    Partial<Record<AcademicSectionKey, string>>
  >({});
  const [focusTargets, setFocusTargets] = useState<
    Partial<Record<AcademicSectionKey, string | null>>
  >({});
  const [resetKey, setResetKey] = useState(0);

  const attributesRef = useRef<StudentAttributesSectionHandle | null>(null);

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
    () =>
      JSON.stringify(draft) !== savedSnapshot || hasUnfinishedAttributeEdits,
    [draft, savedSnapshot, hasUnfinishedAttributeEdits]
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

  const handleUnfinishedAttributeEditsChange = useCallback(
    (hasUnfinished: boolean) => {
      setHasUnfinishedAttributeEdits(hasUnfinished);
      if (!hasUnfinished) {
        setStatusMessage((prev) =>
          prev === UNFINISHED_ATTRIBUTE_EDIT_MESSAGE ? "" : prev
        );
      }
    },
    []
  );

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
    if (isSaving) return;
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

    if (attributesRef.current?.focusFirstUnfinishedEdit()) {
      setStatusMessage(UNFINISHED_ATTRIBUTE_EDIT_MESSAGE);
      return;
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
    if (isSaving) return;
    const restored = JSON.parse(savedSnapshot) as StudentProfileState;
    setDraft(restored);
    setHasUnfinishedAttributeEdits(false);
    setCompletionStatusErrors({});
    setStatusMessage("");
    setResetKey((prev) => prev + 1);
  }

  if (authState === "loading") {
    return (
      <div className="profile-shell">
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <ProfileHeader />
        <main id="main-content" className="profile-page">
          <section
            className="profile-section profile-state-card"
            role="status"
            aria-live="polite"
            aria-busy="true"
          >
            <span className="profile-spinner" aria-hidden="true" />
            <h1>Checking your account session...</h1>
            <p className="profile-hint">Please wait a moment while we prepare your profile.</p>
          </section>
        </main>
      </div>
    );
  }

  if (authState === "signed-out") {
    return (
      <div className="profile-shell">
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <ProfileHeader />
        <main id="main-content" className="profile-page">
          <section
            className="profile-section profile-state-card"
            aria-labelledby="profile-signed-out-heading"
          >
            <h1 id="profile-signed-out-heading">Sign in to view your profile</h1>
            <p className="profile-hint">
              Log in or create a CareerLens account to save and manage your student profile.
            </p>
            <div className="profile-state-actions">
              <Link href="/login" className="profile-btn-plain profile-btn-save profile-state-link">
                Log in
              </Link>
              <Link href="/signup" className="profile-btn-plain profile-state-link">
                Create account
              </Link>
            </div>
          </section>
        </main>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="profile-shell">
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <ProfileHeader />
        <main id="main-content" className="profile-page">
          <section
            className="profile-section profile-state-card"
            role="status"
            aria-live="polite"
            aria-busy="true"
          >
            <span className="profile-spinner" aria-hidden="true" />
            <h1>Loading your student profile...</h1>
            <p className="profile-hint">Your details will appear in a moment.</p>
          </section>
        </main>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="profile-shell">
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <ProfileHeader />
        <main id="main-content" className="profile-page">
          <section className="profile-section profile-state-card" role="alert">
            <h1>Could not load your profile</h1>
            <p className="profile-hint">{loadError}</p>
            {onRetryLoad && (
              <div className="profile-state-actions">
                <button
                  type="button"
                  className="profile-btn-plain profile-btn-save"
                  onClick={onRetryLoad}
                >
                  Try again
                </button>
              </div>
            )}
          </section>
        </main>
      </div>
    );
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

        {saveError && (
          <div className="profile-save-error" role="alert">
            <span>{saveError}</span>
            {onRetrySave && (
              <button
                type="button"
                className="profile-btn-plain"
                onClick={onRetrySave}
              >
                Retry
              </button>
            )}
          </div>
        )}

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
            ref={attributesRef}
            attributes={draft.attributes}
            onChangeAttributes={handleChangeAttributes}
            onUnfinishedEditsChange={handleUnfinishedAttributeEditsChange}
          />
        </div>
      </main>

      <div className="profile-bar">
        <span id="profile-st" role="status" aria-live="polite">
          {isSaving
            ? "Saving..."
            : statusMessage || (isDirty ? "Unsaved changes" : "No changes yet")}
        </span>
        <button
          type="button"
          className="profile-btn-plain"
          disabled={!isDirty || isSaving}
          onClick={handleDiscard}
        >
          Discard
        </button>
        <button
          type="button"
          className="profile-btn-plain profile-btn-save"
          disabled={!isDirty || isSaving}
          aria-busy={isSaving || undefined}
          onClick={handleSave}
        >
          {isSaving ? (
            <span className="profile-btn-inner">
              <span className="profile-spinner profile-spinner-sm" aria-hidden="true" />
              <span>Saving...</span>
            </span>
          ) : (
            "Save profile"
          )}
        </button>
      </div>
    </div>
  );
}
