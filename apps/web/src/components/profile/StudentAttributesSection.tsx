"use client";

import {
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import {
  ATTRIBUTE_META,
  ATTRIBUTE_ORDER,
  createLocalId,
  type AttributeType,
  type StudentAttributeEntry,
} from "@/types/profile";

interface StudentAttributesSectionProps {
  attributes: Record<AttributeType, StudentAttributeEntry[]>;
  onChangeAttributes: (
    category: AttributeType,
    entries: StudentAttributeEntry[]
  ) => void;
}

interface PendingInput {
  label: string;
  notes: string;
}

function normalizeLabel(value: string): string {
  return value.trim().toLowerCase();
}

export default function StudentAttributesSection({
  attributes,
  onChangeAttributes,
}: StudentAttributesSectionProps) {
  const [activeTab, setActiveTab] = useState<AttributeType>("strength");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<PendingInput | null>(null);
  const [addError, setAddError] = useState("");
  const [editError, setEditError] = useState("");
  const [pending, setPending] = useState<Partial<Record<AttributeType, PendingInput>>>({});

  const tabRefs = useRef<Partial<Record<AttributeType, HTMLButtonElement | null>>>({});
  const labelInputRef = useRef<HTMLInputElement | null>(null);

  const meta = ATTRIBUTE_META[activeTab];
  const entries = attributes[activeTab];
  const currentPending = pending[activeTab] ?? { label: "", notes: "" };

  function tryCommitActiveEdit(category: AttributeType): boolean {
    if (!editingId || !editDraft) return true;
    const list = attributes[category];
    const trimmedLabel = editDraft.label.trim();
    if (!trimmedLabel) {
      setEditError("Enter a label, or cancel/remove this entry.");
      return false;
    }
    const normalized = normalizeLabel(trimmedLabel);
    const hasDuplicate = list.some(
      (item) => item.id !== editingId && normalizeLabel(item.label) === normalized
    );
    if (hasDuplicate) {
      setEditError(
        `"${trimmedLabel}" is already in your ${ATTRIBUTE_META[category].title.toLowerCase()}.`
      );
      return false;
    }
    onChangeAttributes(
      category,
      list.map((entry) =>
        entry.id === editingId
          ? { ...entry, label: trimmedLabel, notes: editDraft.notes.trim() }
          : entry
      )
    );
    setEditingId(null);
    setEditDraft(null);
    setEditError("");
    return true;
  }

  function clearEditState() {
    setEditingId(null);
    setEditDraft(null);
    setEditError("");
  }

  function handleSelectTab(nextTab: AttributeType) {
    if (editingId && editDraft) {
      const committed = tryCommitActiveEdit(activeTab);
      if (!committed) {
        clearEditState();
      }
    } else {
      clearEditState();
    }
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
      onChangeAttributes(
        activeTab,
        entries.filter((entry) => entry.id !== targetId)
      );
      if (editingId && targetId === editingId) {
        clearEditState();
      }
    }
  }

  function handleStartEdit(entryId: string) {
    const target = entries.find((entry) => entry.id === entryId);
    if (!target) return;
    setEditingId(entryId);
    setEditDraft({ label: target.label, notes: target.notes });
    setEditError("");
  }

  function handleFinishEdit() {
    tryCommitActiveEdit(activeTab);
  }

  function handleCancelEdit() {
    clearEditState();
  }

  function handleEditDraftChange(field: "label" | "notes", value: string) {
    setEditError("");
    setEditDraft((prev) =>
      prev ? { ...prev, [field]: value } : { label: "", notes: "", [field]: value }
    );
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
    if (editingId === entryId) {
      clearEditState();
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
              entry.id === editingId && editDraft ? (
                <li key={entry.id}>
                  <div className="profile-skills-fields">
                    <input
                      type="text"
                      className="profile-control"
                      aria-label="Entry"
                      aria-invalid={Boolean(editError) || undefined}
                      aria-describedby={
                        editError ? `edit-err-${activeTab}-${entry.id}` : undefined
                      }
                      maxLength={120}
                      value={editDraft.label}
                      onChange={(event) =>
                        handleEditDraftChange("label", event.target.value)
                      }
                      onKeyDown={handleEditKeyDown}
                    />
                    {editError && (
                      <p
                        id={`edit-err-${activeTab}-${entry.id}`}
                        className="profile-status-err"
                        role="alert"
                      >
                        {editError}
                      </p>
                    )}
                    <input
                      type="text"
                      className="profile-control"
                      aria-label="Note"
                      maxLength={1000}
                      placeholder="Note (optional)"
                      value={editDraft.notes}
                      onChange={(event) =>
                        handleEditDraftChange("notes", event.target.value)
                      }
                      onKeyDown={handleEditKeyDown}
                    />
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
                maxLength={120}
                placeholder={meta.placeholder}
                aria-invalid={Boolean(addError) || undefined}
                aria-describedby={addError ? `add-err-${activeTab}` : undefined}
                value={currentPending.label}
                onChange={(event) => handlePendingChange("label", event.target.value)}
                onKeyDown={handleInputKeyDown}
              />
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
                maxLength={1000}
                placeholder="Optional context or example"
                value={currentPending.notes}
                onChange={(event) => handlePendingChange("notes", event.target.value)}
                onKeyDown={handleInputKeyDown}
              />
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
