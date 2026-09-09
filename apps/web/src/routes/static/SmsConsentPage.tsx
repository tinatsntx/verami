import { useEffect } from "react";
import type { CSSProperties } from "react";

const containerStyle: CSSProperties = {
  maxWidth: "720px",
  margin: "40px auto",
  padding: "0 16px",
  fontFamily: "Inter, system-ui, -apple-system, Segoe UI, Roboto, Arial",
  fontSize: "16px",
  lineHeight: 1.5,
};

const boxStyle: CSSProperties = {
  background: "#f7f7f9",
  border: "1px solid #e1e3e8",
  borderRadius: "8px",
  padding: "16px",
};

const smallStyle: CSSProperties = {
  color: "#555",
};

export function SmsConsentPage() {
  useEffect(() => {
    document.title = "Verami SMS Notifications (Opt-In)";
  }, []);

  return (
    <div style={containerStyle}>
      <h1 style={{ marginBottom: "0.25rem" }}>Verami SMS Notifications (Opt-In)</h1>
      <p>
        By opting in, you agree to receive up to <strong>4 SMS per month</strong> from <strong>Verami</strong> about
        account verification, match reminders, and support updates. <strong>Msg&amp;Data rates may apply.</strong> Reply{" "}
        <strong>STOP</strong> to opt out, <strong>HELP</strong> for help. Service for adults <strong>18+</strong> only.
        See our <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.
      </p>

      <div style={boxStyle}>
        <h3>How to opt in</h3>
        <ul>
          <li>
            <strong>Account verification:</strong> During account setup, enter your phone number and agree to
            verification texts before requesting a code.
          </li>
          <li>
            <strong>By text:</strong> Send <code>START</code> to <strong>(682) 297-4757</strong>.
          </li>
        </ul>
      </div>

      <p style={smallStyle}>Verami, Dallas TX • Contact: hello@verami.app</p>
    </div>
  );
}
