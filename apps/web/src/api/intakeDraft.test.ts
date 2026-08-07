import { beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyDraft, type IntakeDraft } from "../schemas/intake";
import { fetchIntakeDraft, saveIntakeDraft } from "./intakeDraft";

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

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
    },
  });
}

describe("fetchIntakeDraft", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    window.localStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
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

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("duet-concierge.onrender.com")) {
        return jsonResponse({ ok: true, draft: null, updatedAt: null });
      }
      return jsonResponse({
        ok: true,
        draft: makeDraft(),
        updatedAt: "2026-02-08T14:00:00.000Z",
      });
    });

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
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("duet-concierge.onrender.com")) {
        return jsonResponse({ ok: true, draft: null, updatedAt: null });
      }
      return jsonResponse({
        ok: true,
        draft: remoteDraft,
        updatedAt: "2026-02-08T15:00:00.000Z",
      });
    });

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
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("duet-concierge.onrender.com")) {
        return jsonResponse({ ok: true, draft: null, updatedAt: null });
      }
      return jsonResponse({
        ok: true,
        draft: remoteDraft,
        updatedAt: "2026-02-08T15:00:00.000Z",
      });
    });

    const result = await fetchIntakeDraft({ email });

    expect(result?.account.email).toBe(email);
    expect(result?.account.phone).toBe("+16465552222");
    expect(result?.account.otpConsent).toBe(true);
  });

  it("loads the authenticated draft without putting the email in the URL", async () => {
    const email = "owner@example.com";
    fetchMock.mockImplementation(async () =>
      jsonResponse({ ok: true, draft: makeDraft(), updatedAt: null }),
    );

    await fetchIntakeDraft({ userId: "user-1", email });

    const requestUrl = fetchMock.mock.calls
      .map(([input]) => String(input))
      .find((url) => url.includes("/v1/intake/draft"));
    expect(requestUrl).toBe("https://api.verami.app/v1/intake/draft");
    expect(requestUrl).not.toContain(email);
  });

  it("keeps the authenticated server draft authoritative over a newer local copy", async () => {
    const email = "owner@example.com";
    const localDraft = makeDraft({ basics: { displayName: "Stale local" } });
    const remoteDraft = makeDraft({ basics: { displayName: "Durable server" } });
    writeLocalDraft(email, localDraft, "2026-08-07T16:00:00.000Z");
    fetchMock.mockImplementation(async () =>
      jsonResponse({
        ok: true,
        draft: remoteDraft,
        updatedAt: "2026-08-07T15:00:00.000Z",
      }),
    );

    const result = await fetchIntakeDraft({
      userId: "user-1",
      email,
      authenticated: true,
    });

    expect(result?.basics.displayName).toBe("Durable server");
    expect(window.localStorage.getItem(keyForEmail(email))).toBeNull();
  });

  it("does not revive a browser draft when the authenticated server load fails", async () => {
    const email = "owner@example.com";
    writeLocalDraft(
      email,
      makeDraft({ basics: { displayName: "Sensitive local answers" } }),
      "2026-08-07T16:00:00.000Z",
    );
    fetchMock.mockRejectedValue(new TypeError("network unavailable"));

    await expect(
      fetchIntakeDraft({
        userId: "user-1",
        email,
        authenticated: true,
      }),
    ).rejects.toThrow("network unavailable");
    expect(window.localStorage.getItem(keyForEmail(email))).toBeNull();
  });

  it("saves the current step without sending a caller-owned email key", async () => {
    const draft = makeDraft({
      account: {
        email: "owner@example.com",
        otpConsent: true,
      },
    });
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/v1/csrf-token")) {
        return jsonResponse({ csrfEnabled: false, csrfToken: null });
      }
      return jsonResponse({ ok: true });
    });

    await saveIntakeDraft({
      userId: "user-1",
      email: "owner@example.com",
      draft,
      currentStep: "preferences",
      authenticated: true,
    });

    const saveCall = fetchMock.mock.calls.find(([input]) => String(input).endsWith("/v1/intake/save-draft"));
    expect(saveCall).toBeDefined();
    const body = JSON.parse(String(saveCall?.[1]?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      currentStep: "preferences",
      draft: {
        account: { email: "owner@example.com", otpConsent: true },
      },
    });
    expect(body).not.toHaveProperty("email");
    expect(window.localStorage.getItem(keyForEmail("owner@example.com"))).toBeNull();
  });

  it("keeps anonymous drafts local and does not call the authenticated endpoint", async () => {
    const email = "anonymous@example.com";
    const draft = makeDraft({ basics: { displayName: "Anonymous" } });

    await saveIntakeDraft({ email, draft, authenticated: false });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(keyForEmail(email))).toContain("Anonymous");
  });
});
