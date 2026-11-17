import { describe, expect, it } from 'vitest';

import { HttpError } from '../../api/http';
import { describeAdminDeleteFailure, adminDeleteConfirmText } from './adminDeleteMessages';

function httpError(status: number, body: unknown): HttpError {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return new HttpError(new Response(text, { status, headers: { 'Content-Type': 'application/json' } }));
}

describe('admin delete messages', () => {
  it('names what deletion removes and cancels in the confirm text', () => {
    expect(adminDeleteConfirmText('member@example.test')).toBe(
      'Delete user member@example.test? This permanently removes their account and data, removes their matches and chats for the other person too, and cancels their PayPal subscription.',
    );
  });

  it.each([
    [
      409,
      { error: 'account_deletion_open_stake' },
      'Delete refused: this member has a stake with a payment hold still open. Wait for it to settle or void it first.',
    ],
    [
      502,
      { error: 'subscription_cancel_failed' },
      'Delete refused: their PayPal subscription could not be cancelled, so nothing was deleted. Try again later.',
    ],
    [409, { error: 'account_deletion_failed', code: 'P2003' }, 'Delete failed. The account was not deleted. Check the server log for account_deletion.admin_failed.'],
    [500, { error: 'internal_error' }, 'Delete failed (500).'],
    [409, 'not json', 'Delete failed (409).'],
  ])('describes a %i %j response', async (status, body, expected) => {
    expect(await describeAdminDeleteFailure(httpError(status, body))).toBe(expected);
  });

  it('leaves the response body readable for other readers', async () => {
    const error = httpError(409, { error: 'account_deletion_open_stake' });
    await describeAdminDeleteFailure(error);
    expect(await error.response.json()).toEqual({ error: 'account_deletion_open_stake' });
  });
});
