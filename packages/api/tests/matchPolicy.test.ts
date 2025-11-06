import { describe, expect, test } from "vitest";
import { canStartWithPrompt } from "../src/services/matchPolicy";

const MATCH_POLICY = {
  EITHER: "either_first",
  WOMEN: "women_first",
  PROMPT: "prompt_only"
} as const;

const GENDER = {
  MAN: "man",
  WOMAN: "woman",
  NONBINARY: "nonbinary"
} as const;

describe("match policy evaluation", () => {
  test("either_first allows any user", () => {
    const result = canStartWithPrompt({
      policy: MATCH_POLICY.EITHER as any,
      starterGender: GENDER.MAN as any,
      otherGender: GENDER.WOMAN as any,
      usingPrompt: false
    });
    expect(result).toBe(true);
  });

  test("women_first restricts to women", () => {
    const allowed = canStartWithPrompt({
      policy: MATCH_POLICY.WOMEN as any,
      starterGender: GENDER.WOMAN as any,
      otherGender: GENDER.MAN as any,
      usingPrompt: false
    });
    const denied = canStartWithPrompt({
      policy: MATCH_POLICY.WOMEN as any,
      starterGender: GENDER.MAN as any,
      otherGender: GENDER.WOMAN as any,
      usingPrompt: false
    });
    expect(allowed).toBe(true);
    expect(denied).toBe(false);
  });

  test("women_first allows non-woman via prompt", () => {
    const allowed = canStartWithPrompt({
      policy: MATCH_POLICY.WOMEN as any,
      starterGender: GENDER.MAN as any,
      otherGender: GENDER.WOMAN as any,
      usingPrompt: true
    });
    expect(allowed).toBe(true);
  });

  test("prompt_only requires prompts", () => {
    const denied = canStartWithPrompt({
      policy: MATCH_POLICY.PROMPT as any,
      starterGender: GENDER.MAN as any,
      otherGender: GENDER.WOMAN as any,
      usingPrompt: false
    });
    const allowed = canStartWithPrompt({
      policy: MATCH_POLICY.PROMPT as any,
      starterGender: GENDER.MAN as any,
      otherGender: GENDER.WOMAN as any,
      usingPrompt: true
    });
    expect(denied).toBe(false);
    expect(allowed).toBe(true);
  });
});
