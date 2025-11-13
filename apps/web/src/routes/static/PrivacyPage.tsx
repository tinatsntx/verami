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

const listStyle: CSSProperties = {
  marginLeft: "1.25rem",
};

export function PrivacyPage() {
  useEffect(() => {
    document.title = "Verami Privacy Policy";
  }, []);

  return (
    <div style={containerStyle}>
      <h1>Verami Privacy Policy</h1>
      <p>
        <strong>Last updated:</strong> October 2024.
      </p>
      <p>
        Verami collects and uses only the information we need to deliver our matchmaking concierge service. This summary
        explains the basics; a comprehensive policy will follow soon.
      </p>
      <ul style={listStyle}>
        <li>
          <strong>Data we collect:</strong> Account details (name, email, phone), preferences, concierge chat history,
          and technical diagnostics that help keep the service reliable.
        </li>
        <li>
          <strong>How we use it:</strong> To verify your account, surface relevant matches, personalize suggestions, and
          provide support including optional SMS notifications.
        </li>
        <li>
          <strong>Sharing:</strong> We do not sell your personal data. Limited third-party tools process information only
          on our behalf and under confidentiality obligations.
        </li>
        <li>
          <strong>Your choices:</strong> You can request access, updates, or deletion at any time by emailing
          <a href="mailto:hello@verami.app">hello@verami.app</a>. Reply STOP to SMS messages to opt out of that channel.
        </li>
        <li>
          <strong>Security:</strong> Administrative, technical, and physical safeguards help prevent unauthorized access.
          Please contact us immediately if you suspect misuse.
        </li>
      </ul>
      <p>
        Contact Verami, Dallas TX or email <a href="mailto:hello@verami.app">hello@verami.app</a> with any privacy
        questions.
      </p>
    </div>
  );
}
