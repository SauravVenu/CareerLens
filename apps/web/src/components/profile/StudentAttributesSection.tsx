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

export default function StudentAttributesSection({
  attributes,
  onChangeAttributes,
}: StudentAttributesSectionProps) {
  const [activeTab, setActiveTab] = useState<AttributeType>("strength");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pending, setPending] = useState<Partial<Record<AttributeType, PendingInput>>>({});

  const tabRefs = useRef<Partial<Record<AttributeType, HTMLButtonElement | null>>>({});
  const labelInputRef = useRef<HTMLInputElement | null>(null);

  const meta = ATTRIBUTE_META[activeTab];
  const entries = attributes[activeTab];
  const currentPending = pending[activeTab] ?? { label: "", notes: "" };

  function cleanEmptyEditedEntry(category: AttributeType, currentEditId: string | null) {
    if (!currentEditId) return;
    const list = attributes[category];
    const target = list.find((entry) => entry.id === currentEditId);
    if (target && !target.label.trim()) {
      onChangeAttributes(
        category,
        list.filter((entry) => entry.id !== currentEditId)
      );
    }
  }

  function handleSelectTab(nextTab: AttributeType) {
    cleanEmptyEditedEntry(activeTab, editingId);
    setEditingId(null);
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

  function addEntry(category: AttributeType, rawLabel: string, rawNotes = "") {
    const label = rawLabel.trim();
    if (!label) return;
    const list = attributes[category];
    if (list.some((item) => item.label.toLowerCase() === label.toLowerCase())) {
      return;
    }
    onChangeAttributes(category, [
      ...list,
      {
        id: createLocalId("attr"),
        label,
        notes: rawNotes.trim(),
      },
    ]);
  }

  function handleAddPending() {
    const trimmedLabel = currentPending.label.trim();
    if (trimmedLabel) {
      addEntry(activeTab, trimmedLabel, currentPending.notes);
      setPending((prev) => {
        const next = { ...prev };
        delete next[activeTab];
        return next;
      });
    }
    labelInputRef.current?.focus();
  }

  function handleToggleSuggestion(suggestion: string) {
    const existsIndex = entries.findIndex((entry) => entry.label === suggestion);
    if (existsIndex < 0) {
      addEntry(activeTab, suggestion);
    } else {
      onChangeAttributes(
        activeTab,
        entries.filter((entry) => entry.label !== suggestion)
      );
      if (editingId && entries[existsIndex].id === editingId) {
        setEditingId(null);
      }
    }
  }

  function handleStartEdit(entryId: string) {
    cleanEmptyEditedEntry(activeTab, editingId);
    setEditingId(entryId);
  }

  function handleFinishEdit() {
    cleanEmptyEditedEntry(activeTab, editingId);
    setEditingId(null);
  }

  function handleEditField(
    entryId: string,
    field: "label" | "notes",
    value: string
  ) {
    onChangeAttributes(
      activeTab,
      entries.map((entry) =>
        entry.id === entryId ? { ...entry, [field]: value } : entry
      )
    );
  }

  function handleRemoveEntry(entryId: string) {
    setEditingId(null);
    onChangeAttributes(
      activeTab,
      entries.filter((entry) => entry.id !== entryId)
    );
  }

  function handlePendingChange(field: "label" | "notes", value: string) {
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
              entry.id === editingId ? (
                <li key={entry.id}>
                  <div className="profile-skills-fields">
                    <input
                      type="text"
                      className="profile-control"
                      aria-label="Entry"
                      maxLength={120}
                      value={entry.label}
                      onChange={(event) =>
                        handleEditField(entry.id, "label", event.target.value)
                      }
                    />
                    <input
                      type="text"
                      className="profile-control"
                      aria-label="Note"
                      maxLength={1000}
                      placeholder="Note (optional)"
                      value={entry.notes}
                      onChange={(event) =>
                        handleEditField(entry.id, "notes", event.target.value)
                      }
                    />
                  </div>
                  <button
                    type="button"
                    className="profile-btn-plain"
                    onClick={handleFinishEdit}
                  >
                    Done
                  </button>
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
                value={currentPending.label}
                onChange={(event) => handlePendingChange("label", event.target.value)}
                onKeyDown={handleInputKeyDown}
              />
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
            const isSelected = entries.some((entry) => entry.label === suggestion);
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
