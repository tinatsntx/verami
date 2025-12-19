import { useCallback, useEffect, useState } from "react";

type ToastVariant = "info" | "success" | "error";

type ToastState = {
  message: string;
  variant: ToastVariant;
};

const VERIFIED_SUCCESS_MESSAGE = "Email verified! Nice work!";
const VERIFIED_ERROR_MESSAGE = "Verification link expired or invalid.";
const EMAIL_VERIFY_STORAGE_KEY = "verami:email-verified";

function stripVerifiedParam() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has("verified")) {
    return;
  }

  params.delete("verified");
  const nextSearch = params.toString();
  const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`;
  window.history.replaceState({}, "", nextUrl);
}

export function useEmailVerifyToast() {
  const [toast, setToast] = useState<ToastState | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const verificationStatus = params.get("verified");

    if (verificationStatus === "1") {
      try {
        localStorage.setItem(
          EMAIL_VERIFY_STORAGE_KEY,
          JSON.stringify({ status: "verified", ts: Date.now() }),
        );
      } catch {
        // ignore storage failures
      }
      setToast({ message: VERIFIED_SUCCESS_MESSAGE, variant: "success" });
      stripVerifiedParam();
    } else if (verificationStatus === "0") {
      try {
        localStorage.setItem(
          EMAIL_VERIFY_STORAGE_KEY,
          JSON.stringify({ status: "failed", ts: Date.now() }),
        );
      } catch {
        // ignore storage failures
      }
      setToast({ message: VERIFIED_ERROR_MESSAGE, variant: "error" });
      stripVerifiedParam();
    }
  }, []);

  const showSuccess = useCallback((message: string) => {
    setToast({ message, variant: "success" });
  }, []);

  const showError = useCallback((message: string) => {
    setToast({ message, variant: "error" });
  }, []);

  const showInfo = useCallback((message: string) => {
    setToast({ message, variant: "info" });
  }, []);

  const dismiss = useCallback(() => {
    setToast(null);
  }, []);

  return { toast, showSuccess, showError, showInfo, dismiss };
}
