import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
} from "./authCore.ts";

function createMockSupabase(overrides = {}) {
  return {
    auth: {
      signUp: async () => ({
        data: { user: { id: "u-1", identities: [{ id: "id-1" }] }, session: null },
        error: null,
      }),
      verifyOtp: async () => ({
        data: { user: { id: "u-1" }, session: { access_token: "tok" } },
        error: null,
      }),
      resend: async () => ({ data: {}, error: null }),
      signInWithPassword: async () => ({
        data: { user: { id: "u-1" }, session: { access_token: "tok" } },
        error: null,
      }),
      signOut: async () => ({ error: null }),
      resetPasswordForEmail: async () => ({ data: {}, error: null }),
      updateUser: async () => ({ data: { user: { id: "u-1" } }, error: null }),
      ...overrides,
    },
  };
}

describe("authCore — signup, OTP, login, logout, password recovery & routing", () => {
  it("signs up a new student and requires email verification when no session is returned", async () => {
    let capturedArgs = null;
    const supabase = createMockSupabase({
      signUp: async (args) => {
        capturedArgs = args;
        return {
          data: { user: { id: "u-1", identities: [{ id: "id-1" }] }, session: null },
          error: null,
        };
      },
    });

    const result = await coreSignUpWithEmail(
      {
        email: "  Student@Example.com ",
        password: "StrongPassword123!",
        fullName: "  Aarav Sharma ",
      },
      { supabase }
    );

    assert.equal(result.email, "student@example.com");
    assert.equal(result.needsEmailVerification, true);
    assert.equal(capturedArgs.email, "student@example.com");
    assert.equal(capturedArgs.options.data.full_name, "Aarav Sharma");
  });

  it("detects duplicate signup when Supabase returns empty identities array", async () => {
    const supabase = createMockSupabase({
      signUp: async () => ({
        data: { user: { id: "u-dup", identities: [] }, session: null },
        error: null,
      }),
    });

    await assert.rejects(
      () =>
        coreSignUpWithEmail(
          { email: "dup@example.com", password: "Password123!", fullName: "Dup" },
          { supabase }
        ),
      (err) => err instanceof AuthServiceError && err.code === "DUPLICATE_EMAIL"
    );
  });

  it("verifies a valid 6-digit OTP and rejects malformed OTPs before calling Supabase", async () => {
    let called = false;
    const supabase = createMockSupabase({
      verifyOtp: async (args) => {
        called = true;
        assert.equal(args.type, "signup");
        assert.equal(args.token, "123456");
        return { data: { user: { id: "u-1" }, session: { access_token: "tok" } }, error: null };
      },
    });

    await assert.rejects(
      () => coreVerifyEmailOtp({ email: "a@b.com", token: "123" }, { supabase }),
      (err) => err instanceof AuthServiceError && err.code === "INVALID_OTP"
    );
    assert.equal(called, false);

    const res = await coreVerifyEmailOtp({ email: "a@b.com", token: "123456" }, { supabase });
    assert.equal(called, true);
    assert.ok(res.session);
  });

  it("maps expired OTP and resend rate-limit errors cleanly", async () => {
    const expiredSupabase = createMockSupabase({
      verifyOtp: async () => ({
        data: { user: null, session: null },
        error: { code: "otp_expired", message: "Token has expired or is invalid" },
      }),
    });

    await assert.rejects(
      () => coreVerifyEmailOtp({ email: "a@b.com", token: "654321" }, { supabase: expiredSupabase }),
      (err) => err instanceof AuthServiceError && err.code === "EXPIRED_OTP"
    );

    const rateLimitedSupabase = createMockSupabase({
      resend: async () => ({
        data: {},
        error: { status: 429, message: "For security purposes, you can only request this after 60 seconds." },
      }),
    });

    await assert.rejects(
      () => coreResendSignupOtp("a@b.com", { supabase: rateLimitedSupabase }),
      (err) => err instanceof AuthServiceError && err.code === "RATE_LIMITED"
    );
  });

  it("handles login success, invalid credentials, unconfirmed email, and network failures", async () => {
    const ok = await coreSignInWithEmail("a@b.com", "Password123!", {
      supabase: createMockSupabase(),
    });
    assert.ok(ok.session);

    await assert.rejects(
      () =>
        coreSignInWithEmail("a@b.com", "WrongPass!", {
          supabase: createMockSupabase({
            signInWithPassword: async () => ({
              data: { user: null, session: null },
              error: { message: "Invalid login credentials", status: 400 },
            }),
          }),
        }),
      (err) => err instanceof AuthServiceError && err.code === "INVALID_CREDENTIALS"
    );

    await assert.rejects(
      () =>
        coreSignInWithEmail("a@b.com", "Password123!", {
          supabase: createMockSupabase({
            signInWithPassword: async () => ({
              data: { user: null, session: null },
              error: { code: "email_not_confirmed", message: "Email not confirmed" },
            }),
          }),
        }),
      (err) => err instanceof AuthServiceError && err.code === "EMAIL_NOT_CONFIRMED"
    );

    await assert.rejects(
      () =>
        coreSignInWithEmail("a@b.com", "Password123!", {
          supabase: createMockSupabase({
            signInWithPassword: async () => {
              throw new TypeError("Failed to fetch");
            },
          }),
        }),
      (err) => err instanceof AuthServiceError && err.code === "NETWORK_ERROR"
    );
  });

  it("handles logout, password reset request, and password update validation", async () => {
    let signedOut = false;
    await coreSignOutUser({
      supabase: createMockSupabase({
        signOut: async () => {
          signedOut = true;
          return { error: null };
        },
      }),
    });
    assert.equal(signedOut, true);

    let resetRedirect = "";
    await coreRequestPasswordReset(
      "Student@Example.com",
      "http://localhost:3000/auth/callback?next=/reset-password",
      {
        supabase: createMockSupabase({
          resetPasswordForEmail: async (_email, opts) => {
            resetRedirect = opts.redirectTo;
            return { data: {}, error: null };
          },
        }),
      }
    );
    assert.equal(
      resetRedirect,
      "http://localhost:3000/auth/callback?next=/reset-password"
    );

    await assert.rejects(
      () => coreUpdatePassword("short", { supabase: createMockSupabase() }),
      (err) => err instanceof AuthServiceError && err.code === "WEAK_PASSWORD"
    );

    await coreUpdatePassword("NewValidPassword123!", {
      supabase: createMockSupabase(),
    });
  });

  it("maps expired API 401 errors to SESSION_EXPIRED", () => {
    const mapped = mapAuthError({
      name: "ApiClientError",
      status: 401,
      message: "Unauthorized",
    });
    assert.equal(mapped.code, "SESSION_EXPIRED");
    assert.equal(mapped.status, 401);
  });

  it("routes new vs returning students correctly and blocks open redirects", () => {
    const newStudent = {
      user_id: "00000000-0000-0000-0000-000000000001",
      email: "new@example.com",
      profile_exists: false,
    };
    const returningStudent = {
      user_id: "00000000-0000-0000-0000-000000000002",
      email: "ret@example.com",
      profile_exists: true,
    };

    assert.equal(resolvePostAuthRoute(newStudent, "/profile"), "/profile?onboarding=1");
    assert.equal(resolvePostAuthRoute(returningStudent, null), "/profile");
    assert.equal(resolvePostAuthRoute(returningStudent, "/profile"), "/profile");

    // Open-redirect & auth-loop prevention
    assert.equal(sanitizeNextPath("https://evil.example/steal"), null);
    assert.equal(sanitizeNextPath("//evil.example/steal"), null);
    assert.equal(sanitizeNextPath("/login"), null);
    assert.equal(sanitizeNextPath("/signup"), null);
    assert.equal(resolvePostAuthRoute(returningStudent, "//evil.example"), "/profile");
  });
});
