import { scoreRisk } from '../src';

describe('scoreRisk', () => {
  it('flags money ask and link spam', () => {
    const result = scoreRisk({
      account: { id: 'acct_1', createdAt: Date.now() },
      profile: { hasFace: false, livenessOK: false },
      network: { lastCountries: ['US', 'DE', 'NG'] },
      behavior: { msgRate: 120, linkRate: 0.8, likeRate: 0.99, replyRate: 0.01 },
      text: { firstMsg: 'Hi dear, invest in bitcoin—wire now', moneyAsk: true, externalLink: true }
    } as any);

    expect(result.score).toBeGreaterThanOrEqual(0.8);
    expect(result.actions).toContain('kyc');
    expect(result.reasons).toEqual(expect.arrayContaining(['no_face', 'liveness_fail', 'links_spammy', 'money_request_terms']));
  });
});
