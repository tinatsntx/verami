import { detectJobSolicitation } from "./jobSolicitation";

export type SolicitationMessage = {
  text: string;
  createdAt: Date;
};

export type SolicitationScoreInput = {
  bio?: string | null;
  outboundDomains?: string[];
  messages?: SolicitationMessage[];
};

export type SolicitationScore = {
  score: number;
  reasons: string[];
  matchedDomains: string[];
};

export const SOLICITATION_WARN_THRESHOLD = 0.4;
export const SOLICITATION_THROTTLE_THRESHOLD = 0.7;

type Pattern = {
  id: string;
  regex: RegExp;
  weight: number;
};

const LINK_FARM_DOMAINS = new Set([
  "linktr.ee",
  "linktree.com",
  "lnk.bio",
  "beacons.ai",
  "bio.site",
  "linkin.bio",
  "taplink.cc",
  "carrd.co",
  "flowpage.com",
  "milkshake.app"
]);

const SCHEDULING_DOMAINS = new Set([
  "calendly.com",
  "cal.com",
  "tidycal.com",
  "youcanbook.me",
  "hubspot.com"
]);

const SHORTENER_DOMAINS = new Set([
  "bit.ly",
  "t.co",
  "tinyurl.com",
  "ow.ly",
  "rebrand.ly",
  "shorturl.at",
  "goo.gl"
]);

const CALL_TO_ACTION_PATTERNS: Pattern[] = [
  {
    id: "call_to_action",
    regex: /\b(book|schedule|set up|set)\s+(a\s+)?(call|chat|meeting)\b/,
    weight: 0.45
  },
  {
    id: "call_to_action",
    regex: /\b(hop|jump)\s+on\s+(a\s+)?(call|zoom|meet)\b/,
    weight: 0.45
  }
];

const NETWORKING_PATTERNS: Pattern[] = [
  {
    id: "networking_language",
    regex: /\bnetwork(ing)?\b/,
    weight: 0.25
  },
  {
    id: "networking_language",
    regex: /\b(connect|connection)\b.*\b(business|startup|investor|collab|sales)\b/,
    weight: 0.25
  },
  {
    id: "collab_language",
    regex: /\b(collab|collaboration|collaborate)\b/,
    weight: 0.25
  },
  {
    id: "business_partner_language",
    regex: /\b(business\s+partner|partner\s+with|cofounder|co-founder)\b/,
    weight: 0.3
  }
];

const SALES_PATTERNS: Pattern[] = [
  {
    id: "sales_language",
    regex: /\b(sales\s+call|sales\s+pitch|product\s+demo|demo\s+call)\b/,
    weight: 0.3
  },
  {
    id: "sales_language",
    regex: /\b(client\s+pipeline|lead\s+gen|lead\s+generation)\b/,
    weight: 0.3
  }
];

const INVESTMENT_PATTERNS: Pattern[] = [
  {
    id: "investment_language",
    regex: /\b(investor|investment|funding|seed\s+round|raise|pitch\s+deck)\b/,
    weight: 0.35
  },
  {
    id: "investment_language",
    regex: /\b(angel|venture\s+capital|vc)\b/,
    weight: 0.35
  }
];

const LINKEDIN_PATTERNS: Pattern[] = [
  {
    id: "linkedin_request",
    regex: /\b(connect|link)\s+(on\s+)?linkedin\b/,
    weight: 0.45
  },
  {
    id: "linkedin_request",
    regex: /\blinked\s*in\b/,
    weight: 0.35
  }
];

const JOB_BIO_PATTERNS: Pattern[] = [
  {
    id: "job_seeking_bio",
    regex: /\bopen\s+to\s+work\b/,
    weight: 0.35
  },
  {
    id: "job_seeking_bio",
    regex: /\b(seeking|looking\s+for)\s+(new\s+)?(role|job|position|opportunity)\b/,
    weight: 0.35
  },
  {
    id: "job_seeking_bio",
    regex: /\b(hire\s+me|resume|cv|portfolio)\b/,
    weight: 0.3
  },
  {
    id: "job_seeking_bio",
    regex: /\b(recruiter|recruiting|hiring\s+manager)\b/,
    weight: 0.35
  }
];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function addReason(reasonWeights: Map<string, number>, reason: string, weight: number) {
  const existing = reasonWeights.get(reason);
  if (!existing || weight > existing) {
    reasonWeights.set(reason, weight);
  }
}

function applyPatterns(text: string, patterns: Pattern[], reasonWeights: Map<string, number>) {
  for (const pattern of patterns) {
    if (pattern.regex.test(text)) {
      addReason(reasonWeights, pattern.id, pattern.weight);
    }
  }
}

