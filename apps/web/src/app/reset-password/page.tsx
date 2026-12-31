import type { Metadata } from "next";
import AuthLayout from "@/components/auth/AuthLayout";
import ResetPasswordForm from "@/components/auth/ResetPasswordForm";

export const metadata: Metadata = {
  title: "Reset password — CareerLens",
  description: "Request a password reset for your CareerLens student account.",
};

export default function ResetPasswordPage() {
  return (
    <AuthLayout activePage="reset">
      <ResetPasswordForm />
    </AuthLayout>
  );
}
