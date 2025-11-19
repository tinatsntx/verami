import { env } from "../config/env";
import { createLogger } from "../lib/logger";

const logger = createLogger("email-service");

type DeletionEmailState = "requested" | "cancelled" | "completed" | "blocked";

export async function sendDeletionStatusEmail(to: string | null | undefined, state: DeletionEmailState) {
  if (!to) return;
  if (!env.SENDGRID_API_KEY) {
    logger.info({ to, state }, "sendgrid not configured, skipping deletion email");
    return;
  }
  const subject = buildSubject(state);
  const text = buildBody(state);
  try {
    const payload = {
      personalizations: [{ to: [{ email: to }] }],
      from: { email: env.APP_SUPPORT_EMAIL, name: env.APP_BRAND },
      subject,
      content: [{ type: "text/plain", value: text }]
    };
    const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.SENDGRID_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });
    if (!response.ok) {
      logger.warn({ status: response.status, to }, "Failed to send deletion status email");
    }
  } catch (error) {
    logger.warn({ err: error, to }, "Failed to send deletion status email");
  }
}

function buildSubject(state: DeletionEmailState) {
  switch (state) {
    case "requested":
      return `${env.APP_BRAND} account deletion scheduled`;
    case "cancelled":
      return `${env.APP_BRAND} deletion request cancelled`;
    case "blocked":
      return `${env.APP_BRAND} deletion requires attention`;
    default:
      return `${env.APP_BRAND} account deleted`;
  }
}

function buildBody(state: DeletionEmailState) {
  switch (state) {
    case "requested":
      return `We received your deletion request. We'll finish erasing your data soon.\n\nIf this wasn't you, contact ${env.APP_SUPPORT_EMAIL}.`;
    case "cancelled":
      return `Your deletion request has been cancelled. Your ${env.APP_BRAND} account remains active.`;
    case "blocked":
      return `We hit a snag deleting your data. Our team has been notified and will follow up. No further action is needed from you.`;
    default:
      return `All ${env.APP_BRAND} data linked to this inbox has been deleted. We're sorry to see you go.`;
  }
}
