"use client";

import {
  getVisibleAcademicKeys,
  type AcademicSectionData,
  type AcademicSectionKey,
  type CompletionStatus,
  type EducationLevel,
} from "@/types/profile";
import AcademicRecordCard from "./AcademicRecordCard";

interface AcademicRecordsSectionProps {
  level: EducationLevel;
  acad: Record<AcademicSectionKey, AcademicSectionData>;
  completionStatusErrors?: Partial<Record<AcademicSectionKey, string>>;
  focusTargets: Partial<Record<AcademicSectionKey, string | null>>;
  onFocusHandled: (sectionKey: AcademicSectionKey) => void;
  onChangeCompletionStatus: (
    sectionKey: AcademicSectionKey,
    status: CompletionStatus
  ) => void;
  onChangeRow: (
    sectionKey: AcademicSectionKey,
    rowId: string,
    field: "subjectName" | "marksObtained" | "maxMarks",
    value: string
  ) => void;
  onAddRow: (sectionKey: AcademicSectionKey) => void;
  onRemoveRow: (sectionKey: AcademicSectionKey, rowId: string) => void;
}

export default function AcademicRecordsSection({
  level,
  acad,
  completionStatusErrors,
  focusTargets,
  onFocusHandled,
  onChangeCompletionStatus,
  onChangeRow,
  onAddRow,
  onRemoveRow,
}: AcademicRecordsSectionProps) {
  const visibleKeys = getVisibleAcademicKeys(level);
  const showRoleBadge = level === "12th";

  return (
    <section
      id="acad"
      className="profile-section"
      aria-labelledby="acad-heading"
    >
      <h2 id="acad-heading">Academic records</h2>
      <p className="profile-lead">
        Add your subject-wise marks. If you don&apos;t have some marks yet, leave them empty and update them anytime.
      </p>

      <div className="profile-acadgrid">
        <div className="profile-reassure" role="note" aria-labelledby="rn-h">
          <div className="profile-reassure-in">
            <span className="profile-reassure-ic" aria-hidden="true">
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
              </svg>
            </span>
            <h3 id="rn-h">
              <b>NOTE</b> &ndash; Marks Not Published Yet?
            </h3>
            <p>
              If your final examination results have not been published, you can enter your estimated marks based on your preparation or recent pre-board examinations. You can update them once your official results are available.
            </p>
          </div>
        </div>

        <div className="profile-acadmain">
          {visibleKeys.length > 0 ? (
            visibleKeys.map((key) => {
              const isStatusLockedToCompleted = level === "12th" && key === "c10";
              return (
                <AcademicRecordCard
                  key={key}
                  sectionKey={key}
                  showRoleBadge={showRoleBadge}
                  isStatusLockedToCompleted={isStatusLockedToCompleted}
                  completionStatus={
                    isStatusLockedToCompleted
                      ? "completed"
                      : acad[key].completionStatus
                  }
                  completionStatusError={completionStatusErrors?.[key]}
                  serverOverallPercentage={acad[key].serverOverallPercentage}
                  rows={acad[key].rows}
                  focusRowId={focusTargets[key] ?? null}
                  onFocusHandled={() => onFocusHandled(key)}
                  onChangeCompletionStatus={(status) =>
                    onChangeCompletionStatus(key, status)
                  }
                  onChangeRow={(rowId, field, value) =>
                    onChangeRow(key, rowId, field, value)
                  }
                  onAddRow={() => onAddRow(key)}
                  onRemoveRow={(rowId) => onRemoveRow(key, rowId)}
                />
              );
            })
          ) : (
            <p className="profile-hint">
              Select your current education level above to see the academic records you can add.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
