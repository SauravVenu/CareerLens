"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";

export function ProfileHeader() {
  const { status, signOut } = useAuth();
  const router = useRouter();
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function handleSignOut() {
    setIsSigningOut(true);
    try {
      await signOut();
      router.replace("/login");
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <header className="profile-topbar">
      <div className="profile-brand-block">
        <Link href="/" className="profile-logo">
          Career<b>Lens</b>
        </Link>
        <p className="profile-tagline">Discover Your Potential.</p>
      </div>
      {status === "authenticated" && (
        <button
          type="button"
          className="btn btn-white"
          onClick={handleSignOut}
          disabled={isSigningOut}
          style={{ marginLeft: "auto" }}
        >
          {isSigningOut ? "Logging out..." : "Log out"}
        </button>
      )}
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
