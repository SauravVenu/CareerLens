/**
 * Validated public frontend environment configuration for CareerLens.
 *
 * Security rules:
 * - Only `NEXT_PUBLIC_*` variables belong in `apps/web/`.
 * - Never place `SUPABASE_SECRET_KEY`, `DATABASE_URL`, or AI provider keys here.
 * - Uses static `process.env.NEXT_PUBLIC_*` property accesses so Next.js can
 *   inline values cleanly into client bundles.
 * - Validation runs lazily inside getter functions so importing this module
 *   during `next build` does not crash when `.env.local` is absent.
 */

export type PublicEnvKey =
  | "NEXT_PUBLIC_SUPABASE_URL"
  | "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"
  | "NEXT_PUBLIC_API_BASE_URL";

export interface FrontendEnv {
  supabaseUrl: string;
  supabasePublishableKey: string;
  apiBaseUrl: string;
}

export class FrontendEnvError extends Error {
  readonly key: PublicEnvKey;

  constructor(key: PublicEnvKey, message: string) {
    super(message);
    this.name = "FrontendEnvError";
    this.key = key;
  }
}

function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/\.$/, "");
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "[::1]" ||
    normalized === "::1"
  );
}

function readRequired(key: PublicEnvKey, rawValue: string | undefined): string {
  const trimmed = typeof rawValue === "string" ? rawValue.trim() : "";
  if (!trimmed) {
    throw new FrontendEnvError(
      key,
      `Missing required environment variable ${key}. Copy apps/web/.env.example to apps/web/.env.local, set ${key}, and restart the Next.js dev server.`
    );
  }
  return trimmed;
}

function parseHttpUrl(key: PublicEnvKey, rawValue: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawValue);
  } catch {
    throw new FrontendEnvError(
      key,
      `Invalid URL in ${key}. Expected a valid http(s) URL (for example, see apps/web/.env.example).`
    );
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new FrontendEnvError(
      key,
      `Invalid protocol in ${key}. Only http:// and https:// URLs are supported.`
    );
  }

  if (parsed.username || parsed.password) {
    throw new FrontendEnvError(
      key,
      `${key} must not contain embedded credentials.`
    );
  }

  return parsed;
}

/**
 * Validated root Supabase project URL (clean origin only — no path, query, or fragment).
 * Requires `https://` for non-local hosts; `http://` is permitted only on localhost/loopback.
 */
export function getSupabaseUrl(): string {
  const raw = readRequired(
    "NEXT_PUBLIC_SUPABASE_URL",
    process.env.NEXT_PUBLIC_SUPABASE_URL
  );
  const parsed = parseHttpUrl("NEXT_PUBLIC_SUPABASE_URL", raw);

  if (parsed.protocol === "http:" && !isLocalHostname(parsed.hostname)) {
    throw new FrontendEnvError(
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_URL must use https:// for non-local hosts (http:// is allowed only for localhost or loopback)."
    );
  }

  if (
    (parsed.pathname !== "/" && parsed.pathname !== "") ||
    parsed.search !== "" ||
    parsed.hash !== ""
  ) {
    throw new FrontendEnvError(
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_URL must be the root Supabase project URL with no path, query string, or fragment (do not append /rest/v1 or other suffixes)."
    );
  }

  return parsed.origin;
}

/**
 * Validated Supabase publishable key for browser-side Auth and Path A requests.
 * Rejects accidental secret keys (`sb_secret_*`).
 */
export function getSupabasePublishableKey(): string {
  const key = readRequired(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  );

  if (key.startsWith("sb_secret_")) {
    throw new FrontendEnvError(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "Security error: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must not contain a Supabase secret key (sb_secret_*). Use the publishable key only."
    );
  }

  return key;
}

/**
 * Validated FastAPI backend base URL (no `/api/v1` suffix, no trailing slash).
 * Requires `https://` for non-local hosts; `http://` is permitted only on localhost/loopback.
 */
export function getApiBaseUrl(): string {
  const raw = readRequired(
    "NEXT_PUBLIC_API_BASE_URL",
    process.env.NEXT_PUBLIC_API_BASE_URL
  );
  const parsed = parseHttpUrl("NEXT_PUBLIC_API_BASE_URL", raw);

  if (parsed.protocol === "http:" && !isLocalHostname(parsed.hostname)) {
    throw new FrontendEnvError(
      "NEXT_PUBLIC_API_BASE_URL",
      "NEXT_PUBLIC_API_BASE_URL must use https:// for non-local hosts (http:// is allowed only for localhost or loopback)."
    );
  }

  if (/\/api\/v1\/?$/i.test(parsed.pathname)) {
    throw new FrontendEnvError(
      "NEXT_PUBLIC_API_BASE_URL",
      "NEXT_PUBLIC_API_BASE_URL must be the FastAPI base URL without the /api/v1 suffix to prevent duplicate API prefixes."
    );
  }

  return raw.replace(/\/+$/, "");
}

/**
 * Validate and return all required public frontend environment variables.
 */
export function getFrontendEnv(): FrontendEnv {
  return {
    supabaseUrl: getSupabaseUrl(),
    supabasePublishableKey: getSupabasePublishableKey(),
    apiBaseUrl: getApiBaseUrl(),
  };
}
