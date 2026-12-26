import { Suspense } from "react";
import type { Metadata } from "next";
import AuthLayout from "@/components/auth/AuthLayout";
import VerifyEmailForm from "@/components/auth/VerifyEmailForm";

export const metadata: Metadata = {
  title: "Verify email — CareerLens",
  description: "Enter your 6-digit email verification code for CareerLens.",
};

export default function VerifyEmailPage() {
  return (
    <AuthLayout activePage="verify">
      <Suspense
        fallback={
          <section className="auth-card" aria-busy="true">
            <p className="auth-loading">Loading verification...</p>
          </section>
        }
      >
        <VerifyEmailForm />
      </Suspense>
    </AuthLayout>
  );
}
