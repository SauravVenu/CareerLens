"use client";

import { useEffect, useRef } from "react";
import {
  MAX_MARKS_VALUE,
  PARTIAL_ROW_NOTE,
  isSubjectRowPartial,
  validateSubjectRow,
  type AcademicSectionKey,
  type SubjectRow,
} from "@/types/profile";

const MAX_SUBJECT_NAME_LENGTH = 120;

interface SubjectMarksEditorProps {
  sectionKey: AcademicSectionKey;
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

export default function SubjectMarksEditor({
  sectionKey,
  rows,
  focusRowId,
  onFocusHandled,
  onChangeRow,
  onAddRow,
  onRemoveRow,
}: SubjectMarksEditorProps) {
  const rowInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const addBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!focusRowId) return;
    if (focusRowId === "__add__") {
      addBtnRef.current?.focus();
    } else {
      rowInputRefs.current[focusRowId]?.focus();
    }
    onFocusHandled();
  }, [focusRowId, onFocusHandled]);

  return (
    <>
      {rows.length > 0 ? (
        <>
          <div className="profile-subj head" aria-hidden="true">
            <span>Subject name</span>
            <span>Marks obtained</span>
            <span>Maximum marks</span>
            <span />
          </div>

          {rows.map((row, index) => {
            const error = validateSubjectRow(row, rows);
            const partial = isSubjectRowPartial(row, rows);
            const isNameInvalid = Boolean(error?.bad.includes("n"));
            const isObtainedInvalid = Boolean(error?.bad.includes("o"));
            const isMaxInvalid = Boolean(error?.bad.includes("m"));
            const trimmedName = row.subjectName.trim();
            const errId = `subj-err-${sectionKey}-${row.id}`;
            const noteId = `subj-note-${sectionKey}-${row.id}`;
            const nameCountId = `subj-name-count-${sectionKey}-${row.id}`;
            const isNameNearLimit = row.subjectName.length >= 110;
            const nameDescribedBy = [isNameInvalid ? errId : "", nameCountId]
              .filter(Boolean)
              .join(" ");
            const obtainedDescribedBy =
              [isObtainedInvalid ? errId : "", partial ? noteId : ""]
                .filter(Boolean)
                .join(" ") || undefined;
            const maxDescribedBy =
              [isMaxInvalid ? errId : "", partial ? noteId : ""]
                .filter(Boolean)
                .join(" ") || undefined;

            return (
              <div
                key={row.id}
                className="profile-subj"
                data-row={row.id}
                data-sec={sectionKey}
              >
                <label className="profile-label profile-subj-field">
                  <span aria-hidden="true">Subject name</span>
                  <input
                    ref={(el) => {
                      rowInputRefs.current[row.id] = el;
                    }}
                    type="text"
                    className="profile-control"
                    maxLength={MAX_SUBJECT_NAME_LENGTH}
                    autoComplete="off"
                    placeholder="e.g. Mathematics"
                    aria-label={`Subject name, subject ${index + 1}`}
                    aria-invalid={isNameInvalid || undefined}
                    aria-describedby={nameDescribedBy}
                    value={row.subjectName}
                    onChange={(event) =>
                      onChangeRow(row.id, "subjectName", event.target.value)
                    }
                  />
                  <small
                    id={nameCountId}
                    className={
                      isNameNearLimit
                        ? "profile-char-count near-limit"
                        : "profile-char-count"
                    }
                    aria-live={isNameNearLimit ? "polite" : "off"}
                  >
                    {row.subjectName.length} / {MAX_SUBJECT_NAME_LENGTH}
                  </small>
                </label>

                <label className="profile-label profile-subj-field">
                  <span aria-hidden="true">Marks obtained</span>
                  <input
                    type="number"
                    min={0}
                    max={MAX_MARKS_VALUE}
                    step="0.01"
                    inputMode="decimal"
                    className="profile-control"
                    placeholder="e.g. 85"
                    aria-label={`Marks obtained, subject ${index + 1}`}
                    aria-invalid={isObtainedInvalid || undefined}
                    aria-describedby={obtainedDescribedBy}
                    value={row.marksObtained}
                    onChange={(event) =>
                      onChangeRow(row.id, "marksObtained", event.target.value)
                    }
                  />
                </label>

                <label className="profile-label profile-subj-field">
                  <span aria-hidden="true">Maximum marks</span>
                  <input
                    type="number"
                    min={0}
                    max={MAX_MARKS_VALUE}
                    step="0.01"
                    inputMode="decimal"
                    className="profile-control"
                    placeholder="e.g. 100"
                    aria-label={`Maximum marks, subject ${index + 1}`}
                    aria-invalid={isMaxInvalid || undefined}
                    aria-describedby={maxDescribedBy}
                    value={row.maxMarks}
                    onChange={(event) =>
                      onChangeRow(row.id, "maxMarks", event.target.value)
                    }
                  />
                </label>

                <button
                  type="button"
                  className="profile-rm"
                  onClick={() => onRemoveRow(row.id)}
                  aria-label={`Remove subject ${index + 1}${
                    trimmedName ? `: ${trimmedName}` : ""
                  }`}
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>

                <p id={errId} className="profile-rerr" aria-live="polite">
                  {error ? error.message : ""}
                </p>
                <p id={noteId} className="profile-rnote">
                  {partial ? PARTIAL_ROW_NOTE : ""}
                </p>
              </div>
            );
          })}
        </>
      ) : (
        <p className="profile-hint">No subjects added yet.</p>
      )}

      <div className="profile-afoot">
        <button
          ref={addBtnRef}
          type="button"
          className="profile-btn"
          onClick={onAddRow}
        >
          ＋ Add Subject
        </button>
      </div>
    </>
  );
}
