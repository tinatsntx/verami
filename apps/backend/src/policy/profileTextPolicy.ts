export type ProfileTextPolicyViolation = {
  code: "PROFILE_TEXT_POLICY_VIOLATION";
  message: string;
  details: {
    rule: "NO_LINKEDIN" | "NO_JOB_SOLICITATION_LANGUAGE";
    matches: string[];
  };
};

export type ProfileTextPolicyResult = { ok: true } | { ok: false; violation: ProfileTextPolicyViolation };

type Pattern = { label: string; regex: RegExp };

const LINKEDIN_PATTERNS: Pattern[] = [
  { label: "linkedin.com", regex: /\blinkedin\.com\b/ },
  { label: "linkedin", regex: /\blinked\s*in\b/ }
];

const JOB_SOLICITATION_PATTERNS: Pattern[] = [
  { label: "resume", regex: /\bresume\b/ },
  { label: "cv", regex: /\bcv\b/ },
  { label: "referral", regex: /\breferral\b/ },
  { label: "recruiter", regex: /\brecruiter\b/ },
  { label: "hiring manager", regex: /\bhiring manager\b/ },
  { label: "open roles", regex: /\bopen roles?\b/ },
  { label: "open positions", regex: /\bopen positions?\b/ },
  { label: "apply here", regex: /\bapply here\b/ },
  { label: "job opening", regex: /\bjob openings?\b/ },
  { label: "job posting", regex: /\bjob posting\b/ }
];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function findMatches(text: string, patterns: Pattern[]): string[] {
  const matches: string[] = [];
  for (const pattern of patterns) {
    if (pattern.regex.test(text)) {
      matches.push(pattern.label);
    }
  }
  return matches;
}

export function validateProfileText(text: string): ProfileTextPolicyResult {
  const normalized = normalize(text ?? "");
  if (!normalized) {
    return { ok: true };
  }

  const linkedinMatches = findMatches(normalized, LINKEDIN_PATTERNS);
  if (linkedinMatches.length) {
    return {
      ok: false,
      violation: {
        code: "PROFILE_TEXT_POLICY_VIOLATION",
        message: "LinkedIn links are not allowed in profile text.",
        details: {
          rule: "NO_LINKEDIN",
          matches: linkedinMatches
        }
      }
    };
  }

  const jobMatches = findMatches(normalized, JOB_SOLICITATION_PATTERNS);
  if (jobMatches.length) {
    return {
      ok: false,
      violation: {
        code: "PROFILE_TEXT_POLICY_VIOLATION",
        message: "Job solicitation language is not allowed in profile text.",
        details: {
          rule: "NO_JOB_SOLICITATION_LANGUAGE",
          matches: jobMatches
        }
      }
    };
  }

  return { ok: true };
}

export function isProfileTextPolicyViolation(
  result: ProfileTextPolicyResult
): result is { ok: false; violation: ProfileTextPolicyViolation } {
  return result.ok === false;
}
