import type { Metadata } from "next";
import AuthLayout from "@/components/auth/AuthLayout";
import SignupForm from "@/components/auth/SignupForm";

export const metadata: Metadata = {
  title: "Sign up — CareerLens",
  description:
    "Create a CareerLens student account to explore career paths that fit your subjects, skills, and interests.",
};

export default function SignupPage() {
  return (
    <AuthLayout activePage="signup">
      <SignupForm />
    </AuthLayout>
  );
}
