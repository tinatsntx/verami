export type SnapshotSummaryLike = {
  relationshipIntent?: string | null;
  values?: string[] | null;
  interests?: string[] | null;
  dealbreakers?: string[] | null;
  ageRange?: { min: number | null; max: number | null } | null;
  distanceKm?: number | null;
};

export type DraftGoal = "start" | "follow_up" | "ask_them_out" | "make_plan" | "reschedule";
export type DraftTone = "warm" | "playful" | "direct";
export type DraftLength = "short" | "medium";

export type DraftRequest = {
  goal: DraftGoal;
  tone: DraftTone;
  length: DraftLength;
  includeQuestion: boolean;
  matchName: string;
  interest?: string | null;
  lastMessage?: string | null;
  userIntent?: string | null;
  seed?: number;
};

export type PromptAnswerContext = {
  headline?: string | null;
  lookingFor?: string | null;
  bio?: string | null;
  interests?: string[] | null;
  values?: string[] | null;
  dealbreakers?: string[] | null;
};

export type ProfileFieldVariant = {
  tone: DraftTone;
  text: string;
};

type StarterRequest = {
  matchName: string;
  interests?: string[] | null;
  values?: string[] | null;
  lastMessage?: string | null;
};

function compactList(values?: string[] | null): string[] {
  return (values ?? []).map((value) => value.trim()).filter(Boolean);
}

function firstOrFallback(values: string[], fallback: string): string {
  return values[0] ?? fallback;
}

function dedupe(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const key = value.trim();
    if (!key.length || seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(key);
  }
  return out;
}

function normalizeIntent(value?: string | null): string | null {
  if (!value) {
    return null;
  }
  const normalized = value.trim().replaceAll("_", " ");
  if (!normalized.length) {
    return null;
  }
  return normalized;
}

function friendlyDealbreaker(value: string): string {
  const trimmed = value.trim();
  if (!trimmed.length) {
    return "clear communication";
  }
  if (trimmed.toLowerCase().includes("non-commun")) {
    return "consistent communication";
  }
  if (trimmed.toLowerCase().includes("dismissive")) {
    return "respectful follow-through";
  }
  if (trimmed.toLowerCase().includes("smok")) {
    return "healthy habits";
  }
  return trimmed.replace(/^no\s+/i, "");
}

function formatQuestion(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.length) {
    return "What’s something you’re excited about this week?";
  }
  return trimmed.endsWith("?") ? trimmed : `${trimmed}?`;
}

export function buildWhyThisMatchBullets(
  user: SnapshotSummaryLike | null | undefined,
  match: SnapshotSummaryLike | null | undefined,
): string[] {
  const userInterests = compactList(user?.interests);
  const matchInterests = compactList(match?.interests);
  const userValues = compactList(user?.values);
  const matchValues = compactList(match?.values);
  const userDealbreakers = compactList(user?.dealbreakers);
  const matchDealbreakers = compactList(match?.dealbreakers);

  const sharedInterests = matchInterests.filter((interest) =>
    userInterests.some((candidate) => candidate.toLowerCase() === interest.toLowerCase()),
  );
  const sharedValues = matchValues.filter((value) =>
    userValues.some((candidate) => candidate.toLowerCase() === value.toLowerCase()),
  );

  const bullets: string[] = [];
  if (sharedInterests.length) {
    bullets.push(
      `Shared interests: ${sharedInterests.slice(0, 2).join(", ")}.`,
    );
  }
  if (sharedValues.length) {
    bullets.push(`Shared values: ${sharedValues.slice(0, 2).join(", ")}.`);
  }

  const userIntent = normalizeIntent(user?.relationshipIntent);
  const matchIntent = normalizeIntent(match?.relationshipIntent);
  if (userIntent && matchIntent && userIntent.toLowerCase() === matchIntent.toLowerCase()) {
    bullets.push(`You’re both looking for ${userIntent}.`);
  }

  const userAgeMin = user?.ageRange?.min ?? null;
  const userAgeMax = user?.ageRange?.max ?? null;
  const matchAgeMin = match?.ageRange?.min ?? null;
  const matchAgeMax = match?.ageRange?.max ?? null;
  if (
    userAgeMin != null &&
    userAgeMax != null &&
    matchAgeMin != null &&
    matchAgeMax != null
  ) {
    const overlap = Math.max(0, Math.min(userAgeMax, matchAgeMax) - Math.max(userAgeMin, matchAgeMin));
    if (overlap > 0) {
      bullets.push("Age preferences overlap well.");
    }
  }

  const maxDistance = typeof user?.distanceKm === "number" ? user.distanceKm : null;
  if (maxDistance != null) {
    bullets.push(`Distance preference is aligned to your local radius (${maxDistance} km).`);
  }

  const potentialDealbreakerClash = userDealbreakers.some((item) =>
    matchDealbreakers.some((other) => other.toLowerCase() === item.toLowerCase()),
  );
  if (!potentialDealbreakerClash && (userDealbreakers.length || matchDealbreakers.length)) {
    bullets.push("No explicit deal-breaker mismatch surfaced from saved preferences.");
  }

  const fallback = [
    "Intent, logistics, and profile signals suggest a workable fit to start a conversation.",
    "This is a promising early match signal, not a final determination.",
    "Use one specific opener and see how the response quality feels.",
  ];
  return dedupe([...bullets, ...fallback]).slice(0, 4);
}

