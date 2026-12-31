"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AuthServiceError,
  fetchAuthMe,
  resolvePostAuthRoute,
  signUpWithEmail,
} from "@/lib/authService";
import GoogleAuthButton from "./GoogleAuthButton";

type FieldName = "fullName" | "email" | "password" | "confirmPassword";

interface FormValues {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
}

type FieldErrors = Partial<Record<FieldName, string>>;

const FIELD_ORDER: FieldName[] = [
  "fullName",
  "email",
  "password",
  "confirmPassword",
];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

function validateField(field: FieldName, values: FormValues): string | undefined {
  switch (field) {
    case "fullName":
      if (!values.fullName.trim()) {
        return "Please enter your full name.";
      }
      return undefined;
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
        return "Please create a password.";
      }
      if (values.password.length < MIN_PASSWORD_LENGTH) {
        return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
      }
      if (values.password.length > MAX_PASSWORD_LENGTH) {
        return `Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`;
      }
      return undefined;
    case "confirmPassword":
      if (!values.confirmPassword) {
        return "Please confirm your password.";
      }
      if (values.confirmPassword.length > MAX_PASSWORD_LENGTH) {
        return `Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`;
      }
      if (values.confirmPassword !== values.password) {
        return "Passwords do not match. Enter the same password again.";
      }
      return undefined;
  }
}

export interface SignupFormProps {
  /** Optional submitting state slot for future auth integration. */
  isSubmitting?: boolean;
  /** Optional Google button loading state slot for future auth integration. */
  isGoogleSubmitting?: boolean;
  /** Optional server error banner slot for future auth integration. */
  serverError?: string | null;
  /** Optional status message slot for future auth integration. */
  statusNotice?: string | null;
}

