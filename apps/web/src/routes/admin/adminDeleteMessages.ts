import type { HttpError } from '../../api/http';

export function adminDeleteConfirmText(label: string): string {
  return `Delete user ${label}? This permanently removes their account and data, removes their matches and chats for the other person too, and cancels their PayPal subscription.`;
}

const REFUSAL_MESSAGES: Record<string, string> = {
  account_deletion_open_stake:
    'Delete refused: this member has a stake with a payment hold still open. Wait for it to settle or void it first.',
  subscription_cancel_failed:
    'Delete refused: their PayPal subscription could not be cancelled, so nothing was deleted. Try again later.',
  account_deletion_failed: 'Delete failed. The account was not deleted. Check the server log for account_deletion.admin_failed.',
};

/** The reason the backend gave for refusing an admin delete, or the status for anything else. */
export async function describeAdminDeleteFailure(err: HttpError): Promise<string> {
  try {
    const body = (await err.response.clone().json()) as { error?: unknown } | null;
    const message = typeof body?.error === 'string' ? REFUSAL_MESSAGES[body.error] : undefined;
    if (message) return message;
  } catch {
    // Not JSON: fall back to the status.
  }
  return `Delete failed (${err.response.status}).`;
}
