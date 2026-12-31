"use client";

import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type Ref,
} from "react";
import {
  ATTRIBUTE_META,
  ATTRIBUTE_ORDER,
  createLocalId,
  type AttributeType,
  type StudentAttributeEntry,
} from "@/types/profile";

export interface StudentAttributesSectionHandle {
  focusFirstUnfinishedEdit: () => boolean;
}

interface StudentAttributesSectionProps {
  ref?: Ref<StudentAttributesSectionHandle>;
  attributes: Record<AttributeType, StudentAttributeEntry[]>;
  onChangeAttributes: (
    category: AttributeType,
    entries: StudentAttributeEntry[]
  ) => void;
  onUnfinishedEditsChange?: (hasUnfinished: boolean) => void;
}

const MAX_ATTRIBUTE_LABEL_LENGTH = 120;
const MAX_ATTRIBUTE_NOTES_LENGTH = 1000;

interface PendingInput {
  label: string;
  notes: string;
}

interface EditSession {
  entryId: string;
  draft: PendingInput;
  error: string;
}

function normalizeLabel(value: string): string {
  return value.trim().toLowerCase();
}

function getActiveEditForCategory(
  editSessions: Partial<Record<AttributeType, EditSession>>,
  attributes: Record<AttributeType, StudentAttributeEntry[]>,
  category: AttributeType
): EditSession | undefined {
  const session = editSessions[category];
  if (!session) return undefined;
  return attributes[category].some((entry) => entry.id === session.entryId)
    ? session
    : undefined;
}

