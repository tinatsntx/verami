import twilio from "twilio";
import { env } from "../config/env";
import { createLogger } from "../lib/logger";

const logger = createLogger("provider-scrubbers");

const twilioClient =
  env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN ? twilio(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN) : null;

async function safeFetch(url: string, init: RequestInit & { headers?: Record<string, string> }) {
  const response = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers ?? {})
    }
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Request failed: ${response.status} ${text}`);
  }
  return response;
}

export async function scrubTwilioResources(userId: string, phoneNumber?: string | null) {
  if (!twilioClient || !phoneNumber) {
    return { skipped: true };
  }
  const releasedNumbers: string[] = [];
  const removedParticipants: string[] = [];

  const numbers = await twilioClient.incomingPhoneNumbers.list({ phoneNumber, limit: 20 });
  for (const number of numbers) {
    try {
      await twilioClient.incomingPhoneNumbers(number.sid).remove();
      releasedNumbers.push(number.phoneNumber ?? number.sid);
    } catch (error) {
      logger.warn({ err: error, number: number.sid }, "Failed to release Twilio number");
    }
  }

  const participantConvos = await twilioClient.conversations.v1.participantConversations.list({
    address: phoneNumber,
    limit: 50
  });
  for (const pc of participantConvos) {
    try {
      await twilioClient.conversations.v1
        .conversations(pc.conversationSid)
        .participants(pc.participantSid)
        .remove();
      removedParticipants.push(pc.conversationSid);
    } catch (error) {
      logger.warn({ err: error, conversationSid: pc.conversationSid }, "Failed to remove Twilio participant");
    }
  }

  return { releasedNumbers, removedParticipants, phoneNumber, userId };
}

export async function scrubEmailProviders(email?: string | null) {
  if (!email || !env.SENDGRID_API_KEY) {
    return { skipped: true };
  }
  await safeFetch("https://api.sendgrid.com/v3/marketing/contacts", {
    method: "PUT",
    body: JSON.stringify({ list_ids: [], contacts: [{ email }] }),
    headers: { Authorization: `Bearer ${env.SENDGRID_API_KEY}` }
  });
  await safeFetch("https://api.sendgrid.com/v3/asm/suppressions/global", {
    method: "POST",
    body: JSON.stringify({ recipient_emails: [email] }),
    headers: { Authorization: `Bearer ${env.SENDGRID_API_KEY}` }
  });
  return { email };
}

export async function scrubAnalyticsProviders(userId: string, anonymousIds: string[]) {
  if (!env.SEGMENT_API_KEY) {
    return { skipped: true };
  }
  const body = {
    regulation_type: "Suppress_With_Delete",
    subject_type: "USER_ID",
    user_ids: [userId],
    anonymous_ids: anonymousIds
  };
  await safeFetch("https://platform.segmentapis.com/v1beta/workspaces/REGULATION/suppressions", {
    method: "POST",
    body: JSON.stringify(body),
    headers: {
      Authorization: `Bearer ${env.SEGMENT_API_KEY}`
    }
  }).catch((error) => {
    logger.warn({ err: error }, "Segment suppression request failed");
  });
  return { userId, anonymousIds };
}

export async function scrubCrmRecords(userId: string, email?: string | null) {
  if (!env.CRM_API_URL || !env.CRM_API_TOKEN || !email) {
    return { skipped: true };
  }
  const target = new URL("/contacts", env.CRM_API_URL);
  await safeFetch(target.toString(), {
    method: "DELETE",
    body: JSON.stringify({ email, userId }),
    headers: {
      Authorization: `Bearer ${env.CRM_API_TOKEN}`
    }
  }).catch((error) => logger.warn({ err: error }, "CRM deletion failed"));
  return { userId, email };
}

export async function purgeWarehouseRecords(userId: string, email?: string | null) {
  if (!env.DATA_WAREHOUSE_API_URL || !env.DATA_WAREHOUSE_API_TOKEN) {
    return { skipped: true };
  }
  await safeFetch(env.DATA_WAREHOUSE_API_URL, {
    method: "POST",
    body: JSON.stringify({ userId, email }),
    headers: {
      Authorization: `Bearer ${env.DATA_WAREHOUSE_API_TOKEN}`
    }
  }).catch((error) => logger.warn({ err: error }, "Warehouse purge failed"));
  return { userId };
}

export async function closeBillingAccount(userId: string, email?: string | null) {
  if (env.BILLING_PROVIDER !== "stripe" || !env.STRIPE_SECRET_KEY || !email) {
    return { skipped: true };
  }
  const params = new URLSearchParams({ email, limit: "1" });
  const customerResp = await safeFetch(`https://api.stripe.com/v1/customers?${params.toString()}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`
    }
  });
  const list = (await customerResp.json()) as { data: Array<{ id: string }> };
  if (!list?.data?.length) {
    return { skipped: true, reason: "NO_CUSTOMER" };
  }
  const customerId = list.data[0].id;
  const subsResp = await safeFetch(`https://api.stripe.com/v1/customers/${customerId}/subscriptions`, {
    method: "GET",
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` }
  });
  const subs = (await subsResp.json()) as { data: Array<{ id: string }> };
  for (const sub of subs.data) {
    await safeFetch(`https://api.stripe.com/v1/subscriptions/${sub.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` }
    });
  }
  await safeFetch(`https://api.stripe.com/v1/customers/${customerId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` }
  }).catch((error) => logger.warn({ err: error }, "Stripe customer delete failed"));
  return { customerId, subscriptionsCancelled: subs.data.length, userId };
}
