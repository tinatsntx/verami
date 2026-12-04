import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import {
  fetchSession,
  logout as apiLogout,
  saveIntakeDraft,
  startEmailVerification,
  startSmsVerification,
  submitIntakeDraft,
  verifyEmail as apiVerifyEmail,
  verifySmsCode,
  type SessionResponse,
  type StartEmailVerificationResponse,
  type StartSmsResponse,
  type SubmitIntakeResponse,
} from '../api/session';
import { HttpError } from '../api/http';

const DEFAULT_EMAIL_COOLDOWN_MS = 2 * 60 * 1000;
const DEFAULT_SMS_COOLDOWN_MS = 60 * 1000;
const EMAIL_VERIFY_STORAGE_KEY = 'verami:email-verified';

type SessionStatus = 'initial' | 'loading' | 'authenticated' | 'unauthenticated' | 'error';

type SessionContextValue = {
  status: SessionStatus;
  loading: boolean;
  session: SessionResponse | null;
  error: string | null;
  refresh: () => Promise<void>;
  startEmail: (email: string, turnstileToken?: string | null) => Promise<StartEmailVerificationResponse>;
  verifyEmail: (token: string) => Promise<void>;
  startSms: (phone: string) => Promise<StartSmsResponse>;
  verifySms: (phone: string, code: string) => Promise<void>;
  saveDraft: (payload: unknown, currentStep?: string) => Promise<void>;
  submitDraft: (payload?: unknown) => Promise<SubmitIntakeResponse>;
  logout: () => Promise<void>;
  setSession: (next: SessionResponse | null) => void;
};

