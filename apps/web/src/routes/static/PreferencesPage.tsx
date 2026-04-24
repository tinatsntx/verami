import { useEffect } from "react";
import type { CSSProperties } from "react";

const pageStyle: CSSProperties = {
  maxWidth: "720px",
  margin: "40px auto",
  padding: "0 16px",
  fontFamily: "Inter, system-ui, -apple-system, Segoe UI, Roboto, Arial",
  fontSize: "16px",
  lineHeight: "1.6",
};

const headingStyle: CSSProperties = {
  fontFamily: "Poppins, Inter, system-ui",
  fontSize: "28px",
  fontWeight: 600,
  lineHeight: 1.2,
};

const fieldsetStyle: CSSProperties = {
  border: "1px solid #e5e7eb",
  borderRadius: "12px",
  padding: "18px",
  margin: "16px 0",
  background: "#fff",
};

const legendStyle: CSSProperties = {
  fontWeight: 600,
};

const mutedStyle: CSSProperties = {
  color: "#6b7280",
};

const buttonStyle: CSSProperties = {
  background: "#4F46E5",
  color: "#fff",
  border: "none",
  borderRadius: "10px",
  padding: "12px 16px",
  cursor: "pointer",
};

const linkStyle: CSSProperties = {
  color: "#4F46E5",
  textDecoration: "none",
};

export function PreferencesPage() {
  useEffect(() => {
    document.title = "Email Preferences - Verami";
  }, []);

  return (
    <div style={pageStyle}>
      <h1 style={headingStyle}>Manage Your Email Preferences</h1>
      <p style={mutedStyle}>
        Choose what you want to receive from Verami. Transactional emails (security &amp; account) are always on.
      </p>
      <form method="post" action="/api/preferences">
        <fieldset style={fieldsetStyle}>
          <legend style={legendStyle}>Frequency</legend>
          <label style={{ display: "block", margin: "10px 0" }}>
            <input type="radio" name="freq" value="weekly" defaultChecked /> Weekly roundup
          </label>
          <label style={{ display: "block", margin: "10px 0" }}>
            <input type="radio" name="freq" value="monthly" /> Monthly only
          </label>
          <label style={{ display: "block", margin: "10px 0" }}>
            <input type="radio" name="freq" value="pause30" /> Pause for 30 days
          </label>
        </fieldset>
        <fieldset style={fieldsetStyle}>
          <legend style={legendStyle}>Topics</legend>
          <label style={{ display: "block", margin: "10px 0" }}>
            <input type="checkbox" name="topics" value="product" defaultChecked /> Product updates
          </label>
          <label style={{ display: "block", margin: "10px 0" }}>
            <input type="checkbox" name="topics" value="tips" defaultChecked /> Tips &amp; guides
          </label>
          <label style={{ display: "block", margin: "10px 0" }}>
            <input type="checkbox" name="topics" value="promos" /> Promotions
          </label>
        </fieldset>
        <p style={mutedStyle}>Transactional emails: always on (security &amp; account).</p>
        <button type="submit" style={buttonStyle}>
          Save preferences
        </button>
      </form>
      <p style={{ ...mutedStyle, marginTop: "18px" }}>
        <a href="/privacy" style={linkStyle}>
          Privacy Policy
        </a>{" "}
        - 539 W. Commerce St #3769, Dallas, TX 75208
      </p>
    </div>
  );
}
