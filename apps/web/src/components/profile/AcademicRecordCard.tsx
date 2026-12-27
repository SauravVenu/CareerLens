"use client";

import {
  ACADEMIC_SECTION_META,
  calculateSectionAggregate,
  formatNumber,
  type AcademicSectionKey,
  type SubjectRow,
} from "@/types/profile";
import SubjectMarksEditor from "./SubjectMarksEditor";

interface AcademicRecordCardProps {
  sectionKey: AcademicSectionKey;
  showRoleBadge: boolean;
  rows: SubjectRow[];
  focusRowId: string | null;
  onFocusHandled: () => void;
  onChangeRow: (
    rowId: string,
    field: "subjectName" | "marksObtained" | "maxMarks",
    value: string
  ) => void;
  onAddRow: () => void;
  onRemoveRow: (rowId: string) => void;
}

export default function AcademicRecordCard({
  sectionKey,
  showRoleBadge,
  rows,
  focusRowId,
  onFocusHandled,
  onChangeRow,
  onAddRow,
  onRemoveRow,
}: AcademicRecordCardProps) {
  const meta = ACADEMIC_SECTION_META[sectionKey];
  const agg = calculateSectionAggregate(rows);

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
      </div>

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
