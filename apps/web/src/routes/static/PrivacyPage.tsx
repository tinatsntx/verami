import { useEffect } from "react";
import type { CSSProperties } from "react";

const pageStyle: CSSProperties = {
  maxWidth: "800px",
  margin: "40px auto",
  padding: "0 16px",
  fontFamily: "Inter, system-ui, -apple-system, Segoe UI, Roboto, Arial",
  fontSize: "16px",
  lineHeight: "1.6",
};

const headingStyle: CSSProperties = {
  fontFamily: "Poppins, Inter, system-ui",
  fontSize: "32px",
  marginTop: 0,
};

const subheadingStyle: CSSProperties = {
  fontFamily: "Poppins, Inter, system-ui",
  fontSize: "22px",
  marginTop: "32px",
};

const mutedStyle: CSSProperties = {
  color: "#555",
};

export function PrivacyPage() {
  useEffect(() => {
    document.title = "Privacy Policy – Verami";
  }, []);

  return (
    <div style={pageStyle}>
      <h1 style={headingStyle}>Privacy Policy</h1>
      <p style={mutedStyle}>Last updated: September 24, 2025</p>
      <p>
        <strong>Verami</strong> (“we,” “us,” or “our”) is an AI-concierge dating service that helps
        verified adults meet and plan great first dates. We respect your privacy and explain below how
        we collect, use, and protect your information.
      </p>

      <h2 style={subheadingStyle}>Who we are</h2>
      <p>
        <strong>Controller:</strong> Verami
        <br />
        <strong>Address:</strong> 539 W. Commerce St #3769, Dallas, TX 75208
        <br />
        <strong>Contact:</strong> <a href="mailto:privacy@verami.app">privacy@verami.app</a>
      </p>

      <h2 style={subheadingStyle}>What we collect</h2>
      <ul style={{ paddingLeft: "20px" }}>
        <li>
          <strong>Account &amp; identity data:</strong> name, email, phone (optional), age confirmation,
          photos, selfie liveness checks, and ID details you submit for verification.
        </li>
        <li>
          <strong>Profile data:</strong> prompts, interests, preferences, location city/region (no
          continuous background tracking).
        </li>
        <li>
          <strong>Usage data:</strong> app actions (likes, messages sent, logins), device info, IP, and
          diagnostics.
        </li>
        <li>
          <strong>Communications:</strong> emails, support requests, and in-app messages.
        </li>
        <li>
          <strong>Payment data:</strong> processed by our payment provider; we don’t store full card
          numbers.
        </li>
        <li>
          <strong>Cookies &amp; similar tech:</strong> for login sessions, analytics, and marketing
          preferences.
        </li>
      </ul>

      <h2 style={subheadingStyle}>How we use data</h2>
      <ul style={{ paddingLeft: "20px" }}>
        <li>Create and secure your account; verify identity and prevent fraud/catfishing.</li>
        <li>Match and message: generate suggestions, coach first messages, reduce ghosting.</li>
        <li>Send transactional emails and, with consent, marketing emails.</li>
        <li>Improve the product (analytics, debugging) and comply with law.</li>
      </ul>

      <h2 style={subheadingStyle}>Legal bases</h2>
      <p>
        Consent, performance of a contract, legitimate interests (security/anti-fraud, product
        improvement), and legal obligation.
      </p>

      <h2 style={subheadingStyle}>Sharing &amp; processors</h2>
      <p>
        We don’t sell personal information. We use vetted processors (e.g., Twilio SendGrid for email;
        Stripe for payments; analytics/hosting providers) under data processing agreements.
      </p>

      <h2 style={subheadingStyle}>Data retention</h2>
      <p>
        We keep data while your account is active. Delete your account in the app to request deletion;
        some data may be retained as required by law or for safety.
      </p>

      <h2 style={subheadingStyle}>Your choices</h2>
      <ul style={{ paddingLeft: "20px" }}>
        <li>Unsubscribe via email links or manage preferences in the app.</li>
        <li>Email <a href="mailto:privacy@verami.app">privacy@verami.app</a> for access/erasure/portability requests.</li>
      </ul>

      <h2 style={subheadingStyle}>State privacy</h2>
      <p>
        We do not sell or share personal information for cross-context behavioral advertising. Request
        access/deletion/correction at <a href="mailto:privacy@verami.app">privacy@verami.app</a>.
      </p>

      <h2 style={subheadingStyle}>Children</h2>
      <p>Verami is 18+ only.</p>

      <h2 style={subheadingStyle}>Security</h2>
      <p>
        Encryption in transit, strong authentication, and least-privilege access. Report issues to <a href="mailto:security@verami.app">security@verami.app</a>.
      </p>

      <h2 style={subheadingStyle}>International transfers</h2>
      <p>
        Where data is transferred internationally, we use recognized safeguards (e.g., SCCs) with our
        processors.
      </p>

      <h2 style={subheadingStyle}>Changes</h2>
      <p>We’ll update this page when changes occur and note the “Last updated” date.</p>

      <p>
        <strong>Contact:</strong> <a href="mailto:privacy@verami.app">privacy@verami.app</a> | 539 W.
        Commerce St #3769, Dallas, TX 75208
      </p>
    </div>
  );
}



