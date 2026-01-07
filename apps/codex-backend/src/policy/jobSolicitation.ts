export type JobSolicitationResult = {
  flagged: boolean;
  score: number;
  reasons: string[];
  matchedPhrases: string[];
};

type Pattern = {
  id: string;
  phrase: string;
  regex: RegExp;
  weight: number;
};

const ASK_INTENT_PATTERNS: RegExp[] = [
  /\b(can|could|would|will)\s+(you|u)\b/,
  /\bhelp me\b/,
  /\bconnect me\b/,
  /\bintro me\b/,
  /\bintroduce me\b/,
  /\bput me in touch\b/,
  /\brefer me\b/,
  /\breferral\b/,
  /\bhook me up\b/,
  /\bget me\b/
];

const STRONG_PATTERNS: Pattern[] = [
  {
    id: "ASK_HIRING",
    phrase: "are you hiring",
    regex: /\b(are|is)\s+(you|u|yall|ya|your (?:company|team)|the company|anyone)\s+hiring\b/,
    weight: 80
  },
  {
    id: "ASK_REFERRAL",
    phrase: "referral request",
    regex: /\b(can|could|would|will)\s+(you|u)\s+(refer|give)\s+me\s+(a\s+)?referral\b/,
    weight: 90
  },
  {
    id: "ASK_REFERRAL_SHORT",
    phrase: "refer me",
    regex: /\brefer me\b/,
    weight: 85
  },
  {
    id: "ASK_RECRUITER_INTRO",
    phrase: "intro to recruiter",
    regex:
      /\b(introduce|intro|connect|put)\s+me\s+(in\s+touch|to)\s+(a\s+)?(recruiter|recruiting|hiring manager|talent acquisition)\b/,
    weight: 85
  },
  {
    id: "ASK_OPEN_ROLES",
    phrase: "open roles",
    regex: /\b(do you have|any|are there)\s+(any\s+)?(open roles?|open positions?|job openings?)\b/,
    weight: 75
  },
  {
    id: "LINKEDIN_CONNECT",
    phrase: "connect on linkedin",
    regex: /\b(connect|link)\s+(on\s+)?linkedin\b/,
    weight: 75
  },
  {
    id: "LOOKING_FOR_REFERRAL",
    phrase: "need a referral",
    regex: /\b(need|looking for|seeking)\s+(a\s+)?referral\b/,
    weight: 70
  }
];

const MODERATE_PATTERNS: Pattern[] = [
  {
    id: "MENTION_RECRUITER",
    phrase: "recruiter",
    regex: /\b(recruiter|recruiting|hiring manager|talent acquisition)\b/,
    weight: 40
  },
  {
    id: "MENTION_RESUME",
    phrase: "resume",
    regex: /\b(resume|cv|curriculum vitae)\b/,
    weight: 45
  },
  {
    id: "MENTION_APPLICATION",
    phrase: "application",
    regex: /\b(application|applied|interview)\b/,
    weight: 40
  },
  {
    id: "MENTION_OPEN_ROLES",
    phrase: "open positions",
    regex: /\b(open roles?|open positions?|job openings?)\b/,
    weight: 45
  },
  {
    id: "MENTION_REFERRAL",
    phrase: "referral",
    regex: /\b(referral|referrer)\b/,
    weight: 50
  },
  {
    id: "MENTION_APPLY",
    phrase: "apply here",
    regex: /\b(apply here|job posting|job opportunity)\b/,
    weight: 40
  },
  {
    id: "MENTION_LINKEDIN",
    phrase: "linkedin",
    regex: /\blinked\s*in\b/,
    weight: 35
  }
];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasAskIntent(text: string): boolean {
  return ASK_INTENT_PATTERNS.some((pattern) => pattern.test(text));
}

function applyPatterns(
  text: string,
  patterns: Pattern[],
  reasons: string[],
  matchedPhrases: string[]
): { score: number; matched: boolean } {
  let score = 0;
  let matched = false;
  for (const pattern of patterns) {
    if (pattern.regex.test(text)) {
      matched = true;
      score += pattern.weight;
      reasons.push(pattern.id);
      matchedPhrases.push(pattern.phrase);
    }
  }
  return { score, matched };
}

export function detectJobSolicitation(text: string): JobSolicitationResult {
  const normalized = normalize(text ?? '');
  if (!normalized) {
    return { flagged: false, score: 0, reasons: [], matchedPhrases: [] };
  }

  const reasons: string[] = [];
  const matchedPhrases: string[] = [];
  let score = 0;

  const strong = applyPatterns(normalized, STRONG_PATTERNS, reasons, matchedPhrases);
  score += strong.score;

  const askIntent = hasAskIntent(normalized);
  const moderate = askIntent
    ? applyPatterns(normalized, MODERATE_PATTERNS, reasons, matchedPhrases)
    : { score: 0, matched: false };
  score += moderate.score;

  const threshold = 60;
  const flagged = strong.matched || (askIntent && moderate.matched) || score >= threshold;

  return {
    flagged,
    score: Math.max(0, Math.min(100, score)),
    reasons,
    matchedPhrases
  };
}
