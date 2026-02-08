import { describe, expect, it } from "vitest";

import { createEmptyDraft } from "../schemas/intake";
import { mergeDraftForHydration } from "./useIntakeWizard";

describe("mergeDraftForHydration", () => {
  it("keeps existing basics selections when incoming arrays are empty", () => {
    const existing = createEmptyDraft();
    existing.basics.genderIdentities = ["Woman"];
    existing.basics.sexualOrientations = ["Straight"];
    existing.basics.relationshipStyles = ["Monogamy"];
    existing.basics.relationshipIntent = "long_term";

    const incoming = createEmptyDraft();
    incoming.account.email = "tina@example.com";
    incoming.basics.displayName = "Tina";

    const merged = mergeDraftForHydration(incoming, existing);

    expect(merged.basics.displayName).toBe("Tina");
    expect(merged.basics.genderIdentities).toEqual(["Woman"]);
    expect(merged.basics.sexualOrientations).toEqual(["Straight"]);
    expect(merged.basics.relationshipStyles).toEqual(["Monogamy"]);
    expect(merged.basics.relationshipIntent).toBe("long_term");
  });

  it("prefers incoming non-empty arrays over existing arrays", () => {
    const existing = createEmptyDraft();
    existing.basics.genderIdentities = ["Woman"];

    const incoming = createEmptyDraft();
    incoming.basics.genderIdentities = ["Non-binary"];

    const merged = mergeDraftForHydration(incoming, existing);
    expect(merged.basics.genderIdentities).toEqual(["Non-binary"]);
  });

  it("keeps incoming boolean values, including false", () => {
    const existing = createEmptyDraft();
    existing.review.matchmakingConsent = true;

    const incoming = createEmptyDraft();
    incoming.review.matchmakingConsent = false;

    const merged = mergeDraftForHydration(incoming, existing);
    expect(merged.review.matchmakingConsent).toBe(false);
  });
});
