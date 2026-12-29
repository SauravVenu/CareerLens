/**
 * Typed HTTP transport client for the CareerLens FastAPI backend (`apps/api`).
 *
 * Responsibilities:
 * - Build validated URLs from `getApiBaseUrl()` + relative API path + query params
 * - Attach `Authorization: Bearer <supabase_access_token>` for protected requests
 * - Refresh the Supabase session once and retry once on HTTP 401
 * - Send and extract `X-Request-ID` trace identifiers
 * - Reject empty `{}` PATCH payloads before hitting the network
 * - Normalize non-2xx and network failures into `ApiClientError`
 *
 * Transport layer only: no UI redirects, page state, or auth screens live here.
 * Never logs raw access tokens or `Authorization` headers.
 */

import type { ApiErrorCode, ApiErrorDetail } from "../types/api";
import { getApiBaseUrl } from "./env";
import { isApiErrorEnvelope } from "./profileApiMappers";
import { getSupabaseBrowserClient } from "./supabase";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type ApiQueryParams = Record<
  string,
  string | number | boolean | null | undefined
>;

export interface ApiRequestOptions {
  method: HttpMethod;
  /** Relative API path such as `"/api/v1/profile"` or `"/health"`. */
  path: string;
  query?: ApiQueryParams;
  body?: unknown;
  /** Attach Supabase Bearer JWT (defaults to `true`). */
  auth?: boolean;
  /** Optional caller-supplied `X-Request-ID` correlation identifier. */
  requestId?: string;
  signal?: AbortSignal;
}

export type ApiMethodOptions = Omit<ApiRequestOptions, "method" | "path" | "body">;

export interface ApiClientErrorInit {
  status: number;
  code: ApiErrorCode | (string & {});
  message: string;
  details?: ApiErrorDetail[];
  requestId?: string | null;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode | (string & {});
  readonly details?: ApiErrorDetail[];
  readonly requestId: string | null;

  constructor({ status, code, message, details, requestId }: ApiClientErrorInit) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId ?? null;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  get isConflict(): boolean {
    return this.status === 409;
  }

  get isValidationError(): boolean {
    return this.status === 422;
  }
}

function generateRequestId(): string | null {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return null;
}

function resolveRequestId(provided?: string): string | null {
  if (typeof provided === "string") {
    const trimmed = provided.trim();
    if (trimmed.length > 0) return trimmed;
  }
  return generateRequestId();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function assertNonEmptyPatchBody(
  body: unknown,
  serializedBody: string | undefined,
  requestId: string | null
): void {
  if (
    body === undefined ||
    body === null ||
    serializedBody === undefined ||
    serializedBody === "{}" ||
    (isPlainObject(body) &&
      Object.values(body).every((value) => value === undefined))
  ) {
    throw new ApiClientError({
      status: 422,
      code: "VALIDATION_ERROR",
      message: "PATCH request body must include at least one field to update.",
      requestId,
    });
  }
}

function buildUrl(path: string, query?: ApiQueryParams): string {
  const trimmedPath = path.trim();
  if (/^[a-z][a-z\d+\-.]*:\/\//i.test(trimmedPath) || trimmedPath.startsWith("//")) {
    throw new ApiClientError({
      status: 400,
      code: "VALIDATION_ERROR",
      message:
        "API request path must be relative to NEXT_PUBLIC_API_BASE_URL (absolute URLs are not allowed).",
    });
  }

  const normalizedPath = trimmedPath.startsWith("/")
    ? trimmedPath
    : `/${trimmedPath}`;
  const url = new URL(`${getApiBaseUrl()}${normalizedPath}`);

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, String(value));
      }
    }
  }

  return url.toString();
}

function fallbackErrorCodeForStatus(status: number): ApiErrorCode {
  switch (status) {
    case 401:
      return "UNAUTHORIZED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 422:
      return "VALIDATION_ERROR";
    case 503:
      return "SERVICE_UNAVAILABLE";
    default:
      return "INTERNAL_ERROR";
  }
}

