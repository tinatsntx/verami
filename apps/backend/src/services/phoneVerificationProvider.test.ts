import { afterEach, describe, expect, it, vi } from 'vitest';

const originalEnv = {
  nodeEnv: process.env.NODE_ENV,
  provider: process.env.PHONE_VERIFICATION_PROVIDER,
  accountSid: process.env.TWILIO_ACCOUNT_SID,
  authToken: process.env.TWILIO_AUTH_TOKEN,
  serviceSid: process.env.TWILIO_VERIFY_SERVICE_SID,
};

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

afterEach(() => {
  restoreEnv('NODE_ENV', originalEnv.nodeEnv);
  restoreEnv('PHONE_VERIFICATION_PROVIDER', originalEnv.provider);
  restoreEnv('TWILIO_ACCOUNT_SID', originalEnv.accountSid);
  restoreEnv('TWILIO_AUTH_TOKEN', originalEnv.authToken);
  restoreEnv('TWILIO_VERIFY_SERVICE_SID', originalEnv.serviceSid);
  vi.resetModules();
});

describe('phone verification provider boundary', () => {
  it('fails closed before a mock provider can run in production', async () => {
    process.env.NODE_ENV = 'production';
    process.env.PHONE_VERIFICATION_PROVIDER = 'mock';
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_VERIFY_SERVICE_SID;
    vi.resetModules();
    const { assertPhoneVerificationProviderAvailable } = await import(
      './phoneVerificationService.js'
    );

    expect(() => assertPhoneVerificationProviderAvailable()).toThrow('phone_provider_unavailable');
  });
});
