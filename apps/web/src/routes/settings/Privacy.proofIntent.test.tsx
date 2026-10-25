import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Privacy } from './Privacy';
import { DashboardPrivacyPage } from '../dashboard/DashboardPrivacyPage';
import * as api from '../../api/accountDeletion';
import * as dashboard from '../../api/dashboard';

const pending = {
  status: 'pending',
  phase: 'scheduled',
  force: false,
  gracePeriodHours: 720,
  accountStatus: 'active',
  holdActive: false,
  billingStatus: 'paid',
} as const;
const proof = { timestamp: 1792713600000, signature: 'synthetic-proof' };

beforeEach(() => {
  vi.spyOn(api, 'fetchAccountDeletionState').mockResolvedValue(pending);
  vi.spyOn(api, 'fetchDataExportStatus').mockResolvedValue(null);
  vi.spyOn(api, 'issueDeletionReauth').mockResolvedValue(proof);
  vi.spyOn(api, 'cancelAccountDeletion').mockResolvedValue({
    ...pending,
    status: 'cancelled',
    phase: 'cancelled',
  });
  vi.spyOn(dashboard, 'fetchDashboardSummary').mockResolvedValue(null as never);
});
afterEach(() => vi.restoreAllMocks());

describe('privacy cancellation proof callers', () => {
  it('requests a cancellation proof from the dashboard without a deletion confirmation', async () => {
    render(
      <MemoryRouter>
        <DashboardPrivacyPage />
      </MemoryRouter>,
    );
    const cancel = await screen.findByRole('button', { name: 'Cancel request' });
    await waitFor(() => expect(cancel).toBeEnabled());
    fireEvent.click(cancel);
    await waitFor(() => expect(api.cancelAccountDeletion).toHaveBeenCalledWith(proof));
    expect(api.issueDeletionReauth).toHaveBeenCalledWith(
      expect.objectContaining({ intent: 'cancel_deletion' }),
    );
  });

  it('requests a cancellation proof from the settings dialog', async () => {
    render(
      <MemoryRouter>
        <Privacy />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel request' }));
    fireEvent.change(screen.getByLabelText('Confirmation text'), { target: { value: 'DELETE' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel request' })[1]);
    await waitFor(() => expect(api.cancelAccountDeletion).toHaveBeenCalledWith(proof));
    expect(api.issueDeletionReauth).toHaveBeenCalledWith(
      expect.objectContaining({ intent: 'cancel_deletion' }),
    );
  });
});
