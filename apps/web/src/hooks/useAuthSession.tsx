import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { getSession, signOut as authSignOut, type AuthSession } from "../lib/authClient";

type AuthSessionContextValue = {
  session: AuthSession | null;
  loading: boolean;
  refreshSession: () => Promise<AuthSession | null>;
  signOut: (callbackUrl?: string) => Promise<void>;
};

const AuthSessionContext = createContext<AuthSessionContextValue | undefined>(undefined);

export function AuthSessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(true);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshSession = useCallback(async () => {
    setLoading(true);
    try {
      const next = await getSession();
      if (mountedRef.current) {
        setSession(next);
      }
      return next;
    } catch (error) {
      console.warn("Failed to load auth session", error);
      if (mountedRef.current) {
        setSession(null);
      }
      return null;
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const value = useMemo<AuthSessionContextValue>(
    () => ({
      session,
      loading,
      refreshSession,
      signOut: async (callbackUrl?: string) => {
        await authSignOut(callbackUrl ?? "/login");
        if (mountedRef.current) {
          setSession(null);
        }
      },
    }),
    [session, loading, refreshSession],
  );

  return <AuthSessionContext.Provider value={value}>{children}</AuthSessionContext.Provider>;
}

export function useAuthSession(): AuthSessionContextValue {
  const ctx = useContext(AuthSessionContext);
  if (!ctx) {
    throw new Error("useAuthSession must be used within an AuthSessionProvider");
  }
  return ctx;
}
