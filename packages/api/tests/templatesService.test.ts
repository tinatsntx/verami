import { describe, expect, test, vi } from "vitest";

const templateMock = vi.hoisted(() => ({
  findUnique: vi.fn()
}));

vi.mock("../src/lib/prisma", () => ({
  prisma: {
    messageTemplate: templateMock
  }
}));

import { renderTemplate } from "../src/services/templates";

describe("renderTemplate", () => {
  test("substitutes params", async () => {
    templateMock.findUnique.mockResolvedValueOnce({
      key: "match_reminder",
      status: "enabled",
      body: "Hello {name}, meet {other}"
    });
    const body = await renderTemplate("match_reminder", { name: "Alex", other: "Jules" });
    expect(body).toBe("Hello Alex, meet Jules");
  });

  test("throws when disabled", async () => {
    templateMock.findUnique.mockResolvedValueOnce({
      key: "match_reminder",
      status: "disabled",
      body: "body"
    });
    await expect(renderTemplate("match_reminder")).rejects.toThrow("TEMPLATE_NOT_FOUND_OR_DISABLED");
  });
});
