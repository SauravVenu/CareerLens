/**
 * Pure, dependency-injected authentication core for CareerLens (`apps/web`).
 *
 * Contains zero Next.js or browser-singleton runtime imports so it can be
 * tested directly with Node's built-in test runner (`node --test`).
 */

import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import type { AuthMeResponse } from "../types/api";

export type AuthErrorCode =
  | "INVALID_CREDENTIALS"
  | "EMAIL_NOT_CONFIRMED"
  | "DUPLICATE_EMAIL"
  | "INVALID_OTP"
  | "EXPIRED_OTP"
  | "RATE_LIMITED"
  | "WEAK_PASSWORD"
  | "SESSION_EXPIRED"
  | "NETWORK_ERROR"
  | "API_ERROR"
  | "CONFIG_ERROR"
  | "UNKNOWN";

export class AuthServiceError extends Error {
  readonly code: AuthErrorCode;
  readonly status?: number;

  constructor(code: AuthErrorCode, message: string, status?: number) {
    super(message);
    this.name = "AuthServiceError";
    this.code = code;
    this.status = status;
  }
}

export interface SignUpInput {
  email: string;
  password: string;
  fullName: string;
}

export interface SignUpResult {
  email: string;
  needsEmailVerification: boolean;
  session: Session | null;
  user: User | null;
}

export interface VerifyOtpInput {
  email: string;
  token: string;
}

export interface AuthSessionResult {
  session: Session | null;
  user: User | null;
}

export interface AuthCoreDeps {
  supabase: SupabaseClient;
}

const OTP_PATTERN = /^\d{6}$/;

const AUTH_ONLY_PATHS = new Set([
  "/login",
  "/signup",
  "/verify-email",
  "/forgot-password",
  "/reset-password",
  "/auth/callback",
]);

export function mapAuthError(err: unknown): AuthServiceError {
  if (err instanceof AuthServiceError) return err;

  const record =
    typeof err === "object" && err !== null
      ? (err as {
          message?: unknown;
          status?: unknown;
          code?: unknown;
          name?: unknown;
        })
      : null;

  if (record?.name === "FrontendEnvError") {
    return new AuthServiceError(
      "CONFIG_ERROR",
      "Authentication service is not configured. Please check environment settings."
    );
  }

  if (record?.name === "ApiClientError") {
    const status = typeof record.status === "number" ? record.status : undefined;
    const message =
      typeof record.message === "string"
        ? record.message
        : "Unable to verify your account right now. Please try again.";
    if (status === 401) {
      return new AuthServiceError(
        "SESSION_EXPIRED",
        "Your session has expired. Please log in again.",
        401
      );
    }
    if (status === 0) {
      return new AuthServiceError(
        "NETWORK_ERROR",
        "Unable to reach the server. Please check your internet connection and try again.",
        0
      );
    }
    return new AuthServiceError("API_ERROR", message, status);
  }

  const rawMessage =
    typeof record?.message === "string"
      ? record.message
      : err instanceof Error
        ? err.message
        : "";
  const lower = rawMessage.toLowerCase();
  const status = typeof record?.status === "number" ? record.status : undefined;
  const rawCode =
    typeof record?.code === "string" ? record.code.toLowerCase() : "";

  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("network request failed") ||
    lower.includes("load failed")
  ) {
    return new AuthServiceError(
      "NETWORK_ERROR",
      "Network error. Please check your internet connection and try again.",
      0
    );
  }

  if (
    status === 429 ||
    rawCode.includes("rate_limit") ||
    lower.includes("rate limit") ||
    lower.includes("too many requests") ||
    lower.includes("for security purposes, you can only request this after")
  ) {
    return new AuthServiceError(
      "RATE_LIMITED",
      "Too many attempts. Please wait a moment before trying again.",
      429
    );
  }

  if (
    rawCode === "user_already_exists" ||
    rawCode === "email_exists" ||
    lower.includes("already registered") ||
    lower.includes("already exists")
  ) {
    return new AuthServiceError(
      "DUPLICATE_EMAIL",
      "An account with this email already exists. Try logging in instead.",
      409
    );
  }

  if (
    rawCode === "email_not_confirmed" ||
    lower.includes("email not confirmed")
  ) {
    return new AuthServiceError(
      "EMAIL_NOT_CONFIRMED",
      "Please verify your email address before logging in.",
      403
    );
  }

  if (
    rawCode === "otp_expired" ||
    (lower.includes("expired") &&
      (lower.includes("otp") ||
        lower.includes("token") ||
        lower.includes("code")))
  ) {
    return new AuthServiceError(
      "EXPIRED_OTP",
      "This verification code has expired. Please request a new code.",
      400
    );
  }

  if (
    rawCode === "otp_disabled" ||
    (lower.includes("invalid") &&
      (lower.includes("otp") ||
        lower.includes("token") ||
        lower.includes("code")))
  ) {
    return new AuthServiceError(
      "INVALID_OTP",
      "The verification code is invalid. Please check the 6-digit code and try again.",
      400
    );
  }

  if (
    rawCode === "invalid_credentials" ||
    lower.includes("invalid login credentials") ||
    lower.includes("invalid email or password")
  ) {
    return new AuthServiceError(
      "INVALID_CREDENTIALS",
      "Incorrect email or password. Please try again.",
      401
    );
  }

  if (
    rawCode === "weak_password" ||
    rawCode === "same_password" ||
    lower.includes("password should be") ||
    lower.includes("different from the old password")
  ) {
    return new AuthServiceError(
      "WEAK_PASSWORD",
      rawMessage || "Please choose a stronger password (at least 8 characters).",
      422
    );
  }

  if (
    lower.includes("auth session missing") ||
    lower.includes("session not found") ||
    lower.includes("jwt expired")
  ) {
    return new AuthServiceError(
      "SESSION_EXPIRED",
      "Your session has expired. Please request a new link or log in again.",
      401
    );
  }

  return new AuthServiceError(
    "UNKNOWN",
    rawMessage || "Something went wrong. Please try again.",
    status
  );
}

