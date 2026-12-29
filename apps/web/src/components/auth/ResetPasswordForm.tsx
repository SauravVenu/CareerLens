"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthServiceError, updatePassword } from "@/lib/authService";

type FieldName = "password" | "confirmPassword";

interface FormValues {
  password: string;
  confirmPassword: string;
}

type FieldErrors = Partial<Record<FieldName, string>>;

const FIELD_ORDER: FieldName[] = ["password", "confirmPassword"];

function validateField(field: FieldName, values: FormValues): string | undefined {
  switch (field) {
    case "password":
      if (!values.password) {
        return "Please enter a new password.";
      }
      if (values.password.length < 8) {
        return "Password must be at least 8 characters long.";
      }
      return undefined;
    case "confirmPassword":
      if (!values.confirmPassword) {
        return "Please confirm your new password.";
      }
      if (values.confirmPassword !== values.password) {
        return "Passwords do not match. Enter the same password again.";
      }
      return undefined;
  }
}

export default function ResetPasswordForm() {
  const router = useRouter();
  const [values, setValues] = useState<FormValues>({
    password: "",
    confirmPassword: "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const passwordRef = useRef<HTMLInputElement | null>(null);
  const confirmPasswordRef = useRef<HTMLInputElement | null>(null);

  const fieldRefs: Record<FieldName, React.RefObject<HTMLInputElement | null>> = {
    password: passwordRef,
    confirmPassword: confirmPasswordRef,
  };

  function handleChange(field: FieldName) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const nextValues: FormValues = {
        ...values,
        [field]: event.target.value,
      };
      setValues(nextValues);
      if (submitError) setSubmitError("");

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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError("");
    setSuccessMessage("");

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
    setIsSubmitting(true);
    try {
      await updatePassword(values.password);
      setSuccessMessage("Your password has been updated. Redirecting to log in...");
      window.setTimeout(() => {
        router.replace("/login");
      }, 1200);
    } catch (err) {
      if (err instanceof AuthServiceError) {
        setSubmitError(err.message);
      } else {
        setSubmitError("Unable to update your password. Please request a new reset link.");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="auth-card" aria-labelledby="reset-heading">
      <div className="auth-heading">
        <span className="auth-eyebrow">Password reset</span>
        <h1 id="reset-heading">Choose a new password</h1>
        <p>Enter a new password for your CareerLens account.</p>
      </div>

      <form
        className="auth-form"
        onSubmit={handleSubmit}
        noValidate
        aria-labelledby="reset-heading"
      >
        <div className="auth-field">
          <label htmlFor="reset-password">New password</label>
          <span id="reset-password-hint" className="auth-hint">
            Use at least 8 characters.
          </span>
          <div className="auth-password-wrap">
            <input
              ref={passwordRef}
              id="reset-password"
              name="password"
              type={showPassword ? "text" : "password"}
              className="auth-input auth-password-input"
              placeholder="Create a new password"
              autoComplete="new-password"
              minLength={8}
              enterKeyHint="next"
              required
              disabled={isSubmitting}
              value={values.password}
              onChange={handleChange("password")}
              aria-invalid={Boolean(errors.password)}
              aria-describedby={
                errors.password
                  ? "reset-password-hint reset-password-error"
                  : "reset-password-hint"
              }
            />
            <button
              type="button"
              className="auth-toggle"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-pressed={showPassword}
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
          {errors.password && (
            <p id="reset-password-error" className="auth-field-error">
              {errors.password}
            </p>
          )}
        </div>

        <div className="auth-field">
          <label htmlFor="reset-confirmPassword">Confirm new password</label>
          <div className="auth-password-wrap">
            <input
              ref={confirmPasswordRef}
              id="reset-confirmPassword"
              name="confirmPassword"
              type={showConfirmPassword ? "text" : "password"}
              className="auth-input auth-password-input"
              placeholder="Re-enter your new password"
              autoComplete="new-password"
              minLength={8}
              enterKeyHint="done"
              required
              disabled={isSubmitting}
              value={values.confirmPassword}
              onChange={handleChange("confirmPassword")}
              aria-invalid={Boolean(errors.confirmPassword)}
              aria-describedby={
                errors.confirmPassword ? "reset-confirmPassword-error" : undefined
              }
            />
            <button
              type="button"
              className="auth-toggle"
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
            <p id="reset-confirmPassword-error" className="auth-field-error">
              {errors.confirmPassword}
            </p>
          )}
        </div>

        {submitError && (
          <p className="auth-feedback auth-error" role="alert">
            {submitError}
          </p>
        )}

        {successMessage && (
          <p className="auth-feedback auth-success" role="status" aria-live="polite">
            {successMessage}
          </p>
        )}

        <button
          type="submit"
          className="btn btn-primary auth-submit"
          disabled={isSubmitting}
        >
          {isSubmitting ? "Updating password..." : "Update password"}{" "}
          <span aria-hidden="true">&rarr;</span>
        </button>
      </form>

      <div className="auth-footer-links">
        <p className="auth-switch">
          Need a new link? <Link href="/forgot-password">Request password reset</Link>
        </p>
        <Link href="/login" className="auth-back-link">
          &larr; Back to log in
        </Link>
      </div>
    </section>
  );
}
