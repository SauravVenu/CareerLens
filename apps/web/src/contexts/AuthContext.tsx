"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import type { AuthMeResponse } from "@/types/api";
import {
  AuthServiceError,
  fetchAuthMe,
  signOutUser,
} from "@/lib/authService";
import { getSupabaseBrowserClient } from "@/lib/supabase";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

export interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  session: Session | null;
  authMe: AuthMeResponse | null;
  authMeError: string | null;
  refreshAuthMe: () => Promise<AuthMeResponse | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authMe, setAuthMe] = useState<AuthMeResponse | null>(null);
  const [authMeError, setAuthMeError] = useState<string | null>(null);

  const loadAuthMe = useCallback(async (): Promise<AuthMeResponse | null> => {
    try {
      const me = await fetchAuthMe();
      setAuthMe(me);
      setAuthMeError(null);
      return me;
    } catch (err) {
      if (err instanceof AuthServiceError && err.code === "SESSION_EXPIRED") {
        // Backend rejected the token even after refresh retry — clear stale session.
        try {
          await signOutUser();
        } catch {
          // Ignore sign-out failure during cleanup.
        }
        setSession(null);
        setUser(null);
        setAuthMe(null);
        setStatus("unauthenticated");
        setAuthMeError(err.message);
        return null;
      }
      setAuthMeError(
        err instanceof Error
          ? err.message
          : "Unable to verify your session with the server."
      );
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    try {
      const supabase = getSupabaseBrowserClient();

      void supabase.auth.getSession().then(({ data }) => {
        if (!active) return;
        const nextSession = data.session ?? null;
        setSession(nextSession);
        setUser(nextSession?.user ?? null);

        if (nextSession) {
          setStatus("authenticated");
          void loadAuthMe();
        } else {
          setAuthMe(null);
          setStatus("unauthenticated");
        }
      });

      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((_event, nextSession) => {
        if (!active) return;
        setSession(nextSession);
        setUser(nextSession?.user ?? null);

        if (nextSession) {
          setStatus("authenticated");
          void loadAuthMe();
        } else {
          setAuthMe(null);
          setAuthMeError(null);
          setStatus("unauthenticated");
        }
      });

      unsubscribe = () => subscription.unsubscribe();
    } catch {
      // Public Supabase env vars not configured (e.g., local preview without .env.local).
      queueMicrotask(() => {
        if (!active) return;
        setSession(null);
        setUser(null);
        setAuthMe(null);
        setStatus("unauthenticated");
      });
    }

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [loadAuthMe]);

  const handleSignOut = useCallback(async () => {
    try {
      await signOutUser();
    } finally {
      setSession(null);
      setUser(null);
      setAuthMe(null);
      setAuthMeError(null);
      setStatus("unauthenticated");
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      session,
      authMe,
      authMeError,
      refreshAuthMe: loadAuthMe,
      signOut: handleSignOut,
    }),
    [status, user, session, authMe, authMeError, loadAuthMe, handleSignOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth() must be used inside an <AuthProvider>.");
  }
  return ctx;
}
