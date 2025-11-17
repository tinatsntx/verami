import { describe, expect, test } from "vitest";
import { classifyKeyword } from "../src/routes/webhooksTwilioSms";

describe("Twilio keyword classification", () => {
  test("identifies STOP synonyms", () => {
    expect(classifyKeyword("stop")).toBe("STOP");
    expect(classifyKeyword("Stopall")).toBe("STOP");
  });

  test("identifies START synonyms", () => {
    expect(classifyKeyword("yes")).toBe("START");
    expect(classifyKeyword("Unstop")).toBe("START");
  });

  test("identifies HELP", () => {
    expect(classifyKeyword("HELP")).toBe("HELP");
    expect(classifyKeyword("info")).toBe("HELP");
  });

  test("returns null for other content", () => {
    expect(classifyKeyword("hello there")).toBeNull();
  });
});
