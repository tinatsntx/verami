import { describe, expect, it } from "vitest";

import { rcfaSubmitSchema } from "./rcfa";

describe("rcfa submit schema", () => {
  it("accepts in-memory session IDs that include hyphens", () => {
    const payload = {
      sessionId: "mem_rcfa_quick_4b5fd1b9-5f73-4d8c-8e62-4af07f982b9e_1739159175234_ab12cd",
      itemId: "Q001",
      response: { value: 4 },
      responseTimeMs: 1234,
    };

    const parsed = rcfaSubmitSchema.parse(payload);
    expect(parsed.sessionId).toBe(payload.sessionId);
  });

  it("accepts UUID session IDs", () => {
    const payload = {
      sessionId: "8b6a2909-5a43-4e39-9703-60f216f11771",
      itemId: "Q001",
      response: { value: 3 },
    };

    const parsed = rcfaSubmitSchema.parse(payload);
    expect(parsed.sessionId).toBe(payload.sessionId);
  });
});
