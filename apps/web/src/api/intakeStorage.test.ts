import { beforeEach, describe, expect, it } from "vitest";

import {
  clearAllLocalIntakeDrafts,
  readLocalIntakeDraft,
  writeLocalIntakeDraft,
} from "./intakeStorage";
import { createEmptyDraft } from "../schemas/intake";

const DRAFT_PREFIX = "verami:intake-draft";

describe("intakeStorage", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("writes drafts under userId and normalized email keys", () => {
    const draft = createEmptyDraft();
    writeLocalIntakeDraft(draft, "user-1", "Test@Email.com");

    const userKey = `${DRAFT_PREFIX}:user-1`;
    const emailKey = `${DRAFT_PREFIX}:test@email.com`;

    const userRaw = window.localStorage.getItem(userKey);
    const emailRaw = window.localStorage.getItem(emailKey);

    expect(userRaw).toBeTruthy();
    expect(emailRaw).toBeTruthy();
  });

  it("reads drafts from legacy email keys and migrates to userId key", () => {
    const draft = createEmptyDraft();
    const legacyKey = `${DRAFT_PREFIX}:Test@Email.com`;
    const payload = {
      version: 1,
      updatedAt: new Date().toISOString(),
      draft,
    };
    window.localStorage.setItem(legacyKey, JSON.stringify(payload));

    const result = readLocalIntakeDraft("user-1", "Test@Email.com");
    expect(result?.draft).toEqual(draft);

    const migratedKey = `${DRAFT_PREFIX}:user-1`;
    expect(window.localStorage.getItem(migratedKey)).toBeTruthy();
  });

  it("does not adopt an anonymous draft once user identity exists", () => {
    const draft = createEmptyDraft();
    draft.basics.displayName = "Someone else";
    const unknownKey = `${DRAFT_PREFIX}:unknown`;
    const payload = {
      version: 1,
      updatedAt: new Date().toISOString(),
      draft,
    };
    window.localStorage.setItem(unknownKey, JSON.stringify(payload));

    const result = readLocalIntakeDraft("user-2", "known@example.com");
    expect(result).toBeNull();

    const migratedKey = `${DRAFT_PREFIX}:user-2`;
    expect(window.localStorage.getItem(migratedKey)).toBeNull();
    expect(window.localStorage.getItem(unknownKey)).toBeTruthy();
  });

  it("keeps anonymous drafts available only before identity is known", () => {
    const draft = createEmptyDraft();
    draft.basics.displayName = "Anonymous";
    const unknownKey = `${DRAFT_PREFIX}:unknown`;
    window.localStorage.setItem(
      unknownKey,
      JSON.stringify({
        version: 1,
        updatedAt: new Date().toISOString(),
        draft,
      }),
    );

    expect(readLocalIntakeDraft(null, null)?.draft.basics.displayName).toBe("Anonymous");
  });

  it("purges every legacy browser draft without removing status records", () => {
    window.localStorage.setItem(`${DRAFT_PREFIX}:first@example.com`, "first");
    window.localStorage.setItem(`${DRAFT_PREFIX}:second@example.com`, "second");
    window.localStorage.setItem("verami:intake-status:first@example.com", "status");

    clearAllLocalIntakeDrafts();

    expect(window.localStorage.getItem(`${DRAFT_PREFIX}:first@example.com`)).toBeNull();
    expect(window.localStorage.getItem(`${DRAFT_PREFIX}:second@example.com`)).toBeNull();
    expect(window.localStorage.getItem("verami:intake-status:first@example.com")).toBe("status");
  });
});
