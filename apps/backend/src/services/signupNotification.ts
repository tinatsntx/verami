import sg from "@sendgrid/mail";

export type SignupNotificationSource =
  | "auth_consent"
  | "bearer_auth"
  | "email_verification_complete"
  | "email_verification_request"
  | "intake_submission"
  | "otp_verification"
  | "phone_verification_start";

export type SignupNotificationInput = {
  email: string;
  source: SignupNotificationSource;
  userId?: string | null;
  createdAt?: Date;
};

const DEFAULT_ADMIN_URL = "https://intake.verami.app/admin";

function parseEmailList(raw: string | undefined): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((entry) => entry.trim().toLowerCase())
        .filter((entry) => /^\S+@\S+\.\S+$/.test(entry)),
    ),
  );
}

export function resolveSignupNotificationRecipients(): string[] {
  return [
    ...parseEmailList(process.env.SIGNUP_NOTIFICATION_EMAILS),
    ...parseEmailList(process.env.ADMIN_SIGNUP_NOTIFICATION_EMAILS),
    ...parseEmailList(process.env.ADMIN_EMAILS),
    ...parseEmailList(process.env.ADMIN_EMAIL),
  ].filter((email, index, values) => values.indexOf(email) === index);
}

function resolveMailFrom(): string | { email: string; name: string } {
  const email =
    process.env.MAIL_FROM ||
    process.env.MAIL_FROM_EMAIL ||
    process.env.SENDGRID_SINGLE_SENDER ||
    "no-reply@verami.app";
  const name = process.env.MAIL_FROM_NAME || "Verami";
  return name ? { email, name } : email;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildSignupNotificationHtml(input: Required<Pick<SignupNotificationInput, "email" | "source">> & {
  userId: string | null;
  createdAt: Date;
  adminUrl: string;
}): string {
  const safeEmail = escapeHtml(input.email);
  const safeUserId = escapeHtml(input.userId ?? "Unavailable");
  const safeSource = escapeHtml(input.source);
  const safeCreatedAt = escapeHtml(input.createdAt.toISOString());
  const safeAdminUrl = escapeHtml(input.adminUrl);
  return `
    <div style="font-family:Inter,system-ui,sans-serif">
      <h2 style="margin:0 0 12px">New Verami account signup</h2>
      <p>A new account was created.</p>
      <table style="border-collapse:collapse">
        <tr><td style="padding:4px 12px 4px 0;color:#6B7280">Email</td><td style="padding:4px 0"><b>${safeEmail}</b></td></tr>
        <tr><td style="padding:4px 12px 4px 0;color:#6B7280">User ID</td><td style="padding:4px 0">${safeUserId}</td></tr>
        <tr><td style="padding:4px 12px 4px 0;color:#6B7280">Source</td><td style="padding:4px 0">${safeSource}</td></tr>
        <tr><td style="padding:4px 12px 4px 0;color:#6B7280">Created</td><td style="padding:4px 0">${safeCreatedAt}</td></tr>
      </table>
      <p><a href="${safeAdminUrl}" style="display:inline-block;padding:10px 14px;background:#4F46E5;color:#fff;text-decoration:none;border-radius:8px">Open admin</a></p>
    </div>
  `;
}

export async function notifyNewAccountSignup(input: SignupNotificationInput): Promise<boolean> {
  if (process.env.NODE_ENV === "test" && process.env.SIGNUP_NOTIFICATION_TEST_SEND !== "1") {
    return false;
  }

  const recipients = resolveSignupNotificationRecipients();
  const apiKey = process.env.SENDGRID_API_KEY;
  if (!apiKey || recipients.length === 0) {
    return false;
  }

  const createdAt = input.createdAt ?? new Date();
  const adminUrl = process.env.SIGNUP_NOTIFICATION_ADMIN_URL || DEFAULT_ADMIN_URL;
  const normalizedEmail = input.email.trim().toLowerCase();
  const userId = input.userId ?? null;
  const html = buildSignupNotificationHtml({
    email: normalizedEmail,
    source: input.source,
    userId,
    createdAt,
    adminUrl,
  });

  try {
    sg.setApiKey(apiKey);
    await sg.send({
      to: recipients,
      from: resolveMailFrom(),
      replyTo: process.env.MAIL_REPLY_TO || process.env.MAIL_REPLYTO_EMAIL || "support@verami.app",
      subject: "New Verami account signup",
      text: [
        "A new Verami account was created.",
        `Email: ${normalizedEmail}`,
        `User ID: ${userId ?? "Unavailable"}`,
        `Source: ${input.source}`,
        `Created: ${createdAt.toISOString()}`,
        `Admin: ${adminUrl}`,
      ].join("\n"),
      html,
      trackingSettings: {
        clickTracking: {
          enable: false,
          enableText: false,
        },
      },
    });
    return true;
  } catch (error: any) {
    console.warn("[signup-notification] failed to send new signup notice", {
      source: input.source,
      userId,
      error: error?.message || error,
    });
    return false;
  }
}
