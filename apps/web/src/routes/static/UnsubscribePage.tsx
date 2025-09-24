import { useEffect } from "react";
import type { CSSProperties } from "react";

const pageStyle: CSSProperties = {
  background: "#F9FAFB",
  minHeight: "100vh",
  padding: "60px 16px",
  fontFamily: "Inter, system-ui, -apple-system, Segoe UI, Roboto, Arial",
  color: "#111827",
  textAlign: "center",
};

const cardStyle: CSSProperties = {
  maxWidth: "640px",
  margin: "0 auto",
  border: "1px solid #e5e7eb",
  borderRadius: "16px",
  padding: "28px",
  background: "#fff",
};

const headingStyle: CSSProperties = {
  fontFamily: "Poppins, Inter, system-ui",
  fontSize: "28px",
  fontWeight: 600,
  lineHeight: 1.2,
  margin: "0 0 12px",
};

const mutedStyle: CSSProperties = {
  color: "#6b7280",
};

const buttonBarStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  justifyContent: "center",
  gap: "12px",
  marginTop: "20px",
};

const buttonLinkStyle: CSSProperties = {
  display: "inline-block",
  padding: "10px 14px",
  borderRadius: "10px",
  border: "1px solid #e5e7eb",
  textDecoration: "none",
  color: "#4F46E5",
};

const footerStyle: CSSProperties = {
  marginTop: "24px",
};

export function UnsubscribePage() {
  useEffect(() => {
    document.title = "Unsubscribed – Verami";
  }, []);

  return (
    <div style={pageStyle}>
      <div style={cardStyle}>
        <h1 style={headingStyle}>You’re unsubscribed</h1>
        <p style={mutedStyle}>
          You won’t receive marketing emails from Verami at <strong id="addr">[recipient@email]</strong>.
        </p>
        <p style={mutedStyle}>
          You’ll still get essential transactional emails (login codes, receipts, security alerts).
        </p>
        <div style={buttonBarStyle}>
          <a style={buttonLinkStyle} href="/preferences">
            Manage preferences
          </a>
          <a style={buttonLinkStyle} href="/resubscribe">
            Resubscribe
          </a>
          <a style={buttonLinkStyle} href="mailto:support@verami.app">
            Contact support
          </a>
        </div>
      </div>
      <p style={{ ...mutedStyle, ...footerStyle }}>
        <a href="/privacy" style={{ color: "#4F46E5", textDecoration: "none" }}>
          Privacy Policy
        </a>{" "}· 539 W. Commerce St #3769, Dallas, TX 75208
      </p>
    </div>
  );
}