const SessionContext = createContext<SessionContextValue | undefined>(undefined);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>('initial');
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);
  const [, forceTick] = useState(0);

  const loading = loadingRef.current;
  const refresh = useCallback(async () => {
    loadingRef.current = true;
    forceTick((count) => count + 1);
    setStatus((prev) => (prev === 'authenticated' ? prev : 'loading'));
    setError(null);
    try {
      const nextSession = await fetchSession();
      if (nextSession) {
        setSession(nextSession);
        setStatus('authenticated');
        setError(null);
      } else {
        setSession(null);
        setStatus('unauthenticated');
        setError(null);
      }
    } catch (err) {
      console.error('Failed to refresh session', err);
      setSession(null);
      setStatus('error');
      setError('Could not load your account. Please try again.');
    } finally {
      loadingRef.current = false;
      forceTick((count) => count + 1);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== EMAIL_VERIFY_STORAGE_KEY) return;
      void refresh();
    };
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
    };
  }, [refresh]);

  const startEmail = useCallback(async (email: string, turnstileToken?: string | null) => {
    setError(null);
    try {
      return await startEmailVerification(email, turnstileToken);
    } catch (err) {
      if (err instanceof HttpError) {
        let cooldownMs: number | null = null;
        const retryHeader = err.response.headers.get('Retry-After');
        if (retryHeader) {
          const seconds = Number.parseInt(retryHeader, 10);
          if (!Number.isNaN(seconds)) {
            cooldownMs = seconds * 1000;
          }
        } else if (err.response.status === 429) {
          cooldownMs = DEFAULT_EMAIL_COOLDOWN_MS;
        }
        if (cooldownMs !== null) {
          const errorMessage = `Please wait ${Math.ceil(cooldownMs / 1000)} seconds before trying again.`;
          setError(errorMessage);
          const errorObj = new Error(errorMessage) as Error & { cooldownMs?: number };
          errorObj.cooldownMs = cooldownMs;
          throw errorObj;
        }
        setError(`Request failed (${err.response.status}).`);
      }
      throw err;
    }
  }, []);

  const verifyEmail = useCallback(
    async (token: string) => {
      setError(null);
      try {
        await apiVerifyEmail(token);
        await refresh();
      } catch (err) {
        if (err instanceof HttpError) {
          setError(
            err.response.status === 400
              ? 'That link has expired.'
              : 'We could not verify your email.',
          );
        }
        throw err;
      }
    },
    [refresh],
  );

  const startSms = useCallback(async (phone: string) => {
    setError(null);
    try {
      const response = await startSmsVerification(phone);
      return response;
    } catch (err) {
      if (err instanceof HttpError) {
        let cooldownMs: number | null = null;
        const retryHeader = err.response.headers.get('Retry-After');
        if (retryHeader) {
          const seconds = Number.parseInt(retryHeader, 10);
          if (!Number.isNaN(seconds)) {
            cooldownMs = seconds * 1000;
          }
        } else if (err.response.status === 429) {
          cooldownMs = DEFAULT_SMS_COOLDOWN_MS;
        }
        if (cooldownMs !== null) {
          const message = 'We just sent you a code. Please wait before requesting another.';
          setError(message);
          const errorObj = new Error(message) as Error & { cooldownMs?: number };
          errorObj.cooldownMs = cooldownMs;
          throw errorObj;
        }
        setError('Could not send the code. Please try again.');
      }
      throw err;
    }
  }, []);

  const verifySms = useCallback(
    async (phone: string, code: string) => {
      setError(null);
      try {
        await verifySmsCode(phone, code);
        await refresh();
      } catch (err) {
        if (err instanceof HttpError) {
          setError(
            err.response.status === 400
              ? 'That code is incorrect or expired.'
              : 'Could not verify the code.',
          );
        }
        throw err;
      }
    },
    [refresh],
  );

  const saveDraft = useCallback(
    async (payload: unknown, currentStep?: string) => {
      const attempt = async () => {
        setError(null);
        await saveIntakeDraft(payload, currentStep);
      };

      const handleHttpError = (httpError: HttpError) => {
        if (httpError.response.status === 403) {
          setError('Your account is not ready for editing yet.');
          return;
        }
        if (httpError.response.status === 401) {
          setError('Please sign in again before saving your intake.');
          return;
        }
        setError('Could not save your progress. Please retry.');
      };

      try {
        await attempt();
      } catch (err) {
        if (err instanceof HttpError && err.response.status === 401) {
          try {
            await refresh();
            await attempt();
            return;
          } catch (retryErr) {
            if (retryErr instanceof HttpError) {
              handleHttpError(retryErr);
            } else {
              setError('Could not save your progress. Please retry.');
            }
            throw retryErr;
          }
        }

        if (err instanceof HttpError) {
          handleHttpError(err);
        } else {
          setError('Could not save your progress. Please retry.');
        }
        throw err;
      }
    },
    [refresh],
  );

  const submitDraft = useCallback(
    async (payload?: unknown) => {
      const attempt = async () => {
        setError(null);
        const result = await submitIntakeDraft(payload);
        await refresh();
        return result;
      };

      const handleHttpError = (httpError: HttpError) => {
        if (httpError.response.status === 400) {
          setError('Please complete all steps before submitting.');
          return;
        }
        if (httpError.response.status === 403) {
          setError('Your intake cannot be submitted in the current account state.');
          return;
        }
        if (httpError.response.status === 401) {
          setError('Please sign in again before submitting your intake.');
          return;
        }
        setError('Submission failed. Please try again.');
      };

      try {
        return await attempt();
      } catch (err) {
        if (err instanceof HttpError && err.response.status === 401) {
          try {
            await refresh();
            return await attempt();
          } catch (retryErr) {
            if (retryErr instanceof HttpError) {
              handleHttpError(retryErr);
            } else {
              setError('Submission failed. Please try again.');
            }
            throw retryErr;
          }
        }

        if (err instanceof HttpError) {
          handleHttpError(err);
        } else {
          setError('Submission failed. Please try again.');
        }
        throw err;
      }
    },
    [refresh],
  );

  const logout = useCallback(async () => {
    try {
      await apiLogout();
    } finally {
      setSession(null);
      setStatus('unauthenticated');
    }
  }, []);

  const contextValue = useMemo<SessionContextValue>(
    () => ({
      status,
      loading,
      session,
      error,
      refresh,
      startEmail,
      verifyEmail,
      startSms,
      verifySms,
      saveDraft,
      submitDraft,
      logout,
      setSession,
    }),
    [
      status,
      loading,
      session,
      error,
      refresh,
      startEmail,
      verifyEmail,
      startSms,
      verifySms,
      saveDraft,
      submitDraft,
      logout,
    ],
  );

  return <SessionContext.Provider value={contextValue}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession must be used within a SessionProvider');
  }
  return ctx;
}

export function useOptionalSession(): SessionContextValue | null {
  return useContext(SessionContext) ?? null;
}
