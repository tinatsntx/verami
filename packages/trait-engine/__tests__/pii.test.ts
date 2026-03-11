import { stripPII } from "../src/pii";

describe("stripPII", () => {
  describe("edge cases and invalid inputs", () => {
    it("returns empty string for null", () => {
      // @ts-expect-error - testing invalid runtime input
      expect(stripPII(null)).toBe("");
    });

    it("returns empty string for undefined", () => {
      // @ts-expect-error - testing invalid runtime input
      expect(stripPII(undefined)).toBe("");
    });

    it("returns empty string for empty string", () => {
      expect(stripPII("")).toBe("");
    });

    it("returns empty string for non-string types", () => {
      // @ts-expect-error - testing invalid runtime input
      expect(stripPII(123)).toBe("");
      // @ts-expect-error - testing invalid runtime input
      expect(stripPII({})).toBe("");
    });
  });

  describe("no PII", () => {
    it("returns the original string if no PII is present", () => {
      const text = "This is a normal sentence without any sensitive information.";
      expect(stripPII(text)).toBe(text);
    });
  });

  describe("email redaction", () => {
    it("redacts standard email addresses", () => {
      expect(stripPII("Contact me at test@example.com")).toBe("Contact me at [redacted-email]");
    });

    it("redacts multiple email addresses", () => {
      expect(stripPII("Emails: a@b.com and c@d.org")).toBe("Emails: [redacted-email] and [redacted-email]");
    });
  });

  describe("phone number redaction", () => {
    it("redacts standard US phone numbers", () => {
      expect(stripPII("Call 555-123-4567 for help")).toBe("Call [redacted-phone] for help");
    });

    it("redacts phone numbers with country codes", () => {
      expect(stripPII("International +1-555-123-4567 number")).toBe("International [redacted-phone] number");
    });

    it("redacts phone numbers with parentheses", () => {
      expect(stripPII("Dial (555) 123-4567")).toBe("Dial [redacted-phone]");
    });
  });

  describe("URL redaction", () => {
    it("redacts https URLs", () => {
      expect(stripPII("Visit https://example.com/path")).toBe("Visit [redacted-url]");
    });

    it("redacts http URLs", () => {
      expect(stripPII("Visit http://www.example.org")).toBe("Visit [redacted-url]");
    });

    it("redacts URLs without protocol", () => {
      expect(stripPII("Go to www.example.net now")).toBe("Go to [redacted-url] now");
    });
  });

  describe("handle redaction", () => {
    it("redacts twitter/social handles", () => {
      expect(stripPII("Follow @username for more")).toBe("Follow [redacted-handle] for more");
    });

    it("redacts handles at the beginning of a string", () => {
      expect(stripPII("@user replied to the thread")).toBe("[redacted-handle] replied to the thread");
    });

    it("does not redact valid email addresses as handles", () => {
      // It should redact as email, not handle
      expect(stripPII("Email user@domain.com")).toBe("Email [redacted-email]");
    });
  });

  describe("address redaction", () => {
    it("redacts street addresses", () => {
      expect(stripPII("I live at 123 Main Street")).toBe("I live at [redacted-address]");
    });

    it("redacts abbreviated addresses", () => {
      expect(stripPII("Meet at 456 Oak Ave")).toBe("Meet at [redacted-address]");
    });

    it("redacts addresses with multiple words in street name", () => {
      expect(stripPII("Location: 789 Long Winding Road")).toBe("Location: [redacted-address]");
    });
  });

  describe("complex redaction", () => {
    it("redacts multiple different types of PII in one string", () => {
      const input = "Contact @support at support@example.com or call 555-123-4567. Visit https://example.com or our office at 123 Business Blvd.";
      const expected = "Contact [redacted-handle] at [redacted-email] or call [redacted-phone]. Visit [redacted-url] or our office at [redacted-address].";
      expect(stripPII(input)).toBe(expected);
    });

    it("cleans up duplicate whitespace and punctuation", () => {
      // Given the implementation:
      // return sanitized.replace(/\s{2,}/g, " ").replace(/\s+([.,!?;:])/g, "$1").trim();

      const input = "  Hello   there , @user !  Call me at 555-123-4567  .  ";
      // "@user" becomes "[redacted-handle]"
      // "555-123-4567" becomes "[redacted-phone]"
      const expected = "Hello there, [redacted-handle]! Call me at [redacted-phone].";

      expect(stripPII(input)).toBe(expected);
    });
  });
});
