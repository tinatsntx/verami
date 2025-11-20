import type { User } from "@prisma/client";

import { prisma } from "../db/prisma";
import { createStripeClient } from "../shared/stripe";

const stripe = createStripeClient();

export async function ensureStripeCustomer(user: User): Promise<string> {
  if (user.stripeCustomerId) {
    return user.stripeCustomerId;
  }
  const customer = await stripe.customers.create({
    email: user.email,
    metadata: { userId: user.id },
  });
  await prisma.user.update({
    where: { id: user.id },
    data: { stripeCustomerId: customer.id },
  });
  return customer.id;
}

export async function setDefaultPaymentMethod(user: User, paymentMethodId: string): Promise<void> {
  const customerId = user.stripeCustomerId ?? (await ensureStripeCustomer(user));
  await stripe.customers.update(customerId, {
    invoice_settings: { default_payment_method: paymentMethodId },
  });
  await prisma.user.update({
    where: { id: user.id },
    data: { stripeDefaultPaymentMethodId: paymentMethodId },
  });
}

export async function detachDefaultPaymentMethod(userId: string): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: { stripeDefaultPaymentMethodId: null },
  });
}
