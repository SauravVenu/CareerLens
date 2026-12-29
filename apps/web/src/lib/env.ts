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

const PUBLISHABLE_KEY_PATTERN = /^sb_publishable_[A-Za-z0-9_-]{8,}$/;
const BASE64URL_SEGMENT_PATTERN = /^[A-Za-z0-9_-]+$/;

function hasOwn(obj: Record<string, unknown>, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

function decodeBase64UrlJsonObject(
  segment: string
): Record<string, unknown> | null {
  if (!BASE64URL_SEGMENT_PATTERN.test(segment) || segment.length % 4 === 1) {
    return null;
  }

  const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
  const paddingLength = (4 - (base64.length % 4)) % 4;
  const padded = base64 + "=".repeat(paddingLength);

  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    return null;
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  let jsonText: string;
  try {
    jsonText = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return null;
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }

  return parsed as Record<string, unknown>;
}

function validateLegacySupabaseAnonJwt(key: string): void {
  const envKey: PublicEnvKey = "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY";
  const parts = key.split(".");

  if (
    parts.length !== 3 ||
    !parts.every((part) => BASE64URL_SEGMENT_PATTERN.test(part))
  ) {
    throw new FrontendEnvError(
      envKey,
      "Invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: malformed JWT key."
    );
  }

  const header = decodeBase64UrlJsonObject(parts[0]);
  const payload = decodeBase64UrlJsonObject(parts[1]);

  if (!header || !payload) {
    throw new FrontendEnvError(
      envKey,
      "Invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: malformed JWT key."
    );
  }

  const role = hasOwn(payload, "role") ? payload.role : undefined;
  if (typeof role === "string" && role.trim().toLowerCase() === "service_role") {
    throw new FrontendEnvError(
      envKey,
      "Security error: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must not contain a Supabase service_role JWT. Use a publishable key (sb_publishable_*) or legacy anon JWT only."
    );
  }

  const alg = hasOwn(header, "alg") ? header.alg : undefined;
  if (
    typeof alg !== "string" ||
    alg.trim().length === 0 ||
    alg.trim().toLowerCase() === "none"
  ) {
    throw new FrontendEnvError(
      envKey,
      "Invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: malformed JWT key."
    );
  }

  if (hasOwn(header, "typ")) {
    const typ = header.typ;
    if (typeof typ !== "string" || typ.trim().toLowerCase() !== "jwt") {
      throw new FrontendEnvError(
        envKey,
        "Invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: malformed JWT key."
      );
    }
  }

  if (hasOwn(payload, "iss")) {
    const iss = payload.iss;
    if (typeof iss !== "string" || iss.trim().length === 0) {
      throw new FrontendEnvError(
        envKey,
        "Invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: malformed JWT key."
      );
    }
  }

  if (hasOwn(payload, "iat")) {
    const iat = payload.iat;
    if (typeof iat !== "number" || !Number.isFinite(iat)) {
      throw new FrontendEnvError(
        envKey,
        "Invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: malformed JWT key."
      );
    }
  }

  if (hasOwn(payload, "exp")) {
    const exp = payload.exp;
    if (typeof exp !== "number" || !Number.isFinite(exp)) {
      throw new FrontendEnvError(
        envKey,
        "Invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: malformed JWT key."
      );
    }
  }

  if (role !== "anon") {
    throw new FrontendEnvError(
      envKey,
      'Invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: legacy JWT keys must have role "anon".'
    );
  }
}

/**
 * Validated Supabase publishable key for browser-side Auth and Path A requests.
 * Accepts Supabase publishable keys (`sb_publishable_*`) and legacy `anon` JWT keys.
 * Fails closed against `sb_secret_*`, legacy `service_role` JWTs, malformed JWTs,
 * and unrecognized key formats without exposing key values in error messages.
 *
 * Note: Client-side JWT payload parsing is a fail-closed misconfiguration guard only;
 * a syntactically valid payload is never trusted for security. Cryptographic signature
 * verification and authorization are always enforced server-side by Supabase.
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

  if (key.startsWith("sb_publishable_")) {
    if (!PUBLISHABLE_KEY_PATTERN.test(key)) {
      throw new FrontendEnvError(
        "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
        "Invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY format. Expected a valid Supabase publishable key (sb_publishable_*) or legacy anon JWT."
      );
    }
    return key;
  }

  if (key.includes(".")) {
    validateLegacySupabaseAnonJwt(key);
    return key;
  }

  throw new FrontendEnvError(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "Invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY format. Expected a Supabase publishable key (sb_publishable_*) or legacy anon JWT."
  );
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
