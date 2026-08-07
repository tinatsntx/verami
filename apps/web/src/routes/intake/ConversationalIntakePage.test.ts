import { describe, expect, it } from "vitest";

import { resolveDurableIntakeStep } from "./ConversationalIntakePage";

describe("resolveDurableIntakeStep", () => {
  it("maps conversational aliases to server-supported resume steps", () => {
    expect(resolveDurableIntakeStep("intro-account")).toBe("account");
    expect(resolveDurableIntakeStep("consent")).toBe("review");
  });

  it("preserves shared step identifiers", () => {
    expect(resolveDurableIntakeStep("basics")).toBe("basics");
    expect(resolveDurableIntakeStep("media")).toBe("media");
  });
});
