// file: src/lib/sms.ts
import twilio from 'twilio';
import { env } from '../config/env';
import { logger } from './logger';

type SmsMessage = {
  phone: string;
  code: string;
  sentAt: Date;
};

type SmsSendResult = {
  mockCode?: string | null;
};

export type SmsProviderType = 'mock' | 'twilio';

export interface SmsProvider {
  type: SmsProviderType;
  sendOtp(phone: string, code?: string): Promise<SmsSendResult>;
  verifyOtp(phone: string, code: string): Promise<boolean>;
  getLastMessage(phone: string): SmsMessage | undefined;
}

class InMemorySmsProvider implements SmsProvider {
  readonly type: SmsProviderType = 'mock';
  private messages: SmsMessage[] = [];
  private readonly mockCode: string;

  constructor(mockCode: string) {
    this.mockCode = mockCode;
  }

  async sendOtp(phone: string, code?: string) {
    const otp = code ?? this.mockCode;
    this.messages.push({ phone, code: otp, sentAt: new Date() });
    return { mockCode: otp };
  }

  async verifyOtp(phone: string, code: string) {
    const latest = this.getLastMessage(phone);
    return latest?.code === code;
  }

  getLastMessage(phone: string) {
    return this.messages
      .filter((msg) => msg.phone === phone)
      .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())[0];
  }
}

class TwilioVerifyProvider implements SmsProvider {
  readonly type: SmsProviderType = 'twilio';
  private readonly client;
  private readonly serviceSid: string;

  constructor(accountSid: string, authToken: string, serviceSid: string) {
    this.client = twilio(accountSid, authToken);
    this.serviceSid = serviceSid;
  }

  async sendOtp(phone: string) {
    await this.client.verify.v2.services(this.serviceSid).verifications.create({ to: phone, channel: 'sms' });
    logger.info('Twilio verification initiated', { phone });
    return { mockCode: null };
  }

  async verifyOtp(phone: string, code: string) {
    const result = await this.client.verify.v2.services(this.serviceSid).verificationChecks.create({ to: phone, code });
    logger.info('Twilio verification check', { phone, status: result.status });
    return result.status === 'approved';
  }

  getLastMessage() {
    return undefined;
  }
}

const providerFromEnv = (env.PHONE_VERIFICATION_PROVIDER ?? '').trim().toLowerCase();
const mockCode = env.PHONE_VERIFICATION_MOCK_CODE ?? '000000';

const hasTwilioConfig = Boolean(
  env.TWILIO_ACCOUNT_SID && env.TWILIO_ACCOUNT_SID.trim() && env.TWILIO_AUTH_TOKEN && env.TWILIO_AUTH_TOKEN.trim() && env.TWILIO_VERIFY_SERVICE_SID && env.TWILIO_VERIFY_SERVICE_SID.trim()
);

let resolvedProvider: SmsProvider;

if (hasTwilioConfig && (providerFromEnv === '' || providerFromEnv === 'twilio')) {
  resolvedProvider = new TwilioVerifyProvider(
    env.TWILIO_ACCOUNT_SID!.trim(),
    env.TWILIO_AUTH_TOKEN!.trim(),
    env.TWILIO_VERIFY_SERVICE_SID!.trim()
  );
} else {
  if (providerFromEnv === 'twilio' && !hasTwilioConfig) {
    logger.warn('Twilio selected but configuration is incomplete. Falling back to mock SMS provider.');
  }
  resolvedProvider = new InMemorySmsProvider(mockCode);
}

export const smsProvider: SmsProvider = resolvedProvider;
