// file: src/lib/mailer.ts
import nodemailer from 'nodemailer';
import sgMail from '@sendgrid/mail';
import { env } from '../config/env';
import { logger } from './logger';

const hasSendgrid = Boolean(env.SENDGRID_API_KEY);
if (hasSendgrid) {
  sgMail.setApiKey(env.SENDGRID_API_KEY!);
}

const transport = nodemailer.createTransport(env.SMTP_URL);

const frontendOrigins = env.FRONTEND_URL.split(',')
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0);

const primaryFrontendOrigin = env.VERIFY_BASE_URL ?? frontendOrigins[0] ?? env.FRONTEND_URL;

export const sendMagicLink = async (email: string, token: string) => {
  const baseUrl = primaryFrontendOrigin.replace(/\/$/, '');
  const verifyUrl = `${baseUrl}/verify?token=${encodeURIComponent(token)}`;
  const subject = 'Your Duet Concierge magic link';
  const text = `Click the link to finish signing in: ${verifyUrl}\n\nIf you did not request this, you can ignore the message.`;
  const html = `<p>Click the button below to finish signing in:</p><p><a href="${verifyUrl}" style="display:inline-block;padding:10px 16px;background:#111;color:#fff;text-decoration:none;border-radius:6px;">Sign in to Duet Concierge</a></p><p>If you did not request this, you can ignore the email.</p>`;

  if (env.NODE_ENV === 'test') {
    logger.info('Magic link email (test mode)', { email, verifyUrl });
    return;
  }

  const fromAddress = env.EMAIL_FROM || env.SENDGRID_FROM || 'no-reply@verami.app';

  // Prefer SendGrid if available; otherwise fall back to SMTP.
  if (hasSendgrid) {
    await sgMail.send({
      to: email,
      from: fromAddress,
      subject,
      text,
      html
    });
    logger.info('Sent magic link email via SendGrid', { email });
    return;
  }

  await transport.sendMail({
    to: email,
    from: fromAddress,
    subject,
    text,
    html
  });

  logger.info('Sent magic link email', { email });
};
