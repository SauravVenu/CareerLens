"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { createInitialStudentProfile } from "@/data/mockStudentProfile";
import {
  AcademicsServiceError,
  loadAcademicRecords,
  syncAcademicRecords,
} from "@/lib/academicsService";
import {
  AttributesServiceError,
  loadStudentAttributes,
  syncStudentAttributes,
} from "@/lib/attributesService";
import {
  applyProfileResponseToState,
  extractSignupFullName,
  loadStudentProfile,
  ProfileServiceError,
  saveStudentProfile,
} from "@/lib/profileService";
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

export default function StudentProfileWorkspace({
  initialStudentName,
  initialProfile,
}: StudentProfileWorkspaceProps) {
  const router = useRouter();
  const { status: authStatus, user, refreshAuthMe, signOut } = useAuth();

  const [draft, setDraft] = useState<StudentProfileState>(() => {
    const seededFullName =
      initialProfile?.fullName ??
      (initialStudentName?.trim().replace(/\s+/g, " ") || "");
    return createInitialStudentProfile({
      ...initialProfile,
      fullName: seededFullName,
    });
  });
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() =>
    JSON.stringify(draft)
  );
  const [profileExists, setProfileExists] = useState(false);
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [completionStatusErrors, setCompletionStatusErrors] = useState<
    Partial<Record<AcademicSectionKey, string>>
  >({});
  const [focusTargets, setFocusTargets] = useState<
    Partial<Record<AcademicSectionKey, string | null>>
  >({});
  const [resetKey, setResetKey] = useState(0);
  const hasLoadedRef = useRef(false);

  const fetchPersistedProfile = useCallback(async () => {
    setIsLoadingProfile(true);
    setLoadError("");
    try {
      const { profile } = await loadStudentProfile();
      if (profile) {
        setProfileExists(true);
        const [attributes, acad] = await Promise.all([
          loadStudentAttributes(),
          loadAcademicRecords(),
        ]);
        setDraft((prev) => {
          const merged = ensureVisibleRows({
            ...applyProfileResponseToState(prev, profile),
            attributes,
            acad,
          });
          setSavedSnapshot(JSON.stringify(merged));
          return merged;
        });
      } else {
        setProfileExists(false);
        const signupName = extractSignupFullName(
          user?.user_metadata as Record<string, unknown> | undefined
        );
        if (signupName) {
          setDraft((prev) => {
            if (prev.fullName?.trim()) return prev;
            const seeded = { ...prev, fullName: signupName };
            setSavedSnapshot(JSON.stringify(seeded));
            return seeded;
          });
        }
      }
    } catch (err) {
      if (
        (err instanceof ProfileServiceError ||
          err instanceof AttributesServiceError ||
          err instanceof AcademicsServiceError) &&
        err.code === "SESSION_EXPIRED"
      ) {
        await signOut();
        router.replace("/login?next=/profile");
        return;
      }
      setLoadError(
        err instanceof Error
          ? err.message
          : "Unable to load your profile. Please try again."
      );
    } finally {
      setIsLoadingProfile(false);
    }
  }, [router, signOut, user]);

  useEffect(() => {
    if (authStatus !== "authenticated" || hasLoadedRef.current) return;
    hasLoadedRef.current = true;
    void fetchPersistedProfile();
  }, [authStatus, fetchPersistedProfile]);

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

  function handleFullNameChange(fullName: string) {
    setStatusMessage("");
    setDraft((prev) => ({ ...prev, fullName }));
  }

  function handleLevelChange(nextLevel: Exclude<EducationLevel, "">) {
    setStatusMessage("");
    setCompletionStatusErrors({});
    setDraft((prev) => ensureVisibleRows({ ...prev, level: nextLevel }));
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
    setDraft((prev) => ({
      ...prev,
      acad: {
        ...prev.acad,
        [sectionKey]: {
          ...prev.acad[sectionKey],
          completionStatus,
        },
      },
    }));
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

  async function handleSave() {
    if (isSaving || isLoadingProfile) return;
    setSaveError("");

    if (!(draft.fullName ?? "").trim()) {
      setStatusMessage("Please enter your full name before saving.");
      window.setTimeout(() => {
        const fullNameInput = document.getElementById(
          "profile-full-name"
        ) as HTMLInputElement | null;
        fullNameInput?.focus();
      }, 0);
      return;
    }

    if (draft.level !== "10th" && draft.level !== "12th") {
      setStatusMessage(
        "Please select your current education level (Class 10 or Class 12) before saving."
      );
      return;
    }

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
    const previousSaved = JSON.parse(savedSnapshot) as StudentProfileState;

    setIsSaving(true);
    setStatusMessage("Saving profile...");
    try {
      const result = await saveStudentProfile({
        exists: profileExists,
        previous: previousSaved,
        next: prepared,
      });

      if (result.created || result.profile) {
        setProfileExists(true);
        void refreshAuthMe();
      }

      const attrSync = await syncStudentAttributes({
        previous: previousSaved.attributes,
        next: prepared.attributes,
      });

      // Immediately preserve synced attribute serverIds in draft and savedSnapshot
      // so a subsequent academic sync failure + retry will not re-POST them.
      const savedAfterAttributes: StudentProfileState = {
        ...previousSaved,
        attributes: attrSync.attributes,
      };
      setDraft((prev) => ({
        ...prev,
        attributes: attrSync.attributes,
      }));
      setSavedSnapshot(JSON.stringify(savedAfterAttributes));

      const acadSync = await syncAcademicRecords({
        visibleKeys: getVisibleAcademicKeys(prepared.level),
        previous: previousSaved.acad,
        next: prepared.acad,
      });

      const nextState: StudentProfileState = ensureVisibleRows({
        ...(result.profile
          ? applyProfileResponseToState(prepared, result.profile)
          : prepared),
        attributes: attrSync.attributes,
        acad: acadSync.sections,
      });

      const hasAttrChanges =
        attrSync.createdCount > 0 ||
        attrSync.updatedCount > 0 ||
        attrSync.deletedCount > 0;

      setDraft(nextState);
      setSavedSnapshot(JSON.stringify(nextState));
      setStatusMessage(
        result.created
          ? "✓ Profile created and saved"
          : result.updated || hasAttrChanges || acadSync.mutated
            ? "✓ Profile, attributes, and academics saved"
            : "✓ No server changes needed"
      );
    } catch (err) {
      if (err instanceof AcademicsServiceError && err.partialSections) {
        setDraft((prev) =>
          ensureVisibleRows({ ...prev, acad: err.partialSections! })
        );
      }
      if (
        (err instanceof ProfileServiceError ||
          err instanceof AttributesServiceError ||
          err instanceof AcademicsServiceError) &&
        err.code === "SESSION_EXPIRED"
      ) {
        await signOut();
        router.replace("/login?next=/profile");
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : "Unable to save your profile. Please try again.";
      setSaveError(message);
      setStatusMessage("");
    } finally {
      setIsSaving(false);
    }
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
      <ProfileHeader />

      <main className="profile-page">
        <ProfileWelcome
          studentName={draft.fullName?.trim() ? draft.fullName : initialStudentName}
          completedCount={completedCount}
        />

        {isLoadingProfile && (
          <p className="profile-done" role="status" aria-live="polite">
            Loading your saved profile...
          </p>
        )}

        {loadError && (
          <div
            role="alert"
            style={{
              marginBottom: "1rem",
              padding: "0.75rem 1rem",
              borderRadius: "10px",
              background: "#fff1f2",
              border: "1px solid #fecdd3",
              color: "#9f1239",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.75rem",
            }}
          >
            <span>{loadError}</span>
            <button
              type="button"
              className="profile-btn-plain"
              onClick={() => void fetchPersistedProfile()}
            >
              Retry
            </button>
          </div>
        )}

        <div>
          <BasicInfoSection
            fullName={draft.fullName ?? ""}
            level={draft.level}
            board={draft.board}
            onFullNameChange={handleFullNameChange}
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
          {saveError ||
            statusMessage ||
            (isDirty ? "Unsaved changes" : "No changes yet")}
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
          disabled={!isDirty || isSaving || isLoadingProfile}
          onClick={() => void handleSave()}
        >
          {isSaving ? "Saving..." : "Save profile"}
        </button>
      </div>
    </div>
  );
}
