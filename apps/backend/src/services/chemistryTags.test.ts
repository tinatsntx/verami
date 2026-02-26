import { describe, expect, it } from "vitest";

import { buildChemistryProfile, extractTagsFromImage, mapModelLabelsToTags } from "@duet/shared";

describe("chemistry tag extraction safety", () => {
  it("maps non-sensitive labels into allowlisted tags", () => {
    const tags = mapModelLabelsToTags(["hiking trail", "live music concert", "coffee date"]);

    expect(tags).toContain("hiking");
    expect(tags).toContain("outdoors");
    expect(tags).toContain("live_music");
    expect(tags).toContain("coffee");
  });

  it("filters disallowed/sensitive labels from the resulting chemistry profile", () => {
    const profile = buildChemistryProfile(["hiking", "race", "religion", "Hiking"], ["politics", "travel"]);

    expect(profile.tags).toContain("hiking");
    expect(profile.tags).toContain("travel");
    expect(profile.tags).not.toContain("race");
    expect(profile.tags).not.toContain("religion");
    expect(profile.tags).not.toContain("politics");
  });

  it("never maps sensitive model labels to chemistry tags", () => {
    const tags = mapModelLabelsToTags([
      "religion gathering",
      "ethnic style",
      "health diagnosis",
      "attractiveness score",
      "hiking trail",
    ]);

    expect(tags).toContain("hiking");
    expect(tags).not.toContain("religion");
    expect(tags).not.toContain("ethnicity");
    expect(tags).not.toContain("health");
    expect(tags).not.toContain("attractiveness");
  });

  it("falls back to filename-based mapping when image content is unavailable", async () => {
    const tags = await extractTagsFromImage(Buffer.from("not-a-real-image"), {
      fileName: "dog-beach-trip.png",
    });

    expect(tags).toContain("dogs");
    expect(tags).toContain("beach");
    expect(tags).toContain("travel");
  });
});
