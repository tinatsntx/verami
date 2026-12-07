import { createHash, randomBytes } from "crypto";
import type { Request } from "express";
import sg from "@sendgrid/mail";

const DOMAIN_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const TOKEN_BYTES = 32;
const DEFAULT_TTL_MINUTES = 30;
const DEFAULT_EMAIL_COOLDOWN_MS = 2 * 60 * 1000;

const PUBLIC_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.uk",
  "yahoo.co.in",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "protonmail.com",
  "proton.me",
  "pm.me",
  "gmx.com",
  "gmx.net",
  "gmx.de",
  "mail.com",
  "fastmail.com",
  "hey.com",
  "zoho.com",
  "yandex.com",
  "yandex.ru",
  "tutanota.com",
  "tuta.com",
  "hushmail.com",
  "qq.com",
  "163.com",
  "126.com",
  "sina.com",
  "sina.cn"
]);

const MAIL_FROM =
  process.env.MAIL_FROM ||
  process.env.MAIL_FROM_EMAIL ||
  process.env.SENDGRID_SINGLE_SENDER ||
  "no-reply@verami.app";
const MAIL_REPLY_TO = process.env.MAIL_REPLY_TO || process.env.MAIL_REPLYTO_EMAIL || "support@verami.app";
const MAIL_FROM_NAME = process.env.MAIL_FROM_NAME || "Verami";

const DEFAULT_VERIFY_SUCCESS_PATH = "/settings/credentials";
const DEFAULT_VERIFY_FAILURE_PATH = "/settings/credentials";

const normalizeBaseUrl = (value: string): string => (value.endsWith("/") ? value.slice(0, -1) : value);

const resolvePositiveNumber = (raw: string | undefined, fallback: number): number => {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
};

export function credentialEmailCooldownMs(): number {
  return resolvePositiveNumber(process.env.CREDENTIALS_VERIFY_EMAIL_COOLDOWN_MS, DEFAULT_EMAIL_COOLDOWN_MS);
}

export function credentialTokenTtlMinutes(): number {
  return resolvePositiveNumber(process.env.CREDENTIALS_VERIFY_TTL_MINUTES, DEFAULT_TTL_MINUTES);
}

export function normalizeDomain(input?: string | null): string | null {
  if (!input) return null;
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;

  const withoutProtocol = trimmed.replace(/^https?:\/\//, "");
  const withoutPath = withoutProtocol.split("/")[0];
  const withoutAt = withoutPath.startsWith("@") ? withoutPath.slice(1) : withoutPath;
  const domain = withoutAt.includes("@") ? withoutAt.split("@").pop() ?? "" : withoutAt;

  if (!DOMAIN_PATTERN.test(domain)) {
    return null;
  }

  return domain;
}

export function extractEmailDomain(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at <= 0 || at === email.length - 1) {
    return null;
  }
  return normalizeDomain(email.slice(at + 1));
}

export function isPublicEmailDomain(domain: string): boolean {
  const normalized = normalizeDomain(domain);
  if (!normalized) {
    return false;
  }
  return PUBLIC_EMAIL_DOMAINS.has(normalized);
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function generateVerificationToken(now = new Date()): {
  token: string;
  tokenHash: string;
  expiresAt: Date;
} {
  const token = randomBytes(TOKEN_BYTES).toString("hex");
  const tokenHash = hashToken(token);
  const ttlMinutes = credentialTokenTtlMinutes();
  const expiresAt = new Date(now.getTime() + ttlMinutes * 60 * 1000);
  return { token, tokenHash, expiresAt };
}

export function resolveCredentialVerifyBaseUrl(req: Request): string {
  const envBase = process.env.CREDENTIALS_VERIFY_BASE_URL;
  if (envBase) {
    return normalizeBaseUrl(envBase);
  }
  const host = req.get("host");
  if (host) {
    return normalizeBaseUrl(`${req.protocol}://${host}`);
  }
  const fallback =
    process.env.APP_URL ||
    process.env.FRONTEND_ORIGIN ||
    "https://verami.app";
  return normalizeBaseUrl(fallback);
}

export function resolveCredentialRedirectBaseUrl(): string {
  const base =
    process.env.CREDENTIALS_VERIFY_REDIRECT_BASE_URL ||
    process.env.APP_URL ||
    process.env.FRONTEND_ORIGIN ||
    "https://verami.app";
  return normalizeBaseUrl(base);
}

export function buildCredentialVerifyUrl(baseUrl: string, token: string): string {
  const target = new URL("/v1/credentials/verify", baseUrl);
  target.searchParams.set("token", token);
  return target.toString();
}

export function buildCredentialRedirectUrl(baseUrl: string, ok: boolean, reason?: string): string {
  const path = ok ? DEFAULT_VERIFY_SUCCESS_PATH : DEFAULT_VERIFY_FAILURE_PATH;
  const target = new URL(path, baseUrl);
  target.searchParams.set("verified", ok ? "1" : "0");
  if (!ok && reason) {
    target.searchParams.set("reason", reason);
  }
  return target.toString();
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function buildCredentialVerifyHtml(params: {
  label: string;
  domain: string;
  verifyUrl: string;
  ttlMinutes: number;
}): string {
  let url: URL;
  try { url = new URL(params.verifyUrl); }
  catch { throw new Error("invalid_credential_verify_url"); }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("invalid_credential_verify_url");
  }
  const label = escapeHtml(params.label);
  const domain = escapeHtml(params.domain);
  const verifyUrl = escapeHtml(url.toString());
  const ttlMinutes = escapeHtml(String(params.ttlMinutes));
  return `
    <div style="font-family:Inter,system-ui,sans-serif">
      <h2 style="margin:0 0 12px">Verify your credential</h2>
      <p>We received a request to verify <b>${label}</b> with a ${domain} email.</p>
      <p><a href="${verifyUrl}" style="display:inline-block;padding:12px 18px;background:#0F172A;color:#fff;text-decoration:none;border-radius:8px">Verify credential</a></p>
      <p style="color:#6B7280;font-size:14px">This link expires in ${ttlMinutes} minutes.</p>
      <p style="color:#6B7280;font-size:14px">If you did not request this, you can ignore this email.</p>
      <p style="color:#6B7280;font-size:14px">Verification only confirms access to the email domain, not employment, enrollment, or licensing.</p>
      <p style="color:#6B7280;font-size:14px">If the button doesn't work, paste this link into your browser:<br>${verifyUrl}</p>
    </div>
  `;
}

export async function sendCredentialVerificationEmail(params: {
  to: string;
  label: string;
  domain: string;
  verifyUrl: string;
  ttlMinutes: number;
}): Promise<void> {
  const apiKey = process.env.SENDGRID_API_KEY;
  if (!apiKey) {
    const error = new Error("sendgrid_not_configured");
    (error as any).code = "sendgrid_not_configured";
    throw error;
  }

  sg.setApiKey(apiKey);

  const html = buildCredentialVerifyHtml({
    label: params.label,
    domain: params.domain,
    verifyUrl: params.verifyUrl,
    ttlMinutes: params.ttlMinutes
  });

  await sg.send({
    to: params.to,
    from: MAIL_FROM_NAME ? { email: MAIL_FROM, name: MAIL_FROM_NAME } : MAIL_FROM,
    replyTo: MAIL_REPLY_TO,
    subject: "Verify your credential on Verami",
    html,
    trackingSettings: {
      clickTracking: {
        enable: false,
        enableText: false
      }
    }
  });
}
