import { describe, expect, test, vi } from "vitest";
import { prisma } from "../src/lib/prisma";

import { renderTemplate } from "../src/services/templates";

describe("renderTemplate", () => {
  test("substitutes params", async () => {
    vi.spyOn(prisma.messageTemplate, "findUnique").mockResolvedValueOnce({
      key: "match_reminder",
      status: "enabled",
      body: "Hello {name}, meet {other}"
    } as any);
    const body = await renderTemplate("match_reminder", { name: "Alex", other: "Jules" });
    expect(body).toBe("Hello Alex, meet Jules");
  });

  test("throws when disabled", async () => {
    vi.spyOn(prisma.messageTemplate, "findUnique").mockResolvedValueOnce({
      key: "match_reminder",
      status: "disabled",
      body: "body"
    } as any);
    await expect(renderTemplate("match_reminder")).rejects.toThrow("TEMPLATE_NOT_FOUND_OR_DISABLED");
  });
});
