"use client";

interface SelfDescriptionSectionProps {
  value: string;
  onChange: (value: string) => void;
}

export default function SelfDescriptionSection({
  value,
  onChange,
}: SelfDescriptionSectionProps) {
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
          maxLength={2000}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="For example: what you enjoy, or what you would like to try"
        />
      </label>
    </section>
  );
}
