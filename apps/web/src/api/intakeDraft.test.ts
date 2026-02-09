import { beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyDraft, type IntakeDraft } from "../schemas/intake";

const httpMocks = vi.hoisted(() => ({
  getJSON: vi.fn(),
  getLegacyJSON: vi.fn(),
  postJSON: vi.fn(),
  postLegacyJSON: vi.fn(),
}));

vi.mock("./http", () => ({
  getJSON: httpMocks.getJSON,
  getLegacyJSON: httpMocks.getLegacyJSON,
  postJSON: httpMocks.postJSON,
  postLegacyJSON: httpMocks.postLegacyJSON,
  HttpError: class HttpError extends Error {
    readonly response: Response;

    constructor(response: Response) {
      super(`HTTP ${response.status}`);
      this.response = response;
    }
  },
}));

import { fetchIntakeDraft } from "./intakeDraft";

const DRAFT_STORAGE_PREFIX = "verami:intake-draft";

function keyForEmail(email: string): string {
  return `${DRAFT_STORAGE_PREFIX}:${email.trim().toLowerCase()}`;
}

function makeDraft(overrides?: Partial<IntakeDraft>): IntakeDraft {
  const base = createEmptyDraft();
  return {
    ...base,
    ...overrides,
    basics: {
      ...base.basics,
      ...(overrides?.basics ?? {}),
    },
  };
}

function writeLocalDraft(email: string, draft: IntakeDraft, updatedAt: string) {
  window.localStorage.setItem(
    keyForEmail(email),
    JSON.stringify({
      version: 1,
      updatedAt,
      draft,
    }),
  );
}

describe("fetchIntakeDraft", () => {
  beforeEach(() => {
    httpMocks.getJSON.mockReset();
    httpMocks.getLegacyJSON.mockReset();
    httpMocks.postJSON.mockReset();
    httpMocks.postLegacyJSON.mockReset();
    window.localStorage.clear();
  });

  it("prefers newer local draft when remote is older and empty", async () => {
    const email = "tina@example.com";
    const localDraft = makeDraft({
      basics: {
        displayName: "Tina",
        genderIdentities: ["Woman"],
        sexualOrientations: ["Straight"],
        relationshipStyles: ["Monogamy"],
        relationshipIntent: "long_term",
      },
    });

    writeLocalDraft(email, localDraft, "2026-02-08T15:00:00.000Z");

    httpMocks.getJSON.mockResolvedValue({
      ok: true,
      draft: makeDraft(),
      updatedAt: "2026-02-08T14:00:00.000Z",
    });
    httpMocks.getLegacyJSON.mockResolvedValue({ ok: true, draft: null, updatedAt: null });

    const result = await fetchIntakeDraft({ email });

    expect(result?.basics.displayName).toBe("Tina");
    expect(result?.basics.genderIdentities).toEqual(["Woman"]);
  });

  it("prefers newer remote draft when remote timestamp is newer", async () => {
    const email = "tina@example.com";
    const localDraft = makeDraft({
      basics: {
        displayName: "Tina",
        genderIdentities: ["Woman"],
      },
    });
    const remoteDraft = makeDraft({
      basics: {
        displayName: "Tina",
        genderIdentities: ["Non-binary"],
      },
    });

    writeLocalDraft(email, localDraft, "2026-02-08T14:00:00.000Z");
    httpMocks.getJSON.mockResolvedValue({
      ok: true,
      draft: remoteDraft,
      updatedAt: "2026-02-08T15:00:00.000Z",
    });
    httpMocks.getLegacyJSON.mockResolvedValue({ ok: true, draft: null, updatedAt: null });

    const result = await fetchIntakeDraft({ email });

    expect(result?.basics.genderIdentities).toEqual(["Non-binary"]);
  });

  it("keeps richer account data when newer remote draft is effectively empty", async () => {
    const email = "tina@example.com";
    const localDraft = makeDraft({
      account: {
        email,
        phone: "+16465552222",
        otpConsent: true,
      },
    });
    const remoteDraft = makeDraft({
      account: {
        email,
        phone: undefined,
        otpConsent: false,
      },
    });

    writeLocalDraft(email, localDraft, "2026-02-08T14:00:00.000Z");
    httpMocks.getJSON.mockResolvedValue({
      ok: true,
      draft: remoteDraft,
      updatedAt: "2026-02-08T15:00:00.000Z",
    });
    httpMocks.getLegacyJSON.mockResolvedValue({ ok: true, draft: null, updatedAt: null });

    const result = await fetchIntakeDraft({ email });

    expect(result?.account.email).toBe(email);
    expect(result?.account.phone).toBe("+16465552222");
    expect(result?.account.otpConsent).toBe(true);
  });
});
