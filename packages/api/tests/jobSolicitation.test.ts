import { describe, expect, test } from "vitest";
import { detectJobSolicitation } from "../src/policy/jobSolicitation";

describe("job solicitation detector", () => {
  test("flags direct referral asks", () => {
    const result = detectJobSolicitation("Can you refer me?");
    expect(result.flagged).toBe(true);
  });

  test("flags hiring questions", () => {
    const result = detectJobSolicitation("Are you hiring right now?");
    expect(result.flagged).toBe(true);
  });

  test("flags recruiter intro asks", () => {
    const result = detectJobSolicitation("Intro me to recruiting?");
    expect(result.flagged).toBe(true);
  });

  test("does not flag normal work talk", () => {
    const result = detectJobSolicitation("What do you do?");
    expect(result.flagged).toBe(false);
    const result2 = detectJobSolicitation("How was your day at work?");
    expect(result2.flagged).toBe(false);
    const result3 = detectJobSolicitation("Are you busy this week?");
    expect(result3.flagged).toBe(false);
  });
});
