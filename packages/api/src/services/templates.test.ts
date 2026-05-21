import { beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "../lib/prisma";
import { renderTemplate } from "./templates";

const findUnique = prisma.messageTemplate.findUnique as unknown as ReturnType<typeof vi.fn>;

describe("renderTemplate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("replaces placeholders literally when parameter names contain regex characters", async () => {
    findUnique.mockResolvedValue({
      key: "welcome",
      status: "active",
      body: "Hi {first.name}. Repeat: {first.name}. Keep {firstXname}.",
    });

    await expect(renderTemplate("welcome", { "first.name": "Ada" })).resolves.toBe(
      "Hi Ada. Repeat: Ada. Keep {firstXname}.",
    );
  });

  it("rejects missing or disabled templates", async () => {
    findUnique.mockResolvedValue({ key: "disabled", status: "disabled", body: "Nope" });

    await expect(renderTemplate("disabled")).rejects.toThrow("TEMPLATE_NOT_FOUND_OR_DISABLED");
  });
});
