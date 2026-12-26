import type { Metadata } from "next";
import AuthLayout from "@/components/auth/AuthLayout";
import LoginForm from "@/components/auth/LoginForm";

export const metadata: Metadata = {
  title: "Log in — CareerLens",
  description: "Log in to your CareerLens student account.",
};

export default function LoginPage() {
  return (
    <AuthLayout activePage="login">
      <LoginForm />
    </AuthLayout>
  );
}
