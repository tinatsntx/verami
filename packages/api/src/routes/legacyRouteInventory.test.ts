import { readdirSync } from "fs";
import path from "path";

import { LEGACY_ROUTE_FILE_ALLOWLIST } from "./legacyRouteInventory";

describe("legacy route inventory", () => {
  it("freezes packages/api route growth while apps/backend is canonical", () => {
    const actual = readdirSync(path.resolve(__dirname))
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && file !== "legacyRouteInventory.ts")
      .sort();

    expect(actual).toEqual([...LEGACY_ROUTE_FILE_ALLOWLIST].sort());
  });
});
