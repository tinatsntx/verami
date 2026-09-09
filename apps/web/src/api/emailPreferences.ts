import { backendRequest } from './backendClient';
import { API } from './http';
export type EmailPreferences = {
  launch: boolean;
  product: boolean;
  canSubscribe: boolean;
  updatedAt: string | null;
};
export async function fetchEmailPreferences() {
  return (await backendRequest<{ data: EmailPreferences }>('/v1/account/email-preferences')).data;
}
export async function saveEmailPreferences(input: Pick<EmailPreferences, 'launch' | 'product'>) {
  return (
    await backendRequest<{ data: EmailPreferences }>('/v1/account/email-preferences', {
      method: 'PATCH',
      jsonBody: input,
    })
  ).data;
}
export async function unsubscribeEmail(token: string, category: 'launch' | 'product' | 'all') {
  const response = await fetch(`${API}/v1/email-preferences/unsubscribe`, {
    method: 'POST',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, category }),
  });
  if (!response.ok)
    throw new Error(
      response.status === 400
        ? 'This link is invalid or was replaced. Email privacy@verami.app to unsubscribe.'
        : 'We couldn’t save your request. Please retry or email privacy@verami.app.',
    );
  const result = await response.json();
  if (result.data?.unsubscribed !== true)
    throw new Error('We couldn’t confirm your request. Please retry.');
}
