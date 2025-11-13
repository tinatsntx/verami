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

export function TermsPage() {
  useEffect(() => {
    document.title = "Verami Terms of Service";
  }, []);

  return (
    <div style={containerStyle}>
      <h1>Verami Terms of Service</h1>
      <p>
        <strong>Last updated:</strong> October 2024.
      </p>
      <p>
        By using Verami web or mobile experiences, you agree to these Terms, our <a href="/privacy">Privacy Policy</a>,
        and all applicable laws. If you do not accept the Terms, please do not use the service.
      </p>
      <ul style={listStyle}>
        <li>
          <strong>Eligibility:</strong> Verami is offered to adults 18 years and older residing in the United States.
        </li>
        <li>
          <strong>Use of service:</strong> Use the product only for personal matchmaking and concierge features. Do not
          misuse the service, attempt unauthorized access, or share other members' information without consent.
        </li>
        <li>
          <strong>Messaging and SMS:</strong> When you enable SMS alerts you consent to receive up to 4 messages per
          month about verification, reminders, or support. Reply STOP to cancel, HELP for help. Msg&amp;Data rates may
          apply.
        </li>
        <li>
          <strong>Content:</strong> You are responsible for any information you submit. We may remove content or restrict
          accounts that violate these Terms or harm the community.
        </li>
        <li>
          <strong>Termination:</strong> We may suspend or end access if we detect fraud, abuse, or legal risks. You can
          close your account at any time by contacting support.
        </li>
      </ul>
      <p>
        Questions? Email <a href="mailto:hello@verami.app">hello@verami.app</a> or mail Verami, Dallas TX.
      </p>
    </div>
  );
}