export function buildConvoStarters(request: StarterRequest): string[] {
  const matchName = request.matchName.trim() || "there";
  const interests = compactList(request.interests);
  const values = compactList(request.values);
  const starters: string[] = [];

  if (interests.length) {
    const interest = interests[0];
    starters.push(formatQuestion(`${matchName}, what do you enjoy most about ${interest}`));
  }

  if (values.length) {
    const value = values[0];
    starters.push(formatQuestion(`You mentioned ${value}—what does that look like for you in dating`));
  }

  if (request.lastMessage?.trim().length) {
    starters.push(formatQuestion("Love that. What would feel easiest for you this week"));
  }

  starters.push(formatQuestion("Opening move: what does your ideal Sunday look like"));
  starters.push(formatQuestion("If we planned something simple this week, what sounds fun to you"));
  starters.push(formatQuestion(`What kind of conversation helps you feel most comfortable early on, ${matchName}`));

  return dedupe(starters).slice(0, 6);
}

function goalLead(goal: DraftGoal, name: string, interest: string): string {
  switch (goal) {
    case "follow_up":
      return `Hey ${name} — circling back on ${interest}.`;
    case "ask_them_out":
      return `Hey ${name}, I’d love to meet in person soon.`;
    case "make_plan":
      return `Hey ${name}, want to lock in a simple plan?`;
    case "reschedule":
      return `Hey ${name}, quick update on timing.`;
    case "start":
    default:
      return `Hey ${name}, great to connect here.`;
  }
}

function toneLine(tone: DraftTone, interest: string): string {
  switch (tone) {
    case "playful":
      return `I’m into ${interest} too, so I had to say hi.`;
    case "direct":
      return `I like clear communication, and your profile stood out to me.`;
    case "warm":
    default:
      return `Your profile gave thoughtful and grounded energy.`;
  }
}

function goalQuestion(goal: DraftGoal, interest: string): string {
  switch (goal) {
    case "follow_up":
      return `Would this week or next week be better for you to continue this conversation around ${interest}`;
    case "ask_them_out":
      return "Would you be open to a low-key coffee or walk this week";
    case "make_plan":
      return "Do Tuesday or Thursday evening work better for you";
    case "reschedule":
      return "Would another day this week work better for you";
    case "start":
    default:
      return `What part of ${interest} do you enjoy most lately`;
  }
}

function trimByLength(value: string, length: DraftLength): string {
  if (length === "medium") {
    return value;
  }
  const parts = value.split(" ");
  if (parts.length <= 22) {
    return value;
  }
  return `${parts.slice(0, 22).join(" ")}…`;
}

