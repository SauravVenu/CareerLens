"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AuthServiceError,
  fetchAuthMe,
  resolvePostAuthRoute,
  signInWithEmail,
} from "@/lib/authService";
import GoogleAuthButton from "./GoogleAuthButton";

type FieldName = "email" | "password";

interface FormValues {
  email: string;
  password: string;
}

type FieldErrors = Partial<Record<FieldName, string>>;

const FIELD_ORDER: FieldName[] = ["email", "password"];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
      if (values.password.length < 8) {
        return "Password must be at least 8 characters long.";
      }
      return undefined;
  }
}

export default function LoginForm() {
  const router = useRouter();
  const [values, setValues] = useState<FormValues>({
    email: "",
    password: "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [unconfirmedEmail, setUnconfirmedEmail] = useState("");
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
      if (submitError) setSubmitError("");
      if (unconfirmedEmail) setUnconfirmedEmail("");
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatusMessage("");
    setSubmitError("");
    setUnconfirmedEmail("");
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
    setIsSubmitting(true);
    const trimmedEmail = values.email.trim();

    try {
      await signInWithEmail(trimmedEmail, values.password);
      const nextParam =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("next")
          : null;

      try {
        const authMe = await fetchAuthMe();
        router.replace(resolvePostAuthRoute(authMe, nextParam));
      } catch (meErr) {
        if (meErr instanceof AuthServiceError && meErr.code === "SESSION_EXPIRED") {
          setSubmitError(meErr.message);
          return;
        }
        // Session is valid; fall back to /profile where AuthProvider will retry /auth/me.
        router.replace("/profile");
      }
    } catch (err) {
      if (err instanceof AuthServiceError) {
        setSubmitError(err.message);
        if (err.code === "EMAIL_NOT_CONFIRMED") {
          setUnconfirmedEmail(trimmedEmail);
        }
      } else {
        setSubmitError("Unable to log in right now. Please try again.");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleGoogleClick() {
    setStatusMessage("");
    setGoogleNotice("Google sign-in is coming soon. Please use email for now.");
  }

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
            value={values.email}
            onChange={handleChange("email")}
            onBlur={handleBlur("email")}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "login-email-error" : undefined}
          />
          {errors.email && (
            <p id="login-email-error" className="auth-field-error">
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
              minLength={8}
              enterKeyHint="done"
              required
              value={values.password}
              onChange={handleChange("password")}
              onBlur={handleBlur("password")}
              aria-invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? "login-password-error" : undefined}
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
            <p id="login-password-error" className="auth-field-error">
              {errors.password}
            </p>
          )}
        </div>

        {submitError && (
          <p className="auth-feedback auth-error" role="alert">
            {submitError}
            {unconfirmedEmail && (
              <>
                {" "}
                <Link
                  href={`/verify-email?email=${encodeURIComponent(unconfirmedEmail)}`}
                  className="auth-inline-link"
                >
                  Verify your email
                </Link>
              </>
            )}
          </p>
        )}

        {statusMessage && (
          <p className="auth-feedback auth-success" role="status" aria-live="polite">
            {statusMessage}
          </p>
        )}

        <button
          type="submit"
          className="btn btn-primary auth-submit"
          disabled={isSubmitting}
        >
          {isSubmitting ? "Logging in..." : "Log in"}{" "}
          <span aria-hidden="true">&rarr;</span>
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
          New to CareerLens? <Link href="/signup">Sign up</Link>
        </p>
        <Link href="/" className="auth-back-link">
          &larr; Back to landing page
        </Link>
      </div>
    </section>
  );
}
