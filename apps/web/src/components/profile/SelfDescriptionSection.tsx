"use client";

const MAX_SELF_DESCRIPTION_LENGTH = 2000;

interface SelfDescriptionSectionProps {
  value: string;
  onChange: (value: string) => void;
}

export default function SelfDescriptionSection({
  value,
  onChange,
}: SelfDescriptionSectionProps) {
  const isNearLimit = value.length >= 1900;

  return (
    <section
      id="about"
      className="profile-section"
      aria-labelledby="about-heading"
    >
      <h2 id="about-heading">About you</h2>
      <label className="profile-label" htmlFor="profile-about">
        Self-description (optional)
        <textarea
          id="profile-about"
          className="profile-control profile-textarea"
          maxLength={MAX_SELF_DESCRIPTION_LENGTH}
          aria-describedby="profile-about-count"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="For example: what you enjoy, or what you would like to try"
        />
        <small
          id="profile-about-count"
          className={
            isNearLimit ? "profile-char-count near-limit" : "profile-char-count"
          }
          aria-live={isNearLimit ? "polite" : "off"}
        >
          {value.length.toLocaleString()} / {MAX_SELF_DESCRIPTION_LENGTH.toLocaleString()} characters
        </small>
      </label>
    </section>
  );
}