export function buildDraftOptions(request: DraftRequest): string[] {
  const seed = request.seed ?? 0;
  const matchName = request.matchName.trim() || "there";
  const interest = request.interest?.trim() || "your profile";
  const userIntent = request.userIntent?.trim();
  const lead = goalLead(request.goal, matchName, interest);
  const tone = toneLine(request.tone, interest);
  const question = goalQuestion(request.goal, interest);

  const variants = [
    `${lead} ${tone}${request.includeQuestion ? ` ${formatQuestion(question)}` : ""}`,
    `${lead} ${userIntent?.length ? `${userIntent}. ` : ""}${
      request.goal === "make_plan" ? "I can keep this simple and easy." : "I’d like to keep this easy and genuine."
    }${request.includeQuestion ? ` ${formatQuestion(question)}` : ""}`,
    `${lead} ${
      request.tone === "direct"
        ? "If this feels aligned, I’m open to taking the next step."
        : "I’m looking for a conversation that feels natural and intentional."
    }${request.includeQuestion ? ` ${formatQuestion(question)}` : ""}`,
  ].map((value) => trimByLength(value.trim(), request.length));

  const offset = ((seed % variants.length) + variants.length) % variants.length;
  return variants.map((_value, index) => variants[(index + offset) % variants.length]);
}

export function buildSuggestedNextMessage(request: {
  matchName: string;
  interests?: string[] | null;
  values?: string[] | null;
  lastMessage?: string | null;
}): string {
  return buildConvoStarters(request)[0] ?? `Hey ${request.matchName}, what are you excited about this week?`;
}

export function buildConversationPromptAnswers(context: PromptAnswerContext): {
  weekend: string;
  firstDate: string;
  greenFlags: string;
} {
  const interests = compactList(context.interests);
  const values = compactList(context.values);
  const dealbreakers = compactList(context.dealbreakers);
  const topInterest = firstOrFallback(interests, "trying something new");
  const secondInterest = interests[1] ?? "a low-key hang";
  const topValue = firstOrFallback(values, "kindness");
  const secondValue = values[1] ?? "follow-through";
  const positiveFlag = friendlyDealbreaker(dealbreakers[0] ?? "");

  return {
    weekend: `A perfect weekend is a mix of ${topInterest}, good food, and a little space for ${secondInterest}. Bonus points for easy conversation and shared laughter.`,
    firstDate: `I enjoy a first date where we can actually talk—coffee, a walk, or one fun activity—then decide if there’s a natural second step.`,
    greenFlags: `Green flags for me are ${topValue}, ${secondValue}, and ${positiveFlag}. I’m drawn to people who communicate clearly and stay curious.`,
  };
}

export function buildProfileFieldVariants(params: {
  target: "headline" | "lookingFor" | "bio";
  context: PromptAnswerContext;
}): ProfileFieldVariant[] {
  const interests = compactList(params.context.interests);
  const values = compactList(params.context.values);
  const topInterest = firstOrFallback(interests, "quality time");
  const topValue = firstOrFallback(values, "kind communication");

  if (params.target === "headline") {
    return [
      { tone: "warm", text: `Intentional, upbeat, and happiest with ${topInterest}.` },
      { tone: "playful", text: `Big fan of ${topInterest} and people who mean what they say.` },
      { tone: "direct", text: `Looking for consistency, chemistry, and ${topValue}.` },
    ];
  }

  if (params.target === "lookingFor") {
    return [
      { tone: "warm", text: `A grounded partner who values ${topValue} and shared effort.` },
      { tone: "playful", text: `Someone kind, communicative, and down for ${topInterest}.` },
      { tone: "direct", text: `Long-term potential with clear communication and reliability.` },
    ];
  }

  return [
    {
      tone: "warm",
      text: `I’m happiest when dating feels intentional and easy. I value ${topValue}, love ${topInterest}, and appreciate people who follow through.`,
    },
    {
      tone: "playful",
      text: `I bring good energy, clear communication, and curiosity. If you’re into ${topInterest} and real effort, we’ll probably click.`,
    },
    {
      tone: "direct",
      text: `I’m looking for a real connection built on ${topValue}, consistency, and honest communication.`,
    },
  ];
}
