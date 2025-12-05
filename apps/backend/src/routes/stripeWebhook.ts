import type { Request, Response } from "express";
import Stripe from "stripe";

import { prisma } from "../db/prisma";
import {
  applyMembershipStatus,
  findUserByMembershipIdentifiers,
  MembershipStatus,
} from "../services/membershipService";
import { paymentsProvider } from "../config/payments.js";
import { getOptionalEnv } from "../shared/env";
import { getStripeClient, hasStripeConfig } from "../shared/stripe";
import { setDefaultPaymentMethod } from "../services/stripeCustomerService.js";
import { mapPaymentIntentStatus, updateStakeIntentStatus } from "../services/stakeService.js";

const stripeEnabled = paymentsProvider === "stripe" && hasStripeConfig();
const webhookSecret = getOptionalEnv("STRIPE_WEBHOOK_SECRET");

type CheckoutSession = Stripe.Checkout.Session;
type Invoice = Stripe.Invoice;
type Subscription = Stripe.Subscription;

export async function stripeWebhookHandler(req: Request, res: Response) {
  if (!stripeEnabled || !webhookSecret) {
    return res.status(503).json({ ok: false, error: "stripe_disabled" });
  }

  let stripe: Stripe;
  try {
    stripe = getStripeClient();
  } catch {
    return res.status(503).json({ ok: false, error: "stripe_disabled" });
  }

  const signature = req.headers["stripe-signature"];
  if (!signature) {
    return res.status(400).json({ ok: false, error: "missing_signature" });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(req.body, signature, webhookSecret);
  } catch (error: any) {
    console.error("[stripe] webhook signature verification failed:", error?.message || error);
    return res.status(400).json({ ok: false, error: "invalid_signature" });
  }

  if (!event?.id) {
    return res.status(400).json({ ok: false, error: "missing_event_id" });
  }

  const existing = await prisma.stripeEvent.findUnique({ where: { id: event.id } });
  if (existing) {
    console.log("[stripe] duplicate event received:", event.id);
    return res.json({ ok: true, duplicate: true });
  }

  try {
    const handled = await processStripeEvent(event, stripe);
    await prisma.stripeEvent.create({ data: { id: event.id, type: event.type ?? null } });
    res.json({ ok: true, handled });
  } catch (error: any) {
    console.error("[stripe] webhook processing error:", error?.message || error, {
      eventId: event.id,
      type: event.type,
    });
    res.status(500).json({ ok: false, error: "webhook_processing_failed" });
  }
}

async function processStripeEvent(event: Stripe.Event, stripe: Stripe): Promise<boolean> {
  switch (event.type) {
    case "checkout.session.completed":
      return handleCheckoutCompleted(event.data.object as CheckoutSession, stripe);
    case "invoice.paid":
      return handleInvoicePaid(event.data.object as Invoice, stripe);
    case "invoice.payment_failed":
      return handleInvoiceFailed(event.data.object as Invoice, stripe);
    case "customer.subscription.deleted":
      return handleSubscriptionDeleted(event.data.object as Subscription, stripe);
    case "setup_intent.succeeded":
      return handleSetupIntentSucceeded(event.data.object as Stripe.SetupIntent, stripe);
    case "payment_intent.amount_capturable_updated":
    case "payment_intent.canceled":
    case "payment_intent.succeeded":
      return handleStakePaymentIntent(event.data.object as Stripe.PaymentIntent);
    default:
      console.log("[stripe] ignoring event:", event.type);
      return false;
  }
}

async function handleCheckoutCompleted(session: CheckoutSession, stripe: Stripe): Promise<boolean> {
  if (session.mode !== "subscription") {
    return false;
  }
  const customerId = getStripeId(session.customer);
  const subscriptionRef = session.subscription;
  const subscriptionId = getStripeId(subscriptionRef);
  const userId = normalizeString(session.metadata?.userId);
  const email = normalizeString(session.customer_email ?? session.customer_details?.email);

  if (!customerId || !subscriptionId) {
    console.warn("[stripe] checkout session missing customer/subscription", { sessionId: session.id });
    return false;
  }

  const subscription = await ensureSubscription(subscriptionRef, stripe);
  const status = subscription ? mapSubscriptionStatus(subscription.status) : "active_paid";

  const user = await findUserByMembershipIdentifiers({
    userId,
    customerId,
    subscriptionId,
    email,
  });
  if (!user) {
    console.warn("[stripe] no user found for checkout session", {
      sessionId: session.id,
      customerId,
      subscriptionId,
      userId,
      email,
    });
    return false;
  }

  await applyMembershipStatus(user.id, status, {
    stripeCustomerId: customerId,
    stripeSubscriptionId: subscriptionId,
  });
  console.log("[stripe] checkout session processed", { userId: user.id, planStatus: status });
  return true;
}

