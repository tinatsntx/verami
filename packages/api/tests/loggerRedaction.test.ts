import { describe, expect, test, vi } from "vitest";
import type { LoggerOptions } from "pino";

const pinoSpy = vi.fn(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn()
}));

vi.mock("pino", () => ({
  default: (options: LoggerOptions) => pinoSpy(options),
  __esModule: true
}));

import { createLogger } from "../src/lib/logger";

describe("logger redaction", () => {
  test("redacts email and phone tokens", () => {
    createLogger("test");
    const config = pinoSpy.mock.calls[0]?.[0] as LoggerOptions;
    expect(config?.redact?.paths).toEqual(
      expect.arrayContaining([
        "req.body.email",
        "payload.email",
        "req.body.phone",
        "payload.phoneNumber",
        "*.token"
      ])
    );
  });
});