function isAbortError(error: unknown): boolean {
  return (
    (typeof DOMException !== "undefined" &&
      error instanceof DOMException &&
      error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

async function getAccessToken(requestId: string | null): Promise<string> {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.auth.getSession();

  const token = data.session?.access_token;
  if (error || !token) {
    throw new ApiClientError({
      status: 401,
      code: "UNAUTHORIZED",
      message: "Authentication required. Please log in to continue.",
      requestId,
    });
  }

  return token;
}

let inFlightRefresh: Promise<string | null> | null = null;

async function refreshAccessToken(requestId: string | null): Promise<string> {
  if (!inFlightRefresh) {
    const supabase = getSupabaseBrowserClient();
    inFlightRefresh = supabase.auth
      .refreshSession()
      .then(({ data, error }) => {
        if (error) return null;
        return data.session?.access_token ?? null;
      })
      .finally(() => {
        inFlightRefresh = null;
      });
  }

  const token = await inFlightRefresh;
  if (!token) {
    throw new ApiClientError({
      status: 401,
      code: "UNAUTHORIZED",
      message: "Your session has expired. Please log in again.",
      requestId,
    });
  }

  return token;
}

async function executeFetch(
  url: string,
  method: HttpMethod,
  serializedBody: string | undefined,
  requestId: string | null,
  accessToken: string | null,
  signal?: AbortSignal
): Promise<Response> {
  const headers = new Headers();
  headers.set("Accept", "application/json");

  if (serializedBody !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  if (requestId) {
    headers.set("X-Request-ID", requestId);
  }
  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  try {
    return await fetch(url, {
      method,
      headers,
      body: serializedBody,
      signal,
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }

    throw new ApiClientError({
      status: 0,
      code: "SERVICE_UNAVAILABLE",
      message: "Unable to reach the CareerLens server. Please check your connection and try again.",
      requestId,
    });
  }
}

async function parseErrorResponse(
  response: Response,
  fallbackRequestId: string | null
): Promise<ApiClientError> {
  const headerRequestId = response.headers.get("X-Request-ID");
  let rawText = "";

  try {
    rawText = await response.text();
  } catch {
    rawText = "";
  }

  if (rawText) {
    try {
      const parsed: unknown = JSON.parse(rawText);
      if (isApiErrorEnvelope(parsed)) {
        return new ApiClientError({
          status: response.status,
          code: parsed.error.code,
          message: parsed.error.message,
          details: parsed.error.details,
          requestId: parsed.request_id ?? headerRequestId ?? fallbackRequestId,
        });
      }
    } catch {
      // Fall through to normalized non-JSON error handling below.
    }
  }

  return new ApiClientError({
    status: response.status,
    code: fallbackErrorCodeForStatus(response.status),
    message:
      response.status === 401
        ? "Your session is invalid or has expired. Please log in again."
        : `Request failed with status ${response.status}.`,
    requestId: headerRequestId ?? fallbackRequestId,
  });
}

/**
 * Execute a typed HTTP request against the CareerLens FastAPI backend.
 */
export async function apiRequest<TResponse>(
  options: ApiRequestOptions
): Promise<TResponse> {
  const {
    method,
    path,
    query,
    body,
    auth = true,
    requestId: providedRequestId,
    signal,
  } = options;

  const requestId = resolveRequestId(providedRequestId);
  const url = buildUrl(path, query);
  const serializedBody = body !== undefined ? JSON.stringify(body) : undefined;

  if (method === "PATCH") {
    assertNonEmptyPatchBody(body, serializedBody, requestId);
  }

  let accessToken: string | null = null;
  if (auth) {
    accessToken = await getAccessToken(requestId);
  }

  let response = await executeFetch(
    url,
    method,
    serializedBody,
    requestId,
    accessToken,
    signal
  );

  if (response.status === 401 && auth) {
    const refreshedToken = await refreshAccessToken(
      response.headers.get("X-Request-ID") ?? requestId
    );
    response = await executeFetch(
      url,
      method,
      serializedBody,
      requestId,
      refreshedToken,
      signal
    );
  }

  if (!response.ok) {
    throw await parseErrorResponse(response, requestId);
  }

  if (response.status === 204) {
    return undefined as TResponse;
  }

  const responseRequestId = response.headers.get("X-Request-ID") ?? requestId;

  let responseText = "";
  try {
    responseText = await response.text();
  } catch {
    throw new ApiClientError({
      status: response.status,
      code: "INTERNAL_ERROR",
      message: "Failed to read the server response.",
      requestId: responseRequestId,
    });
  }

  if (!responseText) {
    return undefined as TResponse;
  }

  try {
    return JSON.parse(responseText) as TResponse;
  } catch {
    throw new ApiClientError({
      status: response.status,
      code: "INTERNAL_ERROR",
      message: "Received an invalid JSON response from the server.",
      requestId: responseRequestId,
    });
  }
}

export function apiGet<TResponse>(
  path: string,
  options?: ApiMethodOptions
): Promise<TResponse> {
  return apiRequest<TResponse>({ ...options, method: "GET", path });
}

export function apiPost<TResponse, TBody = unknown>(
  path: string,
  body?: TBody,
  options?: ApiMethodOptions
): Promise<TResponse> {
  return apiRequest<TResponse>({ ...options, method: "POST", path, body });
}

export function apiPatch<TResponse, TBody = unknown>(
  path: string,
  body: TBody,
  options?: ApiMethodOptions
): Promise<TResponse> {
  return apiRequest<TResponse>({ ...options, method: "PATCH", path, body });
}

export function apiDelete<TResponse = void>(
  path: string,
  options?: ApiMethodOptions
): Promise<TResponse> {
  return apiRequest<TResponse>({ ...options, method: "DELETE", path });
}
