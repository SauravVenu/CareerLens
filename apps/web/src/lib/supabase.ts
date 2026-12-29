/**
 * Reusable Supabase browser client foundation for CareerLens (`apps/web`).
 *
 * Uses `@supabase/ssr`'s `createBrowserClient` so sessions persist via cookies
 * and remain compatible with future App Router server components, middleware,
 * and `/auth/callback` route handlers.
 *
 * Note: This module only initializes and exposes the browser client. Auth flows
 * (signup, login, OTP verification, OAuth, password reset, sign-out) are wired
 * in a later stage.
 */

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabasePublishableKey, getSupabaseUrl } from "@/lib/env";

let browserClient: SupabaseClient | null = null;

/**
 * Create a Supabase browser client using validated public environment variables.
 * Must only be called in a browser environment.
 */
export function createSupabaseBrowserClient(): SupabaseClient {
  if (typeof window === "undefined") {
    throw new Error(
      "createSupabaseBrowserClient() can only be called in the browser. Use a server client helper for Server Components or Route Handlers."
    );
  }

  return createBrowserClient(getSupabaseUrl(), getSupabasePublishableKey());
}

/**
 * Return a lazily initialized singleton Supabase browser client.
 * Throws a `FrontendEnvError` only when invoked with missing/invalid public env vars,
 * keeping SSR/build imports safe when `.env.local` is not configured.
 */
export function getSupabaseBrowserClient(): SupabaseClient {
  if (typeof window === "undefined") {
    throw new Error(
      "getSupabaseBrowserClient() can only be called in the browser."
    );
  }

  if (!browserClient) {
    browserClient = createSupabaseBrowserClient();
  }

  return browserClient;
}
