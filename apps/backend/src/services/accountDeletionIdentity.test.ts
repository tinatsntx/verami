import { describe, expect, it } from "vitest";

import { ensureDeletedIdentityMetadata } from "./accountDeletionService";

describe("account deletion identity tombstones", () => {
  it("preserves an existing tombstone when the user row is already gone", () => {
    expect(
      ensureDeletedIdentityMetadata({ deletedIdentityHash: "existing-hash", retained: true }, null),
    ).toEqual({ deletedIdentityHash: "existing-hash", retained: true });
  });

  it("fails closed when neither an email nor a prior tombstone is recoverable", () => {
    expect(() => ensureDeletedIdentityMetadata({ accountDeletion: { status: "pending" } }, null)).toThrow(
      "deleted_identity_hash_missing",
    );
  });
});
