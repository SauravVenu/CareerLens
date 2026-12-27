"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import GoogleAuthButton from "./GoogleAuthButton";

type EducationLevel = "10th" | "12th";
type FieldName =
  | "fullName"
  | "email"
  | "password"
  | "confirmPassword"
  | "educationLevel";

interface FormValues {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
  educationLevel: "" | EducationLevel;
}

type FieldErrors = Partial<Record<FieldName, string>>;

const FIELD_ORDER: FieldName[] = [
  "fullName",
  "email",
  "password",
  "confirmPassword",
  "educationLevel",
];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
      if (values.password.length < 8) {
        return "Password must be at least 8 characters long.";
      }
      return undefined;
    case "confirmPassword":
      if (!values.confirmPassword) {
        return "Please confirm your password.";
      }
      if (values.confirmPassword !== values.password) {
        return "Passwords do not match. Enter the same password again.";
      }
      return undefined;
    case "educationLevel":
      if (values.educationLevel !== "10th" && values.educationLevel !== "12th") {
        return "Please select your current education level.";
      }
      return undefined;
  }
}

export default function SignupForm() {
  const router = useRouter();
  const [values, setValues] = useState<FormValues>({
    fullName: "",
    email: "",
    password: "",
    confirmPassword: "",
    educationLevel: "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [googleNotice, setGoogleNotice] = useState("");

  const fullNameRef = useRef<HTMLInputElement | null>(null);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const confirmPasswordRef = useRef<HTMLInputElement | null>(null);
  const grade10Ref = useRef<HTMLInputElement | null>(null);

  const fieldRefs: Record<FieldName, React.RefObject<HTMLInputElement | null>> = {
    fullName: fullNameRef,
    email: emailRef,
    password: passwordRef,
    confirmPassword: confirmPasswordRef,
    educationLevel: grade10Ref,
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

  function handleEducationChange(level: EducationLevel) {
    setValues((prev) => ({ ...prev, educationLevel: level }));
    if (googleNotice) setGoogleNotice("");

    if (errors.educationLevel) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next.educationLevel;
        return next;
      });
    }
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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
    const trimmedEmail = values.email.trim();
    router.push(`/verify-email?email=${encodeURIComponent(trimmedEmail)}`);
  }

  function handleGoogleClick() {
    setGoogleNotice(
      "Google sign-in is coming soon. Please sign up with your email for now."
    );
  }

  const hasErrors = FIELD_ORDER.some((field) => Boolean(errors[field]));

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
            value={values.fullName}
            onChange={handleTextChange("fullName")}
            onBlur={handleBlur("fullName")}
            aria-invalid={Boolean(errors.fullName)}
            aria-describedby={errors.fullName ? "signup-fullName-error" : undefined}
          />
          {errors.fullName && (
            <p id="signup-fullName-error" className="auth-field-error">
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
            value={values.email}
            onChange={handleTextChange("email")}
            onBlur={handleBlur("email")}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "signup-email-error" : undefined}
          />
          {errors.email && (
            <p id="signup-email-error" className="auth-field-error">
              {errors.email}
            </p>
          )}
        </div>

        <div className="auth-field">
          <label htmlFor="signup-password">Password</label>
          <span id="signup-password-hint" className="auth-hint">
            Use at least 8 characters.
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
              minLength={8}
              enterKeyHint="next"
              required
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
              onClick={() => setShowPassword((prev) => !prev)}
              aria-pressed={showPassword}
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
          {errors.password && (
            <p id="signup-password-error" className="auth-field-error">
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
              minLength={8}
              enterKeyHint="next"
              required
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
            <p id="signup-confirmPassword-error" className="auth-field-error">
              {errors.confirmPassword}
            </p>
          )}
        </div>

        <fieldset
          className="auth-fieldset"
          aria-describedby={errors.educationLevel ? "signup-education-error" : undefined}
        >
          <legend className="auth-legend">Education level</legend>
          <div className="auth-radio-grid">
            <label
              className={`auth-radio-card${
                values.educationLevel === "10th" ? " selected" : ""
              }${errors.educationLevel ? " invalid" : ""}`}
            >
              <input
                ref={grade10Ref}
                type="radio"
                className="visually-hidden"
                name="educationLevel"
                value="10th"
                checked={values.educationLevel === "10th"}
                onChange={() => handleEducationChange("10th")}
              />
              <span className="auth-radio-dot" aria-hidden="true" />
              <span className="auth-radio-copy">
                <span className="auth-radio-title">Class 10th</span>
                <span className="auth-radio-sub">Choosing streams</span>
              </span>
            </label>

            <label
              className={`auth-radio-card${
                values.educationLevel === "12th" ? " selected" : ""
              }${errors.educationLevel ? " invalid" : ""}`}
            >
              <input
                type="radio"
                className="visually-hidden"
                name="educationLevel"
                value="12th"
                checked={values.educationLevel === "12th"}
                onChange={() => handleEducationChange("12th")}
              />
              <span className="auth-radio-dot" aria-hidden="true" />
              <span className="auth-radio-copy">
                <span className="auth-radio-title">Class 12th</span>
                <span className="auth-radio-sub">Planning next steps</span>
              </span>
            </label>
          </div>
          {errors.educationLevel && (
            <p id="signup-education-error" className="auth-field-error">
              {errors.educationLevel}
            </p>
          )}
        </fieldset>

        {hasSubmitted && hasErrors && (
          <p className="auth-feedback auth-error" role="alert">
            Please fix the highlighted fields above to continue.
          </p>
        )}

        <button type="submit" className="btn btn-primary auth-submit">
          Create account <span aria-hidden="true">&rarr;</span>
        </button>
      </form>

      <div className="auth-divider" aria-hidden="true">
        <span>or</span>
      </div>

      <GoogleAuthButton onClick={handleGoogleClick} />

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
