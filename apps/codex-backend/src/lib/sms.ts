// file: src/lib/sms.ts
type SmsMessage = {
  phone: string;
  code: string;
  sentAt: Date;
};

export interface SmsProvider {
  sendOtp(phone: string, code: string): Promise<void>;
  getLastMessage(phone: string): SmsMessage | undefined;
}

class InMemorySmsProvider implements SmsProvider {
  private messages: SmsMessage[] = [];

  async sendOtp(phone: string, code: string) {
    this.messages.push({ phone, code, sentAt: new Date() });
  }

  getLastMessage(phone: string) {
    return this.messages
      .filter((msg) => msg.phone === phone)
      .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())[0];
  }
}

export const smsProvider: SmsProvider = new InMemorySmsProvider();
