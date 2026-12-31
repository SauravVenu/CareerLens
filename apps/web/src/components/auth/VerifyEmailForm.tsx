"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type FocusEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AuthServiceError,
  fetchAuthMe,
  resendSignupOtp,
  resolvePostAuthRoute,
  verifyEmailOtp,
} from "@/lib/authService";
import {
  OTP_LENGTH,
  RESEND_COOLDOWN_SECONDS,
  applyOtpInputChange,
  applyOtpKeyDown,
  applyOtpPaste,
  canResendOtp,
  createEmptyOtpDigits,
  getFirstEmptyOtpIndex,
  isValidOtpCode,
  joinOtpDigits,
  resolveOtpServerError,
  tickResendCooldown,
  validateOtpDigits,
  type OtpErrorKind,
} from "./otpInputModel";

export interface VerifyEmailFormProps {
  /** Optional verifying state slot for future Supabase Auth integration. */
  isSubmitting?: boolean;
  /** Optional resending state slot for future Supabase Auth integration. */
  isResending?: boolean;
  /** Optional server error banner slot for future Supabase Auth integration. */
  serverError?: string | null;
  /** Optional preset error kind ("invalid" | "expired" | "incorrect"). */
  otpErrorKind?: OtpErrorKind | null;
  /** Optional verified status notice slot from future Supabase Auth integration. */
  statusNotice?: string | null;
  /** Optional verification handler for future Supabase Auth integration. */
  onVerify?: (code: string) => void | Promise<void>;
  /** Optional resend handler for future Supabase Auth integration. */
  onResend?: () => void | Promise<void>;
}

