"use client";

import { BOARDS, type EducationLevel } from "@/types/profile";

interface BasicInfoSectionProps {
  fullName: string;
  level: EducationLevel;
  board: string;
  onFullNameChange: (fullName: string) => void;
  onLevelChange: (level: Exclude<EducationLevel, "">) => void;
  onBoardChange: (board: string) => void;
}

export default function BasicInfoSection({
  fullName,
  level,
  board,
  onFullNameChange,
  onLevelChange,
  onBoardChange,
}: BasicInfoSectionProps) {
  return (
    <section
      id="basic"
      className="profile-section"
      aria-labelledby="basic-heading"
    >
      <h2 id="basic-heading">Basic information</h2>
      <div className="profile-basic-body">
        <label className="profile-label profile-name-label" htmlFor="profile-full-name">
          Full name
          <input
            id="profile-full-name"
            type="text"
            className="profile-control"
            autoComplete="name"
            maxLength={200}
            value={fullName}
            onChange={(event) => onFullNameChange(event.target.value)}
            placeholder="Enter your full name"
          />
        </label>

        <h3>Current education level</h3>
        <div className="profile-cards">
          <button
            type="button"
            className="profile-opt"
            aria-pressed={level === "10th"}
            onClick={() => onLevelChange("10th")}
          >
            Class 10th
          </button>
          <button
            type="button"
            className="profile-opt"
            aria-pressed={level === "12th"}
            onClick={() => onLevelChange("12th")}
          >
            Class 12th
          </button>
        </div>

        <label className="profile-label profile-board-label" htmlFor="profile-board">
          Board or curriculum
          <select
            id="profile-board"
            className="profile-control"
            value={board}
            onChange={(event) => onBoardChange(event.target.value)}
          >
            <option value="">Select</option>
            {BOARDS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  );
}