function normalizeDomain(value: string): string | null {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;
  const withoutProtocol = trimmed.replace(/^https?:\/\//, "");
  const host = withoutProtocol.split(/[/?#]/)[0];
  return host.replace(/^www\./, "");
}

export function extractDomains(text: string): string[] {
  if (!text) return [];
  const matches = text.match(
    /\b((?:https?:\/\/)?(?:www\.)?[a-z0-9.-]+\.[a-z]{2,})(?:\/[^\s]*)?/gi
  );
  if (!matches) return [];
  const domains = new Set<string>();
  for (const match of matches) {
    if (match.includes("@")) continue;
    let host = match;
    if (!/^https?:\/\//i.test(match)) {
      host = `https://${match}`;
    }
    try {
      const url = new URL(host);
      const normalized = normalizeDomain(url.hostname);
      if (normalized) {
        domains.add(normalized);
      }
    } catch {
      const normalized = normalizeDomain(match);
      if (normalized) {
        domains.add(normalized);
      }
    }
  }
  return Array.from(domains);
}

function domainMatches(domains: string[], candidates: Set<string>): string[] {
  const matches = new Set<string>();
  for (const domain of domains) {
    for (const candidate of candidates) {
      if (domain === candidate || domain.endsWith(`.${candidate}`)) {
        matches.add(domain);
        break;
      }
    }
  }
  return Array.from(matches);
}

export function scoreSolicitation(input: SolicitationScoreInput): SolicitationScore {
  const reasonWeights = new Map<string, number>();
  const bioRaw = input.bio ?? "";
  const bioText = normalize(bioRaw);
  const messages = input.messages ?? [];
  const rawMessageText = messages.map((message) => message.text).join(" ");
  const messageText = normalize(rawMessageText);
  const outboundDomains = (input.outboundDomains ?? [])
    .map((domain) => normalizeDomain(domain))
    .filter(Boolean) as string[];

  const matchedLinkFarms = domainMatches(outboundDomains, LINK_FARM_DOMAINS);
  if (matchedLinkFarms.length) {
    addReason(reasonWeights, "link_farm_domain", 0.75);
  }

  const matchedScheduling = domainMatches(outboundDomains, SCHEDULING_DOMAINS);
  if (matchedScheduling.length) {
    addReason(reasonWeights, "scheduling_link", 0.6);
  }

  const matchedShorteners = domainMatches(outboundDomains, SHORTENER_DOMAINS);
  if (matchedShorteners.length) {
    addReason(reasonWeights, "short_link", 0.2);
  }

  if (outboundDomains.length >= 2) {
    addReason(reasonWeights, "multiple_links", 0.2);
  }

  if (bioText) {
    applyPatterns(bioText, JOB_BIO_PATTERNS, reasonWeights);
    applyPatterns(bioText, LINKEDIN_PATTERNS, reasonWeights);
    if (extractDomains(bioRaw).length) {
      addReason(reasonWeights, "link_in_bio", 0.2);
    }
  }

  if (messageText) {
    applyPatterns(messageText, CALL_TO_ACTION_PATTERNS, reasonWeights);
    applyPatterns(messageText, NETWORKING_PATTERNS, reasonWeights);
    applyPatterns(messageText, SALES_PATTERNS, reasonWeights);
    applyPatterns(messageText, INVESTMENT_PATTERNS, reasonWeights);
    applyPatterns(messageText, LINKEDIN_PATTERNS, reasonWeights);

    const jobDetection = detectJobSolicitation(rawMessageText);
    if (jobDetection.flagged) {
      const weighted = Math.min(0.6, (jobDetection.score / 100) * 0.6);
      addReason(reasonWeights, "job_solicitation_terms", weighted);
    }
  }

  if (messages.length >= 3) {
    const sorted = [...messages].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const burstSeconds = (sorted[sorted.length - 1].createdAt.getTime() - sorted[0].createdAt.getTime()) / 1000;
    if (burstSeconds <= 300) {
      addReason(reasonWeights, "rapid_pitch", 0.1);
    }
  }

  const earlyMessageDomains = outboundDomains.length;
  if (messages.length <= 2 && earlyMessageDomains > 0) {
    addReason(reasonWeights, "early_link", 0.2);
  }

  const score = Math.min(
    1,
    Array.from(reasonWeights.values()).reduce((acc, weight) => acc + weight, 0)
  );

  return {
    score,
    reasons: Array.from(reasonWeights.keys()),
    matchedDomains: Array.from(new Set([...matchedLinkFarms, ...matchedScheduling, ...matchedShorteners]))
  };
}
