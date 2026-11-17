import { afterEach, describe, expect, it, vi } from "vitest";

import { logUnhandledRejection } from "./unhandledRejection";

describe("logUnhandledRejection", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function loggedLines(spy: ReturnType<typeof vi.spyOn>) {
    return spy.mock.calls.map((call) => JSON.parse(String(call[0])));
  }

  it("logs the name, string code and stack of an Error", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const error = Object.assign(new TypeError("boom"), { code: "P2023", url: "/v1/x?email=a@b.c" });

    logUnhandledRejection(error);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(loggedLines(spy)).toEqual([
      { event: "process.unhandled_rejection", name: "TypeError", code: "P2023", stack: error.stack },
    ]);
    expect(String(spy.mock.calls[0][0])).not.toContain("email=");
  });

  it("omits a non-string code", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    logUnhandledRejection(Object.assign(new Error("x"), { code: 42 }));

    expect(loggedLines(spy)[0]).not.toHaveProperty("code");
  });

  it("logs only the type of a non-Error reason, not its value", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    logUnhandledRejection("secret member@example.test");
    logUnhandledRejection({ code: "otp_locked", body: { email: "member@example.test" } });
    logUnhandledRejection(undefined);

    expect(loggedLines(spy)).toEqual([
      { event: "process.unhandled_rejection", name: "string" },
      { event: "process.unhandled_rejection", name: "object", code: "otp_locked" },
      { event: "process.unhandled_rejection", name: "undefined" },
    ]);
    expect(spy.mock.calls.join(" ")).not.toContain("member@example.test");
  });

  it("never throws, even when reading the reason throws", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const hostile = {
      get code() {
        throw new Error("getter");
      },
    };

    expect(() => logUnhandledRejection(hostile)).not.toThrow();
    expect(loggedLines(spy)).toEqual([{ event: "process.unhandled_rejection" }]);
  });

  it("never throws when console.error itself throws", () => {
    vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("console down");
    });

    expect(() => logUnhandledRejection(new Error("x"))).not.toThrow();
  });
});
