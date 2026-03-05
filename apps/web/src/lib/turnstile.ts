const TURNSTILE_SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const TURNSTILE_SITE_KEY = String(import.meta.env.VITE_TURNSTILE_SITE_KEY ?? "").trim();
const TURNSTILE_TOKEN_TIMEOUT_MS = 12_000;

type TurnstileOptions = {
  sitekey: string;
  action?: string;
  size?: "normal" | "compact" | "flexible";
  appearance?: "always" | "execute" | "interaction-only";
  execution?: "render" | "execute";
  callback?: (token: string) => void;
  "error-callback"?: () => void;
  "expired-callback"?: () => void;
  "timeout-callback"?: () => void;
};

type TurnstileApi = {
  ready: (callback: () => void) => void;
  render: (container: HTMLElement, options: TurnstileOptions) => string;
  execute: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptLoadPromise: Promise<void> | null = null;

export function isTurnstileConfigured(): boolean {
  return TURNSTILE_SITE_KEY.length > 0;
}

function loadTurnstileScript(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.resolve();
  }
  if (window.turnstile) {
    return Promise.resolve();
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${TURNSTILE_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("turnstile_script_load_failed")), { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("turnstile_script_load_failed"));
    document.head.appendChild(script);
  }).catch((error) => {
    scriptLoadPromise = null;
    throw error;
  });

  return scriptLoadPromise;
}

export async function getTurnstileToken(action: string): Promise<string | null> {
  if (!isTurnstileConfigured() || typeof window === "undefined") {
    return null;
  }

  await loadTurnstileScript();
  const turnstile = window.turnstile;
  if (!turnstile) {
    throw new Error("turnstile_unavailable");
  }

  return new Promise<string>((resolve, reject) => {
    const container = document.createElement("div");
    container.style.position = "fixed";
    container.style.left = "-9999px";
    container.style.top = "-9999px";
    document.body.appendChild(container);

    let widgetId: string | null = null;
    let timeoutId: number | null = null;
    let settled = false;

    const cleanup = () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      if (widgetId) {
        try {
          turnstile.remove(widgetId);
        } catch {
          // Best-effort cleanup.
        }
      }
      container.remove();
    };

    const finish = (result: { token?: string; error?: Error }) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      if (result.error) {
        reject(result.error);
      } else {
        resolve(result.token!);
      }
    };

    const startRender = () => {
      widgetId = turnstile.render(container, {
        sitekey: TURNSTILE_SITE_KEY,
        action,
        size: "normal",
        appearance: "execute",
        execution: "execute",
        callback: (token) => finish({ token }),
        "error-callback": () => finish({ error: new Error("turnstile_failed") }),
        "expired-callback": () => finish({ error: new Error("turnstile_expired") }),
        "timeout-callback": () => finish({ error: new Error("turnstile_timeout") }),
      });

      try {
        turnstile.execute(widgetId);
      } catch (error) {
        const wrappedError = error instanceof Error ? error : new Error("turnstile_execute_failed");
        finish({ error: wrappedError });
        return;
      }

      timeoutId = window.setTimeout(() => {
        finish({ error: new Error("turnstile_timeout") });
      }, TURNSTILE_TOKEN_TIMEOUT_MS);
    };

    // Some browser/script setups reject turnstile.ready() when api.js is loaded with async/defer.
    // We already await script onload, so render can start immediately in those cases.
    if (typeof turnstile.ready === "function") {
      try {
        turnstile.ready(startRender);
        return;
      } catch {
        startRender();
        return;
      }
    }

    startRender();
  });
}

