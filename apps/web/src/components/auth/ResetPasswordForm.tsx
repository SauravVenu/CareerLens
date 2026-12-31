"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";

const GMAIL_LOCAL_PART_PATTERN = /^[A-Za-z0-9_%+-]+(?:\.[A-Za-z0-9_%+-]+)*$/;
const INVALID_GMAIL_MESSAGE =
  "Please enter a valid Gmail address ending in @gmail.com.";

export interface ResetPasswordFormProps {
  /** Optional loading state slot for future auth integration. */
  isSubmitting?: boolean;
  /** Optional error banner slot for future auth integration. */
  serverError?: string | null;
  /** Optional status/confirmation message slot for future auth integration. */
  statusNotice?: string | null;
}

function validateEmail(email: string): string | undefined {
  const trimmed = email.trim();
  if (!trimmed) {
    return "Please enter your email address.";
  }
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0 || atIndex !== trimmed.lastIndexOf("@")) {
    return INVALID_GMAIL_MESSAGE;
  }
  const localPart = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  if (
    !GMAIL_LOCAL_PART_PATTERN.test(localPart) ||
    domain.toLowerCase() !== "gmail.com"
  ) {
    return INVALID_GMAIL_MESSAGE;
  }
  return undefined;
}

export default function ResetPasswordForm({
  isSubmitting = false,
  serverError = null,
  statusNotice = null,
}: ResetPasswordFormProps) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState("");

  const emailRef = useRef<HTMLInputElement | null>(null);

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const nextEmail = event.target.value;
    setEmail(nextEmail);
    if (nextEmail.length > 0 || hasSubmitted || error) {
      setError(validateEmail(nextEmail) ?? "");
    }
  }

  function handleBlur() {
    if (email.length === 0 && !hasSubmitted && !error) {
      return;
    }
    setError(validateEmail(email) ?? "");
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    setHasSubmitted(true);

    const validationError = validateEmail(email);
    if (validationError) {
      setError(validationError);
      emailRef.current?.focus();
      return;
    }

    setError("");
    setSubmittedEmail(email.trim());
  }

  function handleResetView() {
    setSubmittedEmail("");
    setHasSubmitted(false);
    setError("");
    window.setTimeout(() => {
      emailRef.current?.focus();
    }, 0);
  }

  const liveValidationError = validateEmail(email);
  const showConfirmation = Boolean(statusNotice || submittedEmail);

  return (
    <section className="auth-card" aria-labelledby="reset-heading">
      <div className="auth-heading">
        <span className="auth-eyebrow">Account recovery</span>
        <h1 id="reset-heading">Reset your password</h1>
        <p>
          Enter your email address to prepare a password reset request.
        </p>
      </div>

      {showConfirmation ? (
        <div className="auth-confirm-box" role="status" aria-live="polite">
          <p className="auth-feedback auth-success">
            {statusNotice ? (
              statusNotice
            ) : (
              <>
                Email address verified for <strong>{submittedEmail}</strong>. Password reset delivery is not connected yet, so no email has been sent. Once account recovery is live, reset instructions will be sent to this address.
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
          aria-labelledby="reset-heading"
          aria-busy={isSubmitting || undefined}
        >
          <div className="auth-field">
            <label htmlFor="reset-email">Email address</label>
            <span id="reset-email-hint" className="auth-hint">
              Enter the @gmail.com email address you used for your CareerLens account.
            </span>
            <input
              ref={emailRef}
              id="reset-email"
              name="email"
              type="email"
              className="auth-input"
              placeholder="you@gmail.com"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="done"
              required
              disabled={isSubmitting}
              value={email}
              onChange={handleChange}
              onBlur={handleBlur}
              aria-invalid={Boolean(error) || undefined}
              aria-describedby={
                error ? "reset-email-hint reset-email-error" : "reset-email-hint"
              }
            />
            {error && (
              <p id="reset-email-error" className="auth-field-error" role="alert">
                {error}
              </p>
            )}
          </div>

          {serverError && (
            <p className="auth-feedback auth-error" role="alert">
              {serverError}
            </p>
          )}

          {!serverError && hasSubmitted && error && (
            <p className="auth-feedback auth-error" role="alert">
              Please fix the highlighted email field above to continue.
            </p>
          )}

          {isSubmitting && (
            <p
              className="auth-feedback auth-info"
              role="status"
              aria-live="polite"
            >
              Checking your reset request...
            </p>
          )}

          <button
            type="submit"
            className="btn btn-primary auth-submit"
            disabled={isSubmitting || Boolean(liveValidationError)}
          >
            {isSubmitting ? (
              <>
                <span className="auth-spinner" aria-hidden="true" />
                <span>Submitting...</span>
              </>
            ) : (
              <>
                Continue <span aria-hidden="true">&rarr;</span>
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
