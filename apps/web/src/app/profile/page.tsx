import type { Metadata } from "next";
import ProtectedRoute from "@/components/auth/ProtectedRoute";
import StudentProfileWorkspace from "@/components/profile/StudentProfileWorkspace";
import "./profile.css";

export const metadata: Metadata = {
  title: "Profile · CareerLens",
  description:
    "Complete your CareerLens student profile with education level, board, academic records, self-description, strengths, weaknesses, interests, and skills.",
};

export default function ProfilePage() {
  return (
    <ProtectedRoute>
      <StudentProfileWorkspace />
    </ProtectedRoute>
  );
}
