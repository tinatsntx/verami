const EMAIL_REGEX = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_REGEX =
  /(?<!\w)(?:\+?1[-.\s]*)?(?:\(?\d{3}\)?[-.\s]*)?\d{3}[-.\s]?\d{4}\b/g;
const HANDLE_REGEX = /(^|\s)@[a-z0-9_]{3,}\b/gi;
const URL_REGEX =
  /\b(?:https?:\/\/)?(?:www\.)?[a-z0-9][a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]*)?\b/gi;
const ADDRESS_REGEX =
  /\b\d{1,5}\s(?:[A-Z][a-z]*\s){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Lane|Ln|Drive|Dr|Boulevard|Blvd)\b/gi;

export function stripPII(text: string): string {
  if (!text || typeof text !== "string") {
    return "";
  }

  let sanitized = text;
  sanitized = sanitized.replace(EMAIL_REGEX, "[redacted-email]");
  sanitized = sanitized.replace(PHONE_REGEX, "[redacted-phone]");
  sanitized = sanitized.replace(URL_REGEX, "[redacted-url]");
  sanitized = sanitized.replace(HANDLE_REGEX, (match) =>
    match.replace(/@[a-z0-9_]{3,}\b/i, "[redacted-handle]")
  );
  sanitized = sanitized.replace(ADDRESS_REGEX, "[redacted-address]");

  // Remove lingering duplicate whitespace introduced by replacements.
  return sanitized
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,!?;:])/g, "$1")
    .trim();
}