export async function coreSignUpWithEmail(
  input: SignUpInput,
  deps: AuthCoreDeps
): Promise<SignUpResult> {
  const email = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim();

  try {
    const { data, error } = await deps.supabase.auth.signUp({
      email,
      password: input.password,
      options: {
        data: {
          full_name: fullName,
        },
      },
    });

    if (error) {
      throw mapAuthError(error);
    }

    if (
      data.user &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0
    ) {
      throw new AuthServiceError(
        "DUPLICATE_EMAIL",
        "An account with this email already exists. Try logging in instead.",
        409
      );
    }

    return {
      email,
      needsEmailVerification: !data.session,
      session: data.session ?? null,
      user: data.user ?? null,
    };
  } catch (err) {
    throw mapAuthError(err);
  }
}

export async function coreVerifyEmailOtp(
  input: VerifyOtpInput,
  deps: AuthCoreDeps
): Promise<AuthSessionResult> {
  const email = input.email.trim().toLowerCase();
  const token = input.token.trim();

  if (!email) {
    throw new AuthServiceError(
      "INVALID_OTP",
      "Email address is missing. Please return to signup and try again.",
      400
    );
  }

  if (!OTP_PATTERN.test(token)) {
    throw new AuthServiceError(
      "INVALID_OTP",
      "Please enter all 6 digits of the verification code.",
      400
    );
  }

  try {
    const { data, error } = await deps.supabase.auth.verifyOtp({
      email,
      token,
      type: "signup",
    });

    if (error) {
      throw mapAuthError(error);
    }

    return {
      session: data.session ?? null,
      user: data.user ?? null,
    };
  } catch (err) {
    throw mapAuthError(err);
  }
}

export async function coreResendSignupOtp(
  email: string,
  deps: AuthCoreDeps
): Promise<void> {
  const trimmed = email.trim().toLowerCase();
  if (!trimmed) {
    throw new AuthServiceError(
      "INVALID_OTP",
      "Email address is missing. Please return to signup and try again.",
      400
    );
  }

  try {
    const { error } = await deps.supabase.auth.resend({
      type: "signup",
      email: trimmed,
    });
    if (error) {
      throw mapAuthError(error);
    }
  } catch (err) {
    throw mapAuthError(err);
  }
}

export async function coreSignInWithEmail(
  email: string,
  password: string,
  deps: AuthCoreDeps
): Promise<AuthSessionResult> {
  try {
    const { data, error } = await deps.supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });

    if (error) {
      throw mapAuthError(error);
    }

    return {
      session: data.session ?? null,
      user: data.user ?? null,
    };
  } catch (err) {
    throw mapAuthError(err);
  }
}

export async function coreSignOutUser(deps: AuthCoreDeps): Promise<void> {
  try {
    const { error } = await deps.supabase.auth.signOut();
    if (error) {
      throw mapAuthError(error);
    }
  } catch (err) {
    throw mapAuthError(err);
  }
}

export async function coreRequestPasswordReset(
  email: string,
  redirectTo: string,
  deps: AuthCoreDeps
): Promise<void> {
  try {
    const { error } = await deps.supabase.auth.resetPasswordForEmail(
      email.trim().toLowerCase(),
      { redirectTo }
    );
    if (error) {
      throw mapAuthError(error);
    }
  } catch (err) {
    throw mapAuthError(err);
  }
}

export async function coreUpdatePassword(
  newPassword: string,
  deps: AuthCoreDeps
): Promise<void> {
  if (newPassword.length < 8) {
    throw new AuthServiceError(
      "WEAK_PASSWORD",
      "Password must be at least 8 characters long.",
      422
    );
  }

  try {
    const { error } = await deps.supabase.auth.updateUser({
      password: newPassword,
    });
    if (error) {
      throw mapAuthError(error);
    }
  } catch (err) {
    throw mapAuthError(err);
  }
}

export function sanitizeNextPath(nextPath?: string | null): string | null {
  if (!nextPath || typeof nextPath !== "string") return null;
  const trimmed = nextPath.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  if (trimmed.includes("\\") || /[\r\n]/.test(trimmed)) return null;

  const pathname = trimmed.split("?")[0] ?? "";
  if (AUTH_ONLY_PATHS.has(pathname)) return null;
  return trimmed;
}

export function resolvePostAuthRoute(
  authMe: AuthMeResponse,
  nextPath?: string | null
): string {
  if (!authMe.profile_exists) {
    return "/profile?onboarding=1";
  }
  return sanitizeNextPath(nextPath) ?? "/profile";
}
