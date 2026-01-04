// file: src/services/requestIp.ts
import type { Request } from 'express';

const IP_HEADERS = ['cf-connecting-ip', 'x-forwarded-for', 'x-real-ip'];

const extractForwardedIp = (value: string | string[] | undefined): string | null => {
  if (!value) return null;
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) return null;
  const first = raw.split(',')[0]?.trim();
  return first && first.length > 0 ? first : null;
};

export const getRequestIp = (req: Request): string | null => {
  for (const header of IP_HEADERS) {
    const value = req.headers[header];
    const ip = extractForwardedIp(value as string | string[] | undefined);
    if (ip) {
      return ip;
    }
  }
  return req.socket?.remoteAddress ?? null;
};
