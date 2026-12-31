"use client";

import Link from "next/link";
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
  isSaving: externalIsSaving = false,
}: StudentProfileWorkspaceProps) {
  const router = useRouter();
  const { status: authStatus, user, refreshAuthMe, signOut } = useAuth();

  const [draft, setDraft] = useState<StudentProfileState>(() => {
    const seededFullName =
      initialProfile?.fullName ??
      (initialStudentName?.trim().replace(/\s+/g, " ") || "");
    return normalizeAcademicStatuses(
      createInitialStudentProfile({
        ...initialProfile,
        fullName: seededFullName,
      })
    );
  });
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() =>
    JSON.stringify(draft)
  );
  const [profileExists, setProfileExists] = useState(false);
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [internalLoadError, setInternalLoadError] = useState("");
  const [internalIsSaving, setInternalIsSaving] = useState(false);
  const [internalSaveError, setInternalSaveError] = useState("");
  const isSaving = externalIsSaving || internalIsSaving;
  const activeLoadError = loadError || internalLoadError;
  const activeSaveError = saveError || internalSaveError;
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
  const hasLoadedRef = useRef(false);

  const fetchPersistedProfile = useCallback(async () => {
    setIsLoadingProfile(true);
    setInternalLoadError("");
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
      setInternalLoadError(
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

  async function handleSave() {
    if (isSaving || isLoadingProfile) return;
    setInternalSaveError("");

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
    const previousSaved = JSON.parse(savedSnapshot) as StudentProfileState;

    setInternalIsSaving(true);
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
      setInternalSaveError(message);
      setStatusMessage("");
    } finally {
      setInternalIsSaving(false);
    }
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

        {isLoadingProfile && (
          <p className="profile-done" role="status" aria-live="polite">
            Loading your saved profile...
          </p>
        )}

        {activeLoadError && (
          <div className="profile-save-error" role="alert">
            <span>{activeLoadError}</span>
            <button
              type="button"
              className="profile-btn-plain"
              onClick={() => void fetchPersistedProfile()}
            >
              Retry
            </button>
          </div>
        )}

        {activeSaveError && (
          <div className="profile-save-error" role="alert">
            <span>{activeSaveError}</span>
            <button
              type="button"
              className="profile-btn-plain"
              onClick={onRetrySave ?? (() => void handleSave())}
            >
              Retry
            </button>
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
            : activeSaveError ||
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
          aria-busy={isSaving || undefined}
          onClick={() => void handleSave()}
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
