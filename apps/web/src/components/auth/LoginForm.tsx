"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import GoogleAuthButton from "./GoogleAuthButton";

type FieldName = "email" | "password";

interface FormValues {
  email: string;
  password: string;
}

type FieldErrors = Partial<Record<FieldName, string>>;

const FIELD_ORDER: FieldName[] = ["email", "password"];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

function validateField(field: FieldName, values: FormValues): string | undefined {
  switch (field) {
    case "email":
      if (!values.email.trim()) {
        return "Please enter your email address.";
      }
      if (!EMAIL_PATTERN.test(values.email.trim())) {
        return "Enter a valid email address, such as you@example.com.";
      }
      return undefined;
    case "password":
      if (!values.password) {
        return "Please enter your password.";
      }
      if (values.password.length < MIN_PASSWORD_LENGTH) {
        return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
      }
      if (values.password.length > MAX_PASSWORD_LENGTH) {
        return `Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`;
      }
      return undefined;
  }
}

export interface LoginFormProps {
  /** Optional submitting state slot for future auth integration. */
  isSubmitting?: boolean;
  /** Optional Google button loading state slot for future auth integration. */
  isGoogleSubmitting?: boolean;
  /** Optional server error banner slot for future auth integration. */
  serverError?: string | null;
  /** Optional status message slot for future auth integration. */
  statusNotice?: string | null;
}

export default function LoginForm({
  isSubmitting = false,
  isGoogleSubmitting = false,
  serverError = null,
  statusNotice = null,
}: LoginFormProps) {
  const [values, setValues] = useState<FormValues>({
    email: "",
    password: "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [googleNotice, setGoogleNotice] = useState("");

  const emailRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);

  const fieldRefs: Record<FieldName, React.RefObject<HTMLInputElement | null>> = {
    email: emailRef,
    password: passwordRef,
  };

  function handleChange(field: FieldName) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const nextValues: FormValues = {
        ...values,
        [field]: event.target.value,
      };
      setValues(nextValues);
      if (statusMessage) setStatusMessage("");
      if (googleNotice) setGoogleNotice("");

      if (errors[field]) {
        setErrors((prev) => {
          const next = { ...prev };
          const msg = validateField(field, nextValues);
          if (msg) next[field] = msg;
          else delete next[field];
          return next;
        });
      }
    };
  }

  function handleBlur(field: FieldName) {
    return () => {
      if (values[field].length === 0 && !hasSubmitted && !errors[field]) {
        return;
      }
      const msg = validateField(field, values);
      setErrors((prev) => {
        const next = { ...prev };
        if (msg) next[field] = msg;
        else delete next[field];
        return next;
      });
    };
  }

  const hasErrors = FIELD_ORDER.some((field) => Boolean(errors[field]));
  const isBusy = isSubmitting || isGoogleSubmitting;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy) return;
    setStatusMessage("");
    setGoogleNotice("");
    setHasSubmitted(true);

    const nextErrors: FieldErrors = {};
    for (const field of FIELD_ORDER) {
      const msg = validateField(field, values);
      if (msg) nextErrors[field] = msg;
    }

    const firstInvalid = FIELD_ORDER.find((field) => Boolean(nextErrors[field]));
    if (firstInvalid) {
      setErrors(nextErrors);
      fieldRefs[firstInvalid].current?.focus();
      return;
    }

    setErrors({});
    setHasSubmitted(false);
    setStatusMessage(
      "Thanks for entering your details! Account sign-in will be enabled once student accounts go live."
    );
  }

  function handleGoogleClick() {
    if (isBusy) return;
    setStatusMessage("");
    setGoogleNotice("Google sign-in is coming soon. Please use email for now.");
  }

  const displayedStatus = statusNotice ?? statusMessage;

  return (
    <section className="auth-card" aria-labelledby="login-heading">
      <div className="auth-heading">
        <span className="auth-eyebrow">Welcome back</span>
        <h1 id="login-heading">Log in to CareerLens</h1>
      </div>

      <form
        className="auth-form"
        onSubmit={handleSubmit}
        noValidate
        aria-labelledby="login-heading"
        aria-busy={isBusy || undefined}
      >
        <div className="auth-field">
          <label htmlFor="login-email">Email address</label>
          <input
            ref={emailRef}
            id="login-email"
            name="email"
            type="email"
            className="auth-input"
            placeholder="you@example.com"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="next"
            required
            disabled={isBusy}
            value={values.email}
            onChange={handleChange("email")}
            onBlur={handleBlur("email")}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "login-email-error" : undefined}
          />
          {errors.email && (
            <p id="login-email-error" className="auth-field-error" role="alert">
              {errors.email}
            </p>
          )}
        </div>

        <div className="auth-field">
          <div className="auth-label-row">
            <label htmlFor="login-password">Password</label>
            <Link href="/forgot-password" className="auth-inline-link">
              Forgot password?
            </Link>
          </div>
          <div className="auth-password-wrap">
            <input
              ref={passwordRef}
              id="login-password"
              name="password"
              type={showPassword ? "text" : "password"}
              className="auth-input auth-password-input"
              placeholder="Enter your password"
              autoComplete="current-password"
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={MAX_PASSWORD_LENGTH}
              enterKeyHint="done"
              required
              disabled={isBusy}
              value={values.password}
              onChange={handleChange("password")}
              onBlur={handleBlur("password")}
              aria-invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? "login-password-error" : undefined}
            />
            <button
              type="button"
              className="auth-toggle"
              disabled={isBusy}
              onClick={() => setShowPassword((prev) => !prev)}
              aria-pressed={showPassword}
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
          {errors.password && (
            <p id="login-password-error" className="auth-field-error" role="alert">
              {errors.password}
            </p>
          )}
        </div>

        {serverError && (
          <p className="auth-feedback auth-error" role="alert">
            {serverError}
          </p>
        )}

        {!serverError && hasSubmitted && hasErrors && (
          <p className="auth-feedback auth-error" role="alert">
            Please fix the highlighted fields above to continue.
          </p>
        )}

        {isSubmitting && (
          <p className="auth-feedback auth-info" role="status" aria-live="polite">
            Checking your login details...
          </p>
        )}

        {displayedStatus && (
          <p className="auth-feedback auth-success" role="status" aria-live="polite">
            {displayedStatus}
          </p>
        )}

        <button
          type="submit"
          className="btn btn-primary auth-submit"
          disabled={isBusy || hasErrors}
        >
          {isSubmitting ? (
            <>
              <span className="auth-spinner" aria-hidden="true" />
              <span>Logging in...</span>
            </>
          ) : (
            <>
              Log in <span aria-hidden="true">&rarr;</span>
            </>
          )}
        </button>
      </form>

      <div className="auth-divider" aria-hidden="true">
        <span>or</span>
      </div>

      <GoogleAuthButton
        onClick={handleGoogleClick}
        disabled={isBusy}
        isLoading={isGoogleSubmitting}
      />

      {googleNotice && (
        <p className="auth-feedback auth-info" role="status" aria-live="polite">
          {googleNotice}
        </p>
      )}

      <div className="auth-footer-links">
        <p className="auth-switch">
          New to CareerLens? <Link href="/signup">Sign up</Link>
        </p>
        <Link href="/" className="auth-back-link">
          &larr; Back to landing page
        </Link>
      </div>
    </section>
  );
}
