import pino from "pino";

const REDACT_PATHS = [
  "req.headers.authorization",
  "req.body.password",
  "req.body.email",
  "req.body.phone",
  "req.body.phoneNumber",
  "metadata.email",
  "metadata.phone",
  "*.token",
  "payload.email",
  "payload.phone",
  "payload.phoneNumber"
];

export function createLogger(name: string) {
  return pino({
    name,
    redact: {
      paths: REDACT_PATHS,
      censor: "[redacted]"
    }
  });
}