export default function StudentAttributesSection({
  ref,
  attributes,
  onChangeAttributes,
  onUnfinishedEditsChange,
}: StudentAttributesSectionProps) {
  const [activeTab, setActiveTab] = useState<AttributeType>("strength");
  const [editSessions, setEditSessions] = useState<
    Partial<Record<AttributeType, EditSession>>
  >({});
  const [addError, setAddError] = useState("");
  const [pending, setPending] = useState<Partial<Record<AttributeType, PendingInput>>>({});

  const tabRefs = useRef<Partial<Record<AttributeType, HTMLButtonElement | null>>>({});
  const labelInputRef = useRef<HTMLInputElement | null>(null);
  const editLabelInputRef = useRef<HTMLInputElement | null>(null);

  const meta = ATTRIBUTE_META[activeTab];
  const entries = attributes[activeTab];
  const currentPending = pending[activeTab] ?? { label: "", notes: "" };
  const activeEdit = getActiveEditForCategory(editSessions, attributes, activeTab);
  const hasUnfinishedEdits = ATTRIBUTE_ORDER.some((category) =>
    Boolean(getActiveEditForCategory(editSessions, attributes, category))
  );

  useEffect(() => {
    onUnfinishedEditsChange?.(hasUnfinishedEdits);
  }, [hasUnfinishedEdits, onUnfinishedEditsChange]);

  useImperativeHandle(ref, () => ({
    focusFirstUnfinishedEdit() {
      const firstCategory = ATTRIBUTE_ORDER.find((category) =>
        Boolean(getActiveEditForCategory(editSessions, attributes, category))
      );
      if (!firstCategory) return false;
      setEditSessions((prev) => {
        const current = prev[firstCategory];
        if (!current) return prev;
        return {
          ...prev,
          [firstCategory]: {
            ...current,
            error:
              current.error ||
              "Click Done to save this edit or Cancel to discard it before saving your profile.",
          },
        };
      });
      if (activeTab !== firstCategory) {
        setAddError("");
        setActiveTab(firstCategory);
      }
      window.setTimeout(() => {
        editLabelInputRef.current?.focus();
      }, 0);
      return true;
    },
  }));

  function setEditErrorForCategory(category: AttributeType, error: string) {
    setEditSessions((prev) => {
      const current = prev[category];
      if (!current) return prev;
      return {
        ...prev,
        [category]: {
          ...current,
          error,
        },
      };
    });
  }

  function clearEditSession(category: AttributeType) {
    setEditSessions((prev) => {
      if (!prev[category]) return prev;
      const next = { ...prev };
      delete next[category];
      return next;
    });
  }

  function tryCommitActiveEdit(category: AttributeType): boolean {
    const session = editSessions[category];
    if (!session) return true;
    const list = attributes[category];
    const trimmedLabel = session.draft.label.trim();
    if (!trimmedLabel) {
      setEditErrorForCategory(
        category,
        "Enter a label, or click Cancel to discard your edit."
      );
      editLabelInputRef.current?.focus();
      return false;
    }
    const normalized = normalizeLabel(trimmedLabel);
    const hasDuplicate = list.some(
      (item) => item.id !== session.entryId && normalizeLabel(item.label) === normalized
    );
    if (hasDuplicate) {
      setEditErrorForCategory(
        category,
        `"${trimmedLabel}" is already in your ${ATTRIBUTE_META[category].title.toLowerCase()}.`
      );
      editLabelInputRef.current?.focus();
      return false;
    }
    onChangeAttributes(
      category,
      list.map((entry) =>
        entry.id === session.entryId
          ? { ...entry, label: trimmedLabel, notes: session.draft.notes.trim() }
          : entry
      )
    );
    clearEditSession(category);
    return true;
  }

  function handleSelectTab(nextTab: AttributeType) {
    setAddError("");
    setActiveTab(nextTab);
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex = index;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % ATTRIBUTE_ORDER.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + ATTRIBUTE_ORDER.length) % ATTRIBUTE_ORDER.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = ATTRIBUTE_ORDER.length - 1;
    else return;

    event.preventDefault();
    const nextType = ATTRIBUTE_ORDER[nextIndex];
    handleSelectTab(nextType);
    tabRefs.current[nextType]?.focus();
  }

  function addEntry(category: AttributeType, rawLabel: string, rawNotes = ""): boolean {
    const label = rawLabel.trim();
    if (!label) return false;
    const list = attributes[category];
    const normalized = normalizeLabel(label);
    if (list.some((item) => normalizeLabel(item.label) === normalized)) {
      return false;
    }
    onChangeAttributes(category, [
      ...list,
      {
        id: createLocalId("attr"),
        label,
        notes: rawNotes.trim(),
      },
    ]);
    return true;
  }

  function handleAddPending() {
    const trimmedLabel = currentPending.label.trim();
    if (trimmedLabel) {
      const added = addEntry(activeTab, trimmedLabel, currentPending.notes);
      if (!added) {
        setAddError(
          `"${trimmedLabel}" is already in your ${meta.title.toLowerCase()}.`
        );
        labelInputRef.current?.focus();
        return;
      }
      setAddError("");
      setPending((prev) => {
        const next = { ...prev };
        delete next[activeTab];
        return next;
      });
    } else {
      setAddError("");
    }
    labelInputRef.current?.focus();
  }

  function handleToggleSuggestion(suggestion: string) {
    setAddError("");
    const normalizedSuggestion = normalizeLabel(suggestion);
    const existsIndex = entries.findIndex(
      (entry) => normalizeLabel(entry.label) === normalizedSuggestion
    );
    if (existsIndex < 0) {
      addEntry(activeTab, suggestion);
    } else {
      const targetId = entries[existsIndex].id;
      if (activeEdit && targetId === activeEdit.entryId) {
        setEditErrorForCategory(
          activeTab,
          "Save (Done) or Cancel your current edit before removing this entry."
        );
        editLabelInputRef.current?.focus();
        return;
      }
      onChangeAttributes(
        activeTab,
        entries.filter((entry) => entry.id !== targetId)
      );
    }
  }

  function handleStartEdit(entryId: string) {
    if (activeEdit) {
      if (activeEdit.entryId !== entryId) {
        setEditErrorForCategory(
          activeTab,
          "Save (Done) or Cancel your current edit before editing another entry."
        );
      }
      editLabelInputRef.current?.focus();
      return;
    }
    const target = entries.find((entry) => entry.id === entryId);
    if (!target) return;
    setEditSessions((prev) => ({
      ...prev,
      [activeTab]: {
        entryId,
        draft: { label: target.label, notes: target.notes },
        error: "",
      },
    }));
    window.setTimeout(() => {
      editLabelInputRef.current?.focus();
    }, 0);
  }

  function handleFinishEdit() {
    tryCommitActiveEdit(activeTab);
  }

  function handleCancelEdit() {
    clearEditSession(activeTab);
  }

  function handleEditDraftChange(field: "label" | "notes", value: string) {
    setEditSessions((prev) => {
      const current = prev[activeTab];
      if (!current) return prev;
      return {
        ...prev,
        [activeTab]: {
          ...current,
          draft: {
            ...current.draft,
            [field]: value,
          },
          error: "",
        },
      };
    });
  }

  function handleEditKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      handleFinishEdit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      handleCancelEdit();
    }
  }

  function handleRemoveEntry(entryId: string) {
    if (activeEdit && activeEdit.entryId === entryId) {
      clearEditSession(activeTab);
    }
    setAddError("");
    onChangeAttributes(
      activeTab,
      entries.filter((entry) => entry.id !== entryId)
    );
  }

  function handlePendingChange(field: "label" | "notes", value: string) {
    if (field === "label" && addError) {
      setAddError("");
    }
    setPending((prev) => ({
      ...prev,
      [activeTab]: {
        ...(prev[activeTab] ?? { label: "", notes: "" }),
        [field]: value,
      },
    }));
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      handleAddPending();
    }
  }

  const panelStyle = {
    ["--tint"]: meta.tint,
    ["--acc"]: meta.accent,
  } as CSSProperties;

  return (
    <section
      id="skills"
      className="profile-section profile-skills"
      aria-labelledby="skills-heading"
    >
      <h2 id="skills-heading">Strengths, weaknesses, interests &amp; skills</h2>
      <p className="profile-lead profile-skills-lead">
        Switch between categories to add, edit, or organize what describes you best.
      </p>

      <div className="profile-tabs" role="tablist" aria-label="Category">
        {ATTRIBUTE_ORDER.map((type, index) => {
          const itemMeta = ATTRIBUTE_META[type];
          const isSelected = type === activeTab;
          const tabStyle = {
            ["--tint"]: itemMeta.tint,
            ["--acc"]: itemMeta.accent,
          } as CSSProperties;

          return (
            <button
              key={type}
              ref={(el) => {
                tabRefs.current[type] = el;
              }}
              id={`tab-${type}`}
              type="button"
              role="tab"
              style={tabStyle}
              aria-selected={isSelected}
              aria-controls="skills-panel"
              tabIndex={isSelected ? 0 : -1}
              onClick={() => handleSelectTab(type)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              {itemMeta.title}
            </button>
          );
        })}
      </div>

      <div
        id="skills-panel"
        style={panelStyle}
        role="tabpanel"
        aria-labelledby={`tab-${activeTab}`}
      >
        <p className="profile-skills-desc">{meta.description}</p>

        {entries.length > 0 ? (
          <ul className="profile-skills-rows">
            {entries.map((entry) =>
              activeEdit && entry.id === activeEdit.entryId ? (
                <li key={entry.id}>
                  <div className="profile-skills-fields">
                    <input
                      ref={editLabelInputRef}
                      type="text"
                      className="profile-control"
                      aria-label="Entry"
                      aria-invalid={Boolean(activeEdit.error) || undefined}
                      aria-describedby={
                        [
                          activeEdit.error
                            ? `edit-err-${activeTab}-${entry.id}`
                            : "",
                          `edit-label-count-${activeTab}-${entry.id}`,
                        ]
                          .filter(Boolean)
                          .join(" ")
                      }
                      maxLength={MAX_ATTRIBUTE_LABEL_LENGTH}
                      value={activeEdit.draft.label}
                      onChange={(event) =>
                        handleEditDraftChange("label", event.target.value)
                      }
                      onKeyDown={handleEditKeyDown}
                    />
                    <small
                      id={`edit-label-count-${activeTab}-${entry.id}`}
                      className={
                        activeEdit.draft.label.length >= 110
                          ? "profile-char-count near-limit"
                          : "profile-char-count"
                      }
                      aria-live={
                        activeEdit.draft.label.length >= 110 ? "polite" : "off"
                      }
                    >
                      {activeEdit.draft.label.length} / {MAX_ATTRIBUTE_LABEL_LENGTH}
                    </small>
                    {activeEdit.error && (
                      <p
                        id={`edit-err-${activeTab}-${entry.id}`}
                        className="profile-status-err"
                        role="alert"
                      >
                        {activeEdit.error}
                      </p>
                    )}
                    <input
                      type="text"
                      className="profile-control"
                      aria-label="Note"
                      aria-describedby={`edit-notes-count-${activeTab}-${entry.id}`}
                      maxLength={MAX_ATTRIBUTE_NOTES_LENGTH}
                      placeholder="Note (optional)"
                      value={activeEdit.draft.notes}
                      onChange={(event) =>
                        handleEditDraftChange("notes", event.target.value)
                      }
                      onKeyDown={handleEditKeyDown}
                    />
                    <small
                      id={`edit-notes-count-${activeTab}-${entry.id}`}
                      className={
                        activeEdit.draft.notes.length >= 900
                          ? "profile-char-count near-limit"
                          : "profile-char-count"
                      }
                      aria-live={
                        activeEdit.draft.notes.length >= 900 ? "polite" : "off"
                      }
                    >
                      {activeEdit.draft.notes.length.toLocaleString()} / {MAX_ATTRIBUTE_NOTES_LENGTH.toLocaleString()}
                    </small>
                  </div>
                  <div className="profile-skills-edit-actions">
                    <button
                      type="button"
                      className="profile-btn-plain"
                      onClick={handleFinishEdit}
                    >
                      Done
                    </button>
                    <button
                      type="button"
                      className="profile-link-btn"
                      onClick={handleCancelEdit}
                    >
                      Cancel
                    </button>
                  </div>
                </li>
              ) : (
                <li key={entry.id}>
                  <div>
                    <b>{entry.label}</b>
                    {entry.notes && <small>{entry.notes}</small>}
                  </div>
                  <span>
                    <button
                      type="button"
                      className="profile-link-btn"
                      aria-label={`Edit ${entry.label}`}
                      onClick={() => handleStartEdit(entry.id)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="profile-link-btn"
                      aria-label={`Remove ${entry.label}`}
                      onClick={() => handleRemoveEntry(entry.id)}
                    >
                      Remove
                    </button>
                  </span>
                </li>
              )
            )}
          </ul>
        ) : (
          <p className="profile-skills-empty">
            No {meta.title.toLowerCase()} added yet. Add one below or pick a starter idea.
          </p>
        )}

        <div className="profile-skills-new">
          <h3>
            Add {meta.article} {meta.singular}
          </h3>
          <div className="profile-skills-pair">
            <label className="profile-label" htmlFor={`t-${activeTab}`}>
              Label
              <input
                ref={labelInputRef}
                id={`t-${activeTab}`}
                type="text"
                className="profile-control"
                autoComplete="off"
                maxLength={MAX_ATTRIBUTE_LABEL_LENGTH}
                placeholder={meta.placeholder}
                aria-invalid={Boolean(addError) || undefined}
                aria-describedby={
                  [
                    addError ? `add-err-${activeTab}` : "",
                    `add-label-count-${activeTab}`,
                  ]
                    .filter(Boolean)
                    .join(" ")
                }
                value={currentPending.label}
                onChange={(event) => handlePendingChange("label", event.target.value)}
                onKeyDown={handleInputKeyDown}
              />
              <small
                id={`add-label-count-${activeTab}`}
                className={
                  currentPending.label.length >= 110
                    ? "profile-char-count near-limit"
                    : "profile-char-count"
                }
                aria-live={currentPending.label.length >= 110 ? "polite" : "off"}
              >
                {currentPending.label.length} / {MAX_ATTRIBUTE_LABEL_LENGTH}
              </small>
              {addError && (
                <span
                  id={`add-err-${activeTab}`}
                  className="profile-status-err"
                  role="alert"
                >
                  {addError}
                </span>
              )}
            </label>
            <label className="profile-label" htmlFor={`n-${activeTab}`}>
              <span>
                Notes <small>(optional)</small>
              </span>
              <input
                id={`n-${activeTab}`}
                type="text"
                className="profile-control"
                autoComplete="off"
                maxLength={MAX_ATTRIBUTE_NOTES_LENGTH}
                aria-describedby={`add-notes-count-${activeTab}`}
                placeholder="Optional context or example"
                value={currentPending.notes}
                onChange={(event) => handlePendingChange("notes", event.target.value)}
                onKeyDown={handleInputKeyDown}
              />
              <small
                id={`add-notes-count-${activeTab}`}
                className={
                  currentPending.notes.length >= 900
                    ? "profile-char-count near-limit"
                    : "profile-char-count"
                }
                aria-live={currentPending.notes.length >= 900 ? "polite" : "off"}
              >
                {currentPending.notes.length.toLocaleString()} / {MAX_ATTRIBUTE_NOTES_LENGTH.toLocaleString()}
              </small>
            </label>
          </div>
          <button
            type="button"
            className="profile-skills-add"
            onClick={handleAddPending}
          >
            + Add {meta.singular}
          </button>
        </div>

        <p className="profile-skills-qa">Quick-add ideas:</p>
        <div className="profile-chips">
          {meta.suggestions.map((suggestion) => {
            const isSelected = entries.some(
              (entry) => normalizeLabel(entry.label) === normalizeLabel(suggestion)
            );
            return (
              <button
                key={suggestion}
                type="button"
                className="profile-chip"
                aria-pressed={isSelected}
                onClick={() => handleToggleSuggestion(suggestion)}
              >
                {isSelected ? "✓" : "+"} {suggestion}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
