/**
 * Browser-bound authentication service for CareerLens (`apps/web`).
 *
 * Thin wrapper around `authCore.ts` wired to `getSupabaseBrowserClient()`
 * and the typed FastAPI `apiGet` client (`GET /api/v1/auth/me`).
 */

import type { AuthMeResponse } from "@/types/api";
import { apiGet } from "./apiClient";
import {
  AuthServiceError,
  coreRequestPasswordReset,
  coreResendSignupOtp,
  coreSignInWithEmail,
  coreSignOutUser,
  coreSignUpWithEmail,
  coreUpdatePassword,
  coreVerifyEmailOtp,
  mapAuthError,
  resolvePostAuthRoute,
  sanitizeNextPath,
  type AuthErrorCode,
  type AuthSessionResult,
  type SignUpInput,
  type SignUpResult,
  type VerifyOtpInput,
} from "./authCore";
import { getSupabaseBrowserClient } from "./supabase";

export {
  AuthServiceError,
  mapAuthError,
  resolvePostAuthRoute,
  sanitizeNextPath,
  type AuthErrorCode,
  type AuthSessionResult,
  type SignUpInput,
  type SignUpResult,
  type VerifyOtpInput,
};

function getClient() {
  try {
    return getSupabaseBrowserClient();
  } catch (err) {
    throw mapAuthError(err);
  }
}

export async function signUpWithEmail(input: SignUpInput): Promise<SignUpResult> {
  return coreSignUpWithEmail(input, { supabase: getClient() });
}

export async function verifyEmailOtp(
  input: VerifyOtpInput
): Promise<AuthSessionResult> {
  return coreVerifyEmailOtp(input, { supabase: getClient() });
}

export async function resendSignupOtp(email: string): Promise<void> {
  return coreResendSignupOtp(email, { supabase: getClient() });
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<AuthSessionResult> {
  return coreSignInWithEmail(email, password, { supabase: getClient() });
}

export async function signOutUser(): Promise<void> {
  return coreSignOutUser({ supabase: getClient() });
}

export async function requestPasswordReset(
  email: string,
  redirectTo: string
): Promise<void> {
  return coreRequestPasswordReset(email, redirectTo, { supabase: getClient() });
}

export async function updatePassword(newPassword: string): Promise<void> {
  return coreUpdatePassword(newPassword, { supabase: getClient() });
}

export async function fetchAuthMe(): Promise<AuthMeResponse> {
  try {
    return await apiGet<AuthMeResponse>("/api/v1/auth/me");
  } catch (err) {
    throw mapAuthError(err);
  }
}
