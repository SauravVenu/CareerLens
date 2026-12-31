"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { AuthServiceError, requestPasswordReset } from "@/lib/authService";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateEmail(email: string): string | undefined {
  if (!email.trim()) {
    return "Please enter your email address.";
  }
  if (!EMAIL_PATTERN.test(email.trim())) {
    return "Enter a valid email address, such as you@example.com.";
  }
  return undefined;
}

export interface ForgotPasswordFormProps {
  /** Optional submitting state slot for future auth integration. */
  isSubmitting?: boolean;
  /** Optional server error banner slot for future auth integration. */
  serverError?: string | null;
  /** Optional confirmation notice slot for future auth integration. */
  statusNotice?: string | null;
}

export default function ForgotPasswordForm({
  isSubmitting: externalIsSubmitting = false,
  serverError = null,
  statusNotice = null,
}: ForgotPasswordFormProps) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [internalIsSubmitting, setInternalIsSubmitting] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState("");

  const isSubmitting = externalIsSubmitting || internalIsSubmitting;
  const activeError = serverError || submitError;

  const emailRef = useRef<HTMLInputElement | null>(null);

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const nextEmail = event.target.value;
    setEmail(nextEmail);
    if (submitError) setSubmitError("");
    if (error) {
      setError(validateEmail(nextEmail) ?? "");
    }
  }

  function handleBlur() {
    if (email.length === 0 && !hasSubmitted && !error) {
      return;
    }
    setError(validateEmail(email) ?? "");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    setHasSubmitted(true);
    setSubmitError("");

    const validationError = validateEmail(email);
    if (validationError) {
      setError(validationError);
      emailRef.current?.focus();
      return;
    }

    setError("");
    setInternalIsSubmitting(true);
    const trimmedEmail = email.trim();
    const redirectTo =
      typeof window !== "undefined"
        ? `${window.location.origin}/auth/callback?next=/reset-password`
        : "/auth/callback?next=/reset-password";

    try {
      await requestPasswordReset(trimmedEmail, redirectTo);
      setSubmittedEmail(trimmedEmail);
    } catch (err) {
      if (err instanceof AuthServiceError) {
        setSubmitError(err.message);
      } else {
        setSubmitError("Unable to send a reset link right now. Please try again.");
      }
    } finally {
      setInternalIsSubmitting(false);
    }
  }

  function handleResetView() {
    setSubmittedEmail("");
    setHasSubmitted(false);
    setError("");
    window.setTimeout(() => {
      emailRef.current?.focus();
    }, 0);
  }

  const showConfirmation = Boolean(statusNotice || submittedEmail);

  return (
    <section className="auth-card" aria-labelledby="forgot-heading">
      <div className="auth-heading">
        <span className="auth-eyebrow">Password reset</span>
        <h1 id="forgot-heading">Forgot your password?</h1>
        <p>
          Enter your email address and we&rsquo;ll help you reset your password.
        </p>
      </div>

      {showConfirmation ? (
        <div className="auth-confirm-box" role="status" aria-live="polite">
          <p className="auth-feedback auth-success">
            {statusNotice ? (
              statusNotice
            ) : (
              <>
                If an account exists for <strong>{submittedEmail}</strong>, a password reset link has been sent. Check your inbox and spam folder.
              </>
            )}
          </p>
          <div className="auth-confirm-actions">
            <Link href="/login" className="btn btn-primary auth-submit">
              Return to log in <span aria-hidden="true">&rarr;</span>
            </Link>
            <button
              type="button"
              className="btn btn-white auth-secondary-btn"
              onClick={handleResetView}
            >
              Use a different email
            </button>
          </div>
        </div>
      ) : (
        <form
          className="auth-form"
          onSubmit={handleSubmit}
          noValidate
          aria-labelledby="forgot-heading"
          aria-busy={isSubmitting || undefined}
        >
          <div className="auth-field">
            <label htmlFor="forgot-email">Email address</label>
            <input
              ref={emailRef}
              id="forgot-email"
              name="email"
              type="email"
              className="auth-input"
              placeholder="you@example.com"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="done"
              required
              disabled={isSubmitting}
              value={email}
              onChange={handleChange}
              onBlur={handleBlur}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "forgot-email-error" : undefined}
            />
            {error && (
              <p id="forgot-email-error" className="auth-field-error" role="alert">
                {error}
              </p>
            )}
          </div>

          {activeError && (
            <p className="auth-feedback auth-error" role="alert">
              {activeError}
            </p>
          )}

          {!activeError && hasSubmitted && error && (
            <p className="auth-feedback auth-error" role="alert">
              Please fix the highlighted email field above to continue.
            </p>
          )}

          {isSubmitting && (
            <p className="auth-feedback auth-info" role="status" aria-live="polite">
              Sending your reset request...
            </p>
          )}

          <button
            type="submit"
            className="btn btn-primary auth-submit"
            disabled={isSubmitting || Boolean(error)}
          >
            {isSubmitting ? (
              <>
                <span className="auth-spinner" aria-hidden="true" />
                <span>Sending...</span>
              </>
            ) : (
              <>
                Send reset link <span aria-hidden="true">&rarr;</span>
              </>
            )}
          </button>
        </form>
      )}

      <div className="auth-footer-links">
        <p className="auth-switch">
          Remembered your password? <Link href="/login">Log in</Link>
        </p>
        <Link href="/" className="auth-back-link">
          &larr; Back to landing page
        </Link>
      </div>
    </section>
  );
}