export default function SignupForm({
  isSubmitting: externalIsSubmitting = false,
  isGoogleSubmitting = false,
  serverError = null,
  statusNotice = null,
}: SignupFormProps) {
  const router = useRouter();
  const [values, setValues] = useState<FormValues>({
    fullName: "",
    email: "",
    password: "",
    confirmPassword: "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [internalIsSubmitting, setInternalIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [googleNotice, setGoogleNotice] = useState("");

  const activeError = serverError || submitError;

  const fullNameRef = useRef<HTMLInputElement | null>(null);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const confirmPasswordRef = useRef<HTMLInputElement | null>(null);

  const fieldRefs: Record<FieldName, React.RefObject<HTMLInputElement | null>> = {
    fullName: fullNameRef,
    email: emailRef,
    password: passwordRef,
    confirmPassword: confirmPasswordRef,
  };

  function handleTextChange(
    field: "fullName" | "email" | "password" | "confirmPassword"
  ) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const nextValues: FormValues = {
        ...values,
        [field]: event.target.value,
      };
      setValues(nextValues);
      if (submitError) setSubmitError("");
      if (googleNotice) setGoogleNotice("");

      if (errors[field] || (field === "password" && errors.confirmPassword)) {
        setErrors((prev) => {
          const next = { ...prev };
          if (prev[field]) {
            const msg = validateField(field, nextValues);
            if (msg) next[field] = msg;
            else delete next[field];
          }
          if (field === "password" && prev.confirmPassword) {
            const confirmMsg = validateField("confirmPassword", nextValues);
            if (confirmMsg) next.confirmPassword = confirmMsg;
            else delete next.confirmPassword;
          }
          return next;
        });
      }
    };
  }

  function handleBlur(
    field: "fullName" | "email" | "password" | "confirmPassword"
  ) {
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
  const submitting = externalIsSubmitting || internalIsSubmitting;
  const isBusy = submitting || isGoogleSubmitting;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy) return;
    setSubmitError("");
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
    setInternalIsSubmitting(true);
    const trimmedEmail = values.email.trim();

    try {
      const result = await signUpWithEmail({
        email: trimmedEmail,
        password: values.password,
        fullName: values.fullName.trim(),
      });

      if (result.needsEmailVerification) {
        router.push(`/verify-email?email=${encodeURIComponent(result.email)}`);
        return;
      }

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
        setSubmitError("Unable to create your account right now. Please try again.");
      }
    } finally {
      setInternalIsSubmitting(false);
    }
  }

  function handleGoogleClick() {
    if (isBusy) return;
    setGoogleNotice(
      "Google sign-in is coming soon. Please sign up with your email for now."
    );
  }

  return (
    <section className="auth-card" aria-labelledby="signup-heading">
      <div className="auth-heading">
        <span className="auth-eyebrow">Student signup</span>
        <h1 id="signup-heading">Create your account</h1>
        <p>
          Start exploring career paths built around your subjects, skills, and interests.
        </p>
      </div>

      <form
        className="auth-form"
        onSubmit={handleSubmit}
        noValidate
        aria-labelledby="signup-heading"
        aria-busy={isBusy || undefined}
      >
        <div className="auth-field">
          <label htmlFor="signup-fullName">Full name</label>
          <input
            ref={fullNameRef}
            id="signup-fullName"
            name="fullName"
            type="text"
            className="auth-input"
            placeholder="Enter your full name"
            autoComplete="name"
            enterKeyHint="next"
            required
            disabled={isBusy}
            value={values.fullName}
            onChange={handleTextChange("fullName")}
            onBlur={handleBlur("fullName")}
            aria-invalid={Boolean(errors.fullName)}
            aria-describedby={errors.fullName ? "signup-fullName-error" : undefined}
          />
          {errors.fullName && (
            <p id="signup-fullName-error" className="auth-field-error" role="alert">
              {errors.fullName}
            </p>
          )}
        </div>

        <div className="auth-field">
          <label htmlFor="signup-email">Email address</label>
          <input
            ref={emailRef}
            id="signup-email"
            name="email"
            type="email"
            className="auth-input"
            placeholder="you@example.com"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="next"
            required
            disabled={isBusy}
            value={values.email}
            onChange={handleTextChange("email")}
            onBlur={handleBlur("email")}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "signup-email-error" : undefined}
          />
          {errors.email && (
            <p id="signup-email-error" className="auth-field-error" role="alert">
              {errors.email}
            </p>
          )}
        </div>

        <div className="auth-field">
          <label htmlFor="signup-password">Password</label>
          <span id="signup-password-hint" className="auth-hint">
            Use 8 to 128 characters. Letters, numbers, and special characters are allowed.
          </span>
          <div className="auth-password-wrap">
            <input
              ref={passwordRef}
              id="signup-password"
              name="password"
              type={showPassword ? "text" : "password"}
              className="auth-input auth-password-input"
              placeholder="Create a password"
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={MAX_PASSWORD_LENGTH}
              enterKeyHint="next"
              required
              disabled={isBusy}
              value={values.password}
              onChange={handleTextChange("password")}
              onBlur={handleBlur("password")}
              aria-invalid={Boolean(errors.password)}
              aria-describedby={
                errors.password
                  ? "signup-password-hint signup-password-error"
                  : "signup-password-hint"
              }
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
            <p id="signup-password-error" className="auth-field-error" role="alert">
              {errors.password}
            </p>
          )}
        </div>

        <div className="auth-field">
          <label htmlFor="signup-confirmPassword">Confirm password</label>
          <div className="auth-password-wrap">
            <input
              ref={confirmPasswordRef}
              id="signup-confirmPassword"
              name="confirmPassword"
              type={showConfirmPassword ? "text" : "password"}
              className="auth-input auth-password-input"
              placeholder="Re-enter your password"
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={MAX_PASSWORD_LENGTH}
              enterKeyHint="done"
              required
              disabled={isBusy}
              value={values.confirmPassword}
              onChange={handleTextChange("confirmPassword")}
              onBlur={handleBlur("confirmPassword")}
              aria-invalid={Boolean(errors.confirmPassword)}
              aria-describedby={
                errors.confirmPassword ? "signup-confirmPassword-error" : undefined
              }
            />
            <button
              type="button"
              className="auth-toggle"
              disabled={isBusy}
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              aria-pressed={showConfirmPassword}
              aria-label={
                showConfirmPassword ? "Hide confirm password" : "Show confirm password"
              }
            >
              {showConfirmPassword ? "Hide" : "Show"}
            </button>
          </div>
          {errors.confirmPassword && (
            <p
              id="signup-confirmPassword-error"
              className="auth-field-error"
              role="alert"
            >
              {errors.confirmPassword}
            </p>
          )}
        </div>

        {activeError && (
          <p className="auth-feedback auth-error" role="alert">
            {activeError}
          </p>
        )}

        {!activeError && hasSubmitted && hasErrors && (
          <p className="auth-feedback auth-error" role="alert">
            Please fix the highlighted fields above to continue.
          </p>
        )}

        {submitting && (
          <p className="auth-feedback auth-info" role="status" aria-live="polite">
            Preparing your email verification...
          </p>
        )}

        {statusNotice && (
          <p className="auth-feedback auth-success" role="status" aria-live="polite">
            {statusNotice}
          </p>
        )}

        <button
          type="submit"
          className="btn btn-primary auth-submit"
          disabled={isBusy || hasErrors}
        >
          {submitting ? (
            <>
              <span className="auth-spinner" aria-hidden="true" />
              <span>Creating account...</span>
            </>
          ) : (
            <>
              Create account <span aria-hidden="true">&rarr;</span>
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
          Already have an account? <Link href="/login">Log in</Link>
        </p>
        <Link href="/" className="auth-back-link">
          &larr; Back to landing page
        </Link>
      </div>
    </section>
  );
}
