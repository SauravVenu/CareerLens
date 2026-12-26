import type { Metadata } from "next";
import AuthLayout from "@/components/auth/AuthLayout";
import ForgotPasswordForm from "@/components/auth/ForgotPasswordForm";

export const metadata: Metadata = {
  title: "Forgot password — CareerLens",
  description: "Reset your CareerLens student account password.",
};

export default function ForgotPasswordPage() {
  return (
    <AuthLayout activePage="forgot">
      <ForgotPasswordForm />
    </AuthLayout>
  );
}
