"use client";

import {
  ACADEMIC_SECTION_META,
  calculateSectionAggregate,
  formatNumber,
  type AcademicSectionKey,
  type CompletionStatus,
  type SubjectRow,
} from "@/types/profile";
import SubjectMarksEditor from "./SubjectMarksEditor";

interface AcademicRecordCardProps {
  sectionKey: AcademicSectionKey;
  showRoleBadge: boolean;
  completionStatus?: CompletionStatus;
  isStatusLockedToCompleted?: boolean;
  completionStatusError?: string;
  serverOverallPercentage?: string | null;
  rows: SubjectRow[];
  focusRowId: string | null;
  onFocusHandled: () => void;
  onChangeCompletionStatus: (status: CompletionStatus) => void;
  onChangeRow: (
    rowId: string,
    field: "subjectName" | "marksObtained" | "maxMarks",
    value: string
  ) => void;
  onAddRow: () => void;
  onRemoveRow: (rowId: string) => void;
}

function parseServerPercentage(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0 || value > 100) return null;
  return value;
}

export default function AcademicRecordCard({
  sectionKey,
  showRoleBadge,
  completionStatus,
  isStatusLockedToCompleted = false,
  completionStatusError,
  serverOverallPercentage,
  rows,
  focusRowId,
  onFocusHandled,
  onChangeCompletionStatus,
  onChangeRow,
  onAddRow,
  onRemoveRow,
}: AcademicRecordCardProps) {
  const meta = ACADEMIC_SECTION_META[sectionKey];
  const agg = calculateSectionAggregate(rows);
  const parsedServerPct = parseServerPercentage(serverOverallPercentage);
  const formattedServerPct =
    parsedServerPct !== null ? serverOverallPercentage!.trim() : null;

  return (
    <div
      className={showRoleBadge ? `profile-acard ${meta.role}` : "profile-acard"}
      id={`sec-${sectionKey}`}
    >
      <div className="profile-chead">
        <h3>
          {meta.label} records
          {showRoleBadge && (
            <>
              {" "}
              <span className={`profile-badge ${meta.role}`}>{meta.badge}</span>
            </>
          )}
        </h3>

        {isStatusLockedToCompleted ? (
          <span
            id={`status-${sectionKey}`}
            className="profile-status-fixed"
            aria-label={`${meta.label} status: Completed`}
          >
            Completed
          </span>
        ) : (
          <div
            id={`status-${sectionKey}`}
            className={
              completionStatusError
                ? "profile-status-group invalid"
                : "profile-status-group"
            }
            role="group"
            aria-label={`${meta.label} completion status`}
          >
            <button
              id={`status-${sectionKey}-pursuing`}
              type="button"
              className="profile-opt profile-status-opt"
              aria-pressed={completionStatus === "pursuing"}
              aria-describedby={
                completionStatusError ? `status-err-${sectionKey}` : undefined
              }
              onClick={() => onChangeCompletionStatus("pursuing")}
            >
              Pursuing
            </button>
            <button
              id={`status-${sectionKey}-completed`}
              type="button"
              className="profile-opt profile-status-opt"
              aria-pressed={completionStatus === "completed"}
              aria-describedby={
                completionStatusError ? `status-err-${sectionKey}` : undefined
              }
              onClick={() => onChangeCompletionStatus("completed")}
            >
              Completed
            </button>
          </div>
        )}
      </div>

      {!isStatusLockedToCompleted && completionStatusError && (
        <p
          id={`status-err-${sectionKey}`}
          className="profile-status-err"
          role="alert"
        >
          {completionStatusError}
        </p>
      )}

      {showRoleBadge && <p className="profile-hint profile-acard-sub">{meta.sub}</p>}

      <SubjectMarksEditor
        sectionKey={sectionKey}
        rows={rows}
        focusRowId={focusRowId}
        onFocusHandled={onFocusHandled}
        onChangeRow={onChangeRow}
        onAddRow={onAddRow}
        onRemoveRow={onRemoveRow}
      />

      <div className="profile-agg" id={`agg-${sectionKey}`} aria-live="polite">
        {agg.count > 0 && agg.percentage !== null ? (
          <>
            <span>
              Total{" "}
              <b>
                {formatNumber(agg.obtained)} / {formatNumber(agg.max)}
              </b>
            </span>
            <span>
              Aggregate <b>{formatNumber(agg.percentage)}%</b>
            </span>
            <span className="profile-meter" aria-hidden="true">
              <i style={{ width: `${Math.min(100, agg.percentage)}%` }} />
            </span>
            {parsedServerPct !== null &&
              formatNumber(parsedServerPct) !== formatNumber(agg.percentage) && (
                <span className="profile-hint profile-agg-saved">
                  Saved aggregate: <b>{formattedServerPct}%</b>
                </span>
              )}
          </>
        ) : parsedServerPct !== null ? (
          <>
            <span>
              Saved aggregate <b>{formattedServerPct}%</b>
            </span>
            <span className="profile-meter" aria-hidden="true">
              <i style={{ width: `${Math.min(100, parsedServerPct)}%` }} />
            </span>
          </>
        ) : (
          <span className="profile-hint">
            The aggregate appears once you enter marks obtained and maximum marks. You can leave them empty for now.
          </span>
        )}
      </div>
    </div>
  );
}