export default function VerifyEmailForm({
  isSubmitting: externalIsSubmitting = false,
  isResending: externalIsResending = false,
  serverError = null,
  otpErrorKind = null,
  statusNotice = null,
  onVerify,
  onResend,
}: VerifyEmailFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const email = searchParams.get("email")?.trim() ?? "";

  const [digits, setDigits] = useState<string[]>(createEmptyOtpDigits);
  const [error, setError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [internalIsVerifying, setInternalIsVerifying] = useState(false);
  const [internalIsResending, setInternalIsResending] = useState(false);
  const [localNotice, setLocalNotice] = useState("");
  const [resendNotice, setResendNotice] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(RESEND_COOLDOWN_SECONDS);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const isSubmitting = externalIsSubmitting || internalIsVerifying;
  const isResending = externalIsResending || internalIsResending;
  const isBusy = isSubmitting || isResending;
  const effectiveServerError =
    resolveOtpServerError(serverError, otpErrorKind) || submitError || null;

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timerId = window.setInterval(() => {
      setSecondsLeft((prev) => tickResendCooldown(prev));
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [secondsLeft]);

  function focusDigit(index: number) {
    inputRefs.current[index]?.focus();
  }

  function applyUpdate(nextDigits: string[], focusIndex: number) {
    setDigits(nextDigits);
    if (localNotice) setLocalNotice("");
    if (resendNotice) setResendNotice("");
    if (submitError) setSubmitError("");
    if (error && isValidOtpCode(joinOtpDigits(nextDigits))) {
      setError("");
    }
    window.setTimeout(() => {
      focusDigit(focusIndex);
    }, 0);
  }

  function handleDigitChange(index: number, event: ChangeEvent<HTMLInputElement>) {
    if (isBusy) return;
    const result = applyOtpInputChange(digits, index, event.target.value);
    setDigits(result.digits);
    if (localNotice) setLocalNotice("");
    if (resendNotice) setResendNotice("");
    if (error && isValidOtpCode(joinOtpDigits(result.digits))) {
      setError("");
    }
    if (result.focusIndex !== index) {
      focusDigit(result.focusIndex);
    }
  }

  function handleDigitKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (isBusy) return;
    const result = applyOtpKeyDown(digits, index, event.key);
    if (result) {
      event.preventDefault();
      applyUpdate(result.digits, result.focusIndex);
      return;
    }

    if (
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !/^\d$/.test(event.key)
    ) {
      event.preventDefault();
    }
  }

  function handleDigitPaste(index: number, event: ClipboardEvent<HTMLInputElement>) {
    if (isBusy) return;
    event.preventDefault();
    const pastedText = event.clipboardData.getData("text");
    const result = applyOtpPaste(digits, index, pastedText);
    applyUpdate(result.digits, result.focusIndex);
  }

  function handleGroupBlur(event: FocusEvent<HTMLDivElement>) {
    const nextFocused = event.relatedTarget as Node | null;
    if (nextFocused && event.currentTarget.contains(nextFocused)) {
      return;
    }
    const joined = joinOtpDigits(digits);
    if (joined.length === 0 && !hasSubmitted && !error) {
      return;
    }
    setError(validateOtpDigits(digits) ?? "");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy) return;
    setHasSubmitted(true);
    setLocalNotice("");
    setResendNotice("");
    setSubmitError("");

    const validationError = validateOtpDigits(digits);
    if (validationError) {
      setError(validationError);
      focusDigit(getFirstEmptyOtpIndex(digits));
      return;
    }

    setError("");
    const code = joinOtpDigits(digits);
    if (onVerify) {
      await onVerify(code);
      return;
    }

    setInternalIsVerifying(true);
    try {
      await verifyEmailOtp({ email, token: code });
      setLocalNotice("Email verified! Setting up your account...");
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
      setInternalIsVerifying(false);
    }
  }

  async function handleResend() {
    if (!canResendOtp(secondsLeft, isBusy)) return;
    setLocalNotice("");
    setResendNotice("");
    setSubmitError("");

    if (onResend) {
      setSecondsLeft(RESEND_COOLDOWN_SECONDS);
      await onResend();
      focusDigit(0);
      return;
    }

    setInternalIsResending(true);
    try {
      await resendSignupOtp(email);
      setSecondsLeft(RESEND_COOLDOWN_SECONDS);
      setResendNotice("A new 6-digit verification code has been sent to your email.");
      focusDigit(0);
    } catch (err) {
      if (err instanceof AuthServiceError) {
        setSubmitError(err.message);
      } else {
        setSubmitError("Unable to resend the verification code. Please try again.");
      }
    } finally {
      setInternalIsResending(false);
    }
  }

  const describedBy =
    [
      "otp-hint",
      error ? "otp-error" : "",
      effectiveServerError ? "otp-server-error" : "",
    ]
      .filter(Boolean)
      .join(" ") || undefined;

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
        aria-busy={isBusy || undefined}
      >
        <div className="auth-field">
          <span id="otp-group-label" className="auth-legend">
            6-digit verification code
          </span>
          <span id="otp-hint" className="auth-hint">
            Enter your 6-digit code. You can type or paste all 6 digits at once.
          </span>
          <div
            className="auth-otp-grid"
            role="group"
            aria-labelledby="otp-group-label"
            aria-describedby={describedBy}
            onBlur={handleGroupBlur}
          >
            {digits.map((digit, index) => (
              <input
                key={index}
                ref={(el) => {
                  inputRefs.current[index] = el;
                }}
                id={`otp-digit-${index + 1}`}
                name={`otp-digit-${index + 1}`}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete={index === 0 ? "one-time-code" : "off"}
                enterKeyHint={index === OTP_LENGTH - 1 ? "done" : "next"}
                disabled={isBusy}
                className={
                  digit
                    ? "auth-input auth-otp-box filled"
                    : "auth-input auth-otp-box"
                }
                aria-label={`Digit ${index + 1} of ${OTP_LENGTH}`}
                aria-invalid={Boolean(error || effectiveServerError) || undefined}
                aria-describedby={describedBy}
                value={digit}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => handleDigitChange(index, event)}
                onKeyDown={(event) => handleDigitKeyDown(index, event)}
                onPaste={(event) => handleDigitPaste(index, event)}
              />
            ))}
          </div>
          {error && (
            <p id="otp-error" className="auth-field-error" role="alert">
              {error}
            </p>
          )}
        </div>

        {effectiveServerError && (
          <p id="otp-server-error" className="auth-feedback auth-error" role="alert">
            {effectiveServerError}
          </p>
        )}

        {!effectiveServerError && hasSubmitted && error && (
          <p className="auth-feedback auth-error" role="alert">
            Please enter a complete 6-digit numeric code to continue.
          </p>
        )}

        {isSubmitting && (
          <p className="auth-feedback auth-info" role="status" aria-live="polite">
            Verifying code...
          </p>
        )}

        {statusNotice && (
          <p className="auth-feedback auth-success" role="status" aria-live="polite">
            {statusNotice}
          </p>
        )}

        {!statusNotice && localNotice && (
          <p className="auth-feedback auth-success" role="status" aria-live="polite">
            {localNotice}
          </p>
        )}

        <button
          type="submit"
          className="btn btn-primary auth-submit"
          disabled={isBusy || Boolean(error)}
        >
          {isSubmitting ? (
            <>
              <span className="auth-spinner" aria-hidden="true" />
              <span>Verifying...</span>
            </>
          ) : (
            <>
              Verify email <span aria-hidden="true">&rarr;</span>
            </>
          )}
        </button>
      </form>

      <div className="auth-resend-row">
        <span>Didn&rsquo;t receive a code?</span>
        <button
          type="button"
          className="auth-resend-btn"
          disabled={!canResendOtp(secondsLeft, isBusy)}
          onClick={handleResend}
        >
          {isResending
            ? "Resending..."
            : secondsLeft > 0
              ? `Resend code in ${secondsLeft}s`
              : "Resend code"}
        </button>
      </div>

      {resendNotice && (
        <p className="auth-feedback auth-info" role="status" aria-live="polite">
          {resendNotice}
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
