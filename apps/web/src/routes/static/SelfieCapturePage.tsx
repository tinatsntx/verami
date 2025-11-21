import { FormEvent, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { HttpError } from "../../api/http";
import { getSelfieSessionStatus, uploadSelfie } from "../../api/identity";

export function SelfieCapturePage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  const [sessionState, setSessionState] = useState<"loading" | "ready" | "invalid" | "submitted">("loading");
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!token) {
      setSessionState("invalid");
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        await getSelfieSessionStatus(token);
        if (!cancelled) {
          setSessionState("ready");
        }
      } catch {
        if (!cancelled) {
          setSessionState("invalid");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file || !token) {
      setError("Select a selfie before uploading.");
      return;
    }
    setUploading(true);
    setError(null);
    try {
      await uploadSelfie({ token, file });
      setSessionState("submitted");
    } catch (err) {
      if (err instanceof HttpError) {
        try {
          const details = (await err.response.json()) as { error?: string };
          if (details?.error === "session_invalid") {
            setError("This link has expired. Ask the concierge for a new QR code.");
          } else if (details?.error === "unsupported_type") {
            setError("Upload a JPEG or PNG image.");
          } else {
            setError("We could not upload that selfie. Please try again.");
          }
        } catch {
          setError("We could not upload that selfie. Please try again.");
        }
      } else {
        setError("We could not upload that selfie. Please try again.");
      }
    } finally {
      setUploading(false);
    }
  };

  let body: JSX.Element;

  if (!token) {
    body = (
      <p className="text-sm text-red-600">
        This link is missing a token. Please scan the QR code shown on your computer again.
      </p>
    );
  } else if (sessionState === "loading") {
    body = <p className="text-sm text-slate-600">Checking your selfie link...</p>;
  } else if (sessionState === "invalid") {
    body = (
      <p className="text-sm text-red-600">
        This selfie link has expired. Return to your computer and create a new QR code.
      </p>
    );
  } else if (sessionState === "submitted") {
    body = (
      <div className="space-y-3 text-center">
        <p className="text-lg font-semibold text-emerald-700">Selfie submitted!</p>
        <p className="text-sm text-slate-600">You can close this page. We’ll review your selfie in the background.</p>
      </div>
    );
  } else {
    body = (
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <p className="text-sm text-slate-600">
          Snap a clear photo of yourself in good lighting. We’ll auto-approve most selfies within a minute.
        </p>
        <input
          type="file"
          accept="image/*"
          capture="user"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          required
        />
        {error && (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={!file || uploading}
          className="w-full rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {uploading ? "Uploading..." : "Submit selfie"}
        </button>
        <p className="text-xs text-slate-500">
          We store this selfie securely and only use it to keep both sides safe. By uploading, you agree to our privacy
          policy.
        </p>
      </form>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-md px-6 py-10">
        <header className="mb-6 space-y-2 text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">Verami Concierge</p>
          <h1 className="text-2xl font-bold text-slate-900">Verify your selfie</h1>
        </header>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">{body}</div>
      </div>
    </div>
  );
}
