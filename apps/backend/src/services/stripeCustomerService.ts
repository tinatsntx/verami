import type { User } from "../prismaClient";

import { prisma } from "../db/prisma";
import { getStripeClient } from "../shared/stripe";

export async function ensureStripeCustomer(user: User): Promise<string> {
  if (user.stripeCustomerId) {
    return user.stripeCustomerId;
  }
  const stripe = getStripeClient();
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
  const stripe = getStripeClient();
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
