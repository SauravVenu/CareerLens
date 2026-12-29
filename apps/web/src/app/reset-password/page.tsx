import type { Metadata } from "next";
import AuthLayout from "@/components/auth/AuthLayout";
import ResetPasswordForm from "@/components/auth/ResetPasswordForm";

export const metadata: Metadata = {
  title: "Reset Password — CareerLens",
  description: "Set a new password for your CareerLens student account.",
};

export default function ResetPasswordPage() {
  return (
    <AuthLayout activePage="forgot">
      <ResetPasswordForm />
    </AuthLayout>
  );
}
