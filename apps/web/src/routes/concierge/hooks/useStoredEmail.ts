import { useEffect, useState } from "react";

const FALLBACK_KEY = "duet:lastSubmittedEmail";

function readStoredEmail(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.sessionStorage.getItem("email") ?? window.sessionStorage.getItem(FALLBACK_KEY) ?? undefined;
    if (!raw) return undefined;
    const trimmed = raw.trim();
    return trimmed.length ? trimmed : undefined;
  } catch {
    return undefined;
  }
}

export function useStoredEmail(explicit?: string) {
  const [email, setEmail] = useState<string | undefined>(() => explicit ?? readStoredEmail());

  useEffect(() => {
    if (email) return;
    const next = readStoredEmail();
    if (next) {
      setEmail(next);
    }
  }, [email]);

  return email;
}
