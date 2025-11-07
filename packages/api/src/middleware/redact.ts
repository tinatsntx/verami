import { NextFunction, Request, Response } from "express";

const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_REGEX = /\b(?:\+?\d{1,2}\s?)?(?:\(?\d{3}\)?[\s.-]?){2}\d{4}\b/g;

declare module "express-serve-static-core" {
  interface Request {
    redactedBody?: unknown;
  }
}

function maskString(value: string) {
  return value.replace(EMAIL_REGEX, "[redacted-email]").replace(PHONE_REGEX, "[redacted-phone]");
}

function scrub(value: unknown): unknown {
  if (typeof value === "string") {
    return maskString(value);
  }
  if (Array.isArray(value)) {
    return value.map((entry) => scrub(entry));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, scrub(entry)])
    );
  }
  return value;
}

export function redactRequestMiddleware(req: Request, _res: Response, next: NextFunction) {
  if (req.body && typeof req.body === "object") {
    req.redactedBody = scrub(req.body);
  }
  next();
}
