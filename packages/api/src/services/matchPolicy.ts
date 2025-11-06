import { Gender, MatchPolicy } from "@prisma/client";

export function canStartWithPrompt(args: {
  policy: MatchPolicy;
  starterGender: Gender;
  otherGender: Gender;
  usingPrompt: boolean;
}): boolean {
  const { policy, starterGender, otherGender, usingPrompt } = args;

  if (policy === "prompt_only") {
    return usingPrompt;
  }

  if (policy === "women_first") {
    const isStarterWoman = starterGender === "woman";
    const isOtherWoman = otherGender === "woman";
    if (isStarterWoman) return true;
    if (!isStarterWoman && isOtherWoman) return usingPrompt;
    return true;
  }

  return true;
}
