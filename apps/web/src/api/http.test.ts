import { describe, expect, it } from "vitest";

import { LEGACY_INTAKE_API, resolveApiBases } from "./http";

describe("resolveApiBases", () => {
  it("keeps member API on the same legacy host by default", () => {
    const resolved = resolveApiBases({
      host: "verami-intake-web-node.onrender.com",
      preferLegacyIntake: true,
    });

    expect(resolved.api).toBe(LEGACY_INTAKE_API);
    expect(resolved.isLegacyIntake).toBe(true);
    expect(resolved.memberApi).toBe(LEGACY_INTAKE_API);
  });

  it("honors an explicit member API override when provided", () => {
    const resolved = resolveApiBases({
      host: "verami-intake-web-node.onrender.com",
      preferLegacyIntake: true,
      explicitMember: "https://member-api.example.com",
    });

    expect(resolved.memberApi).toBe("https://member-api.example.com");
  });

  it("uses the primary production API for verami.app", () => {
    const resolved = resolveApiBases({
      host: "verami.app",
    });

    expect(resolved.api).toBe("https://api.verami.app");
    expect(resolved.memberApi).toBe("https://api.verami.app");
    expect(resolved.isLegacyIntake).toBe(false);
  });
});
