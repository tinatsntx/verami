import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { useSession } from "../../hooks/useSession";

type VerifyState = "idle" | "verifying";

export function VerifyPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { verifyEmail } = useSession();
  const [state, setState] = useState<VerifyState>("idle");

  useEffect(() => {
    if (state !== "idle") return;

    const params = new URLSearchParams(location.search);
    const token = params.get("token");
    if (!token) {
      navigate("/intake/account?verified=0", { replace: true });
      return;
    }

    setState("verifying");
    void verifyEmail(token)
      .then(() => {
        navigate("/intake/account?verified=1", { replace: true });
      })
      .catch(() => {
        navigate("/intake/account?verified=0", { replace: true });
      });
  }, [location.search, navigate, state, verifyEmail]);

  return (
    <div className="mx-auto flex max-w-xl flex-col items-center justify-center gap-4 py-24 text-center">
      <div className="h-12 w-12 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600" aria-hidden="true" />
      <h1 className="text-2xl font-semibold text-slate-900">Verifying your email…</h1>
      <p className="text-sm text-slate-600">
        Hang tight! This only takes a moment. We'll redirect you as soon as the magic link is confirmed.
      </p>
    </div>
  );
}
