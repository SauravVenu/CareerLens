import Link from "next/link";

export function ProfileHeader() {
  return (
    <header className="profile-topbar">
      <div className="profile-brand-block">
        <Link href="/" className="profile-logo">
          Career<b>Lens</b>
        </Link>
        <p className="profile-tagline">Discover Your Potential.</p>
      </div>
    </header>
  );
}

interface ProfileWelcomeProps {
  studentName?: string | null;
  completedCount: number;
}

export function ProfileWelcome({
  studentName,
  completedCount,
}: ProfileWelcomeProps) {
  const cleanName = (studentName ?? "").trim().replace(/\s+/g, " ");

  return (
    <>
      <p className="profile-eyebrow">Your profile</p>
      <h1 className="profile-welcome">
        Welcome{cleanName ? `, ${cleanName}` : ""}!
      </h1>
      <p className="profile-done" role="status">
        {completedCount > 0 ? `${completedCount} of 4 sections completed` : ""}
      </p>
    </>
  );
}

export default ProfileHeader;
