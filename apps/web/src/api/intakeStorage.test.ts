import { beforeEach, describe, expect, it } from "vitest";

import { readLocalIntakeDraft, writeLocalIntakeDraft } from "./intakeStorage";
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

  it("reads drafts from anonymous key and migrates once user identity exists", () => {
    const draft = createEmptyDraft();
    const unknownKey = `${DRAFT_PREFIX}:unknown`;
    const payload = {
      version: 1,
      updatedAt: new Date().toISOString(),
      draft,
    };
    window.localStorage.setItem(unknownKey, JSON.stringify(payload));

    const result = readLocalIntakeDraft("user-2", "known@example.com");
    expect(result?.draft).toEqual(draft);

    const migratedKey = `${DRAFT_PREFIX}:user-2`;
    expect(window.localStorage.getItem(migratedKey)).toBeTruthy();
  });
});