async function handleInvoicePaid(invoice: Invoice, _stripe: Stripe): Promise<boolean> {
  const subscriptionId = getStripeId(invoice.subscription);
  const customerId = getStripeId(invoice.customer);
  const user = await findUserByMembershipIdentifiers({
    subscriptionId,
    customerId,
  });
  if (!user) {
    console.warn("[stripe] invoice.paid without matching user", { subscriptionId, customerId });
    return false;
  }
  await applyMembershipStatus(user.id, "active_paid");
  console.log("[stripe] invoice paid", { userId: user.id });
  return true;
}

async function handleInvoiceFailed(invoice: Invoice, _stripe: Stripe): Promise<boolean> {
  const subscriptionId = getStripeId(invoice.subscription);
  const customerId = getStripeId(invoice.customer);
  const user = await findUserByMembershipIdentifiers({
    subscriptionId,
    customerId,
  });
  if (!user) {
    console.warn("[stripe] invoice.payment_failed without matching user", { subscriptionId, customerId });
    return false;
  }
  await applyMembershipStatus(user.id, "past_due");
  console.log("[stripe] invoice payment failed", { userId: user.id });
  return true;
}

async function handleSubscriptionDeleted(subscription: Subscription, _stripe: Stripe): Promise<boolean> {
  const subscriptionId = subscription.id;
  const customerId = getStripeId(subscription.customer);
  const user = await findUserByMembershipIdentifiers({
    subscriptionId,
    customerId,
  });
  if (!user) {
    console.warn("[stripe] subscription.deleted without matching user", { subscriptionId, customerId });
    return false;
  }
  await applyMembershipStatus(user.id, "canceled", { stripeSubscriptionId: null });
  console.log("[stripe] subscription canceled", { userId: user.id });
  return true;
}

async function handleSetupIntentSucceeded(intent: Stripe.SetupIntent, stripe: Stripe): Promise<boolean> {
  const paymentMethodId = getStripeId(intent.payment_method);
  const customerId = getStripeId(intent.customer);
  const userId = normalizeString(intent.metadata?.userId);
  if (!paymentMethodId || !customerId) {
    console.warn("[stripe] setup intent missing payment method/customer", { intentId: intent.id });
    return false;
  }
  const user = await findUserByMembershipIdentifiers({
    userId,
    customerId,
  });
  if (!user) {
    console.warn("[stripe] setup intent without matching user", { intentId: intent.id, customerId, userId });
    return false;
  }
  await setDefaultPaymentMethod(user, paymentMethodId);
  console.log("[stripe] default payment method saved", { userId: user.id });
  return true;
}

async function handleStakePaymentIntent(paymentIntent: Stripe.PaymentIntent): Promise<boolean> {
  if (paymentIntent.metadata?.kind !== "date_stake") {
    return false;
  }
  const status = mapPaymentIntentStatus(paymentIntent.status);
  await updateStakeIntentStatus(paymentIntent.id, status);
  console.log("[stripe] stake intent updated", { paymentIntentId: paymentIntent.id, status });
  return true;
}

type StripeResourceWithId = {
  id?: string | null;
};

function getStripeId(input: string | StripeResourceWithId | null | undefined): string | null {
  if (!input) return null;
  if (typeof input === "string") return input;
  if ("id" in input && typeof input.id === "string") {
    return input.id;
  }
  return null;
}

function normalizeString(value?: string | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

async function ensureSubscription(
  subscriptionInput: string | Stripe.Subscription | null | undefined,
  stripe: Stripe,
): Promise<Stripe.Subscription | null> {
  if (!subscriptionInput) {
    return null;
  }
  if (typeof subscriptionInput !== "string" && subscriptionInput.status) {
    return subscriptionInput;
  }
  const subscriptionId = typeof subscriptionInput === "string" ? subscriptionInput : subscriptionInput.id;
  if (!subscriptionId) {
    return null;
  }
  return stripe.subscriptions.retrieve(subscriptionId);
}

function mapSubscriptionStatus(raw?: string | null): MembershipStatus {
  switch (raw) {
    case "trialing":
      return "active_trial";
    case "past_due":
    case "unpaid":
    case "incomplete":
      return "past_due";
    case "canceled":
    case "incomplete_expired":
      return "canceled";
    default:
      return "active_paid";
  }
}
