"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AuthServiceError,
  fetchAuthMe,
  resendSignupOtp,
  resolvePostAuthRoute,
  verifyEmailOtp,
} from "@/lib/authService";

const RESEND_COOLDOWN = 30;
const OTP_PATTERN = /^\d{6}$/;

export default function VerifyEmailForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const email = searchParams.get("email")?.trim() ?? "";

  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState("");
  const [resendMessage, setResendMessage] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(RESEND_COOLDOWN);

  const otpRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timerId = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [secondsLeft]);

  function handleOtpChange(event: ChangeEvent<HTMLInputElement>) {
    const digitsOnly = event.target.value.replace(/\D/g, "").slice(0, 6);
    setOtp(digitsOnly);

    if (verifyMessage) setVerifyMessage("");
    if (resendMessage) setResendMessage("");
    if (submitError) setSubmitError("");
    if (error && OTP_PATTERN.test(digitsOnly)) {
      setError("");
    }
  }

  function handleOtpBlur() {
    if (otp.length === 0 && !hasSubmitted && !error) {
      return;
    }
    if (!OTP_PATTERN.test(otp)) {
      setError("Please enter all 6 digits of the verification code.");
    } else {
      setError("");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setHasSubmitted(true);
    setVerifyMessage("");
    setResendMessage("");
    setSubmitError("");

    if (!OTP_PATTERN.test(otp)) {
      setError("Please enter all 6 digits of the verification code.");
      otpRef.current?.focus();
      return;
    }

    setError("");
    setIsVerifying(true);
    try {
      await verifyEmailOtp({ email, token: otp });
      setVerifyMessage("Email verified! Setting up your account...");
      try {
        const authMe = await fetchAuthMe();
        router.replace(resolvePostAuthRoute(authMe));
      } catch {
        router.replace("/profile?onboarding=1");
      }
    } catch (err) {
      if (err instanceof AuthServiceError) {
        setSubmitError(err.message);
      } else {
        setSubmitError("Unable to verify this code. Please try again.");
      }
    } finally {
      setIsVerifying(false);
    }
  }

  async function handleResend() {
    if (secondsLeft > 0 || isResending) return;
    setVerifyMessage("");
    setResendMessage("");
    setSubmitError("");
    setIsResending(true);

    try {
      await resendSignupOtp(email);
      setSecondsLeft(RESEND_COOLDOWN);
      setResendMessage("A new 6-digit verification code has been sent to your email.");
      otpRef.current?.focus();
    } catch (err) {
      if (err instanceof AuthServiceError) {
        setSubmitError(err.message);
      } else {
        setSubmitError("Unable to resend the verification code. Please try again.");
      }
    } finally {
      setIsResending(false);
    }
  }

  return (
    <section className="auth-card" aria-labelledby="verify-heading">
      <div className="auth-heading">
        <span className="auth-eyebrow">Email verification</span>
        <h1 id="verify-heading">Verify your email</h1>
        <p>Enter the 6-digit verification code to complete your signup.</p>
      </div>

      <div className="auth-email-pill">
        {email ? (
          <p>
            Verification code for <strong>{email}</strong>
          </p>
        ) : (
          <p>Enter the 6-digit verification code for your email address.</p>
        )}
      </div>

      <form
        className="auth-form"
        onSubmit={handleSubmit}
        noValidate
        aria-labelledby="verify-heading"
      >
        <div className="auth-field">
          <label htmlFor="otp-code">6-digit verification code</label>
          <span id="otp-hint" className="auth-hint">
            Enter your 6-digit code. You can type or paste it.
          </span>
          <input
            ref={otpRef}
            id="otp-code"
            name="otp"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            enterKeyHint="done"
            required
            className="auth-input auth-otp-input"
            placeholder="000000"
            value={otp}
            onChange={handleOtpChange}
            onBlur={handleOtpBlur}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "otp-hint otp-error" : "otp-hint"}
          />
          <div className="auth-otp-dots" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <span
                key={index}
                className={index < otp.length ? "auth-otp-dot filled" : "auth-otp-dot"}
              />
            ))}
          </div>
          {error && (
            <p id="otp-error" className="auth-field-error">
              {error}
            </p>
          )}
        </div>

        {submitError && (
          <p className="auth-feedback auth-error" role="alert">
            {submitError}
          </p>
        )}

        {hasSubmitted && error && (
          <p className="auth-feedback auth-error" role="alert">
            Please enter a complete 6-digit numeric code to continue.
          </p>
        )}

        {verifyMessage && (
          <p className="auth-feedback auth-success" role="status" aria-live="polite">
            {verifyMessage}
          </p>
        )}

        <button
          type="submit"
          className="btn btn-primary auth-submit"
          disabled={isVerifying}
        >
          {isVerifying ? "Verifying..." : "Verify email"}{" "}
          <span aria-hidden="true">&rarr;</span>
        </button>
      </form>

      <div className="auth-resend-row">
        <span>Didn&rsquo;t receive a code?</span>
        <button
          type="button"
          className="auth-resend-btn"
          disabled={secondsLeft > 0 || isResending}
          onClick={handleResend}
        >
          {isResending
            ? "Sending..."
            : secondsLeft > 0
              ? `Resend code in ${secondsLeft}s`
              : "Resend code"}
        </button>
      </div>

      {resendMessage && (
        <p className="auth-feedback auth-info" role="status" aria-live="polite">
          {resendMessage}
        </p>
      )}

      <div className="auth-footer-links">
        <Link href="/signup" className="auth-back-link">
          &larr; Back to signup
        </Link>
        <p className="auth-switch">
          Already have an account? <Link href="/login">Log in</Link>
        </p>
        <Link href="/" className="auth-back-link">
          Back to landing page
        </Link>
      </div>
    </section>
  );
}
