import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";

type Ticket = {
  id: string;
  title: string;
  problem: string;
  goal: string;
  scope: string[];
  outOfScope: string[];
  constraints: string[];
  dependencies: string[];
  acceptanceCriteria: string[];
  testPlan: string[];
};

type TicketInputValue = string | string[];
type TicketInput = Record<string, TicketInputValue>;

const REQUIRED_FIELDS: Array<keyof Ticket> = [
  "problem",
  "goal",
  "scope",
  "acceptanceCriteria",
  "testPlan"
];

function normalizeKey(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function trimQuotes(value: string): string {
  const trimmed = value.trim();
  if ((trimmed.startsWith("\"") && trimmed.endsWith("\"")) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function normalizeText(value: string): string {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join(" ");
}

function toList(value: TicketInputValue | undefined): string[] {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.map((item) => normalizeText(String(item))).filter((item) => item.length > 0);
  }
  const normalized = normalizeText(value);
  if (!normalized) return [];
  return [normalized];
}

function parseYamlSimple(text: string): TicketInput {
  const output: TicketInput = {};
  const lines = text.split(/\r?\n/);
  let idx = 0;

  while (idx < lines.length) {
    const line = lines[idx];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      idx += 1;
      continue;
    }

    const match = /^([A-Za-z0-9 _-]+):\s*(.*)$/.exec(line);
    if (!match) {
      idx += 1;
      continue;
    }

    const key = normalizeKey(match[1]);
    const valuePart = match[2]?.trim() ?? "";

    if (valuePart === "|" || valuePart === ">") {
      const blockLines: string[] = [];
      idx += 1;
      while (idx < lines.length) {
        const nextLine = lines[idx];
        if (!nextLine.startsWith(" ") && !nextLine.startsWith("\t")) {
          break;
        }
        blockLines.push(nextLine.trimEnd());
        idx += 1;
      }
      const joined = valuePart === ">" ? normalizeText(blockLines.join("\n")) : blockLines.join("\n").trim();
      output[key] = joined;
      continue;
    }

    if (!valuePart) {
      const list: string[] = [];
      idx += 1;
      while (idx < lines.length) {
        const nextLine = lines[idx];
        if (!nextLine.startsWith(" ") && !nextLine.startsWith("\t")) {
          break;
        }
        const listItem = nextLine.trim();
        if (listItem.startsWith("- ")) {
          list.push(trimQuotes(listItem.slice(2).trim()));
        }
        idx += 1;
      }
      output[key] = list;
      continue;
    }

    output[key] = trimQuotes(valuePart);
    idx += 1;
  }

  return output;
}

function splitFrontmatter(content: string): { frontmatter: string | null; body: string } {
  if (!content.startsWith("---")) {
    return { frontmatter: null, body: content };
  }
  const parts = content.split(/\r?\n/);
  let idx = 1;
  const frontmatterLines: string[] = [];
  while (idx < parts.length) {
    const line = parts[idx];
    if (line.trim() === "---") {
      const body = parts.slice(idx + 1).join("\n");
      return { frontmatter: frontmatterLines.join("\n"), body };
    }
    frontmatterLines.push(line);
    idx += 1;
  }
  return { frontmatter: null, body: content };
}

function parseMarkdownSections(body: string): { title?: string; sections: TicketInput } {
  const lines = body.split(/\r?\n/);
  const sections: TicketInput = {};
  let currentKey: string | null = null;
  let buffer: string[] = [];
  let title: string | undefined;

  const flush = () => {
    if (!currentKey) return;
    const value = buffer.join("\n").trim();
    if (!value) return;
    const normalizedKey = normalizeKey(currentKey);
    sections[normalizedKey] = value;
  };

  for (const line of lines) {
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line.trim());
    if (headingMatch) {
      flush();
      buffer = [];
      const headingText = headingMatch[2].trim();
      if (!title && headingMatch[1] === "#") {
        title = headingText;
        currentKey = null;
        continue;
      }
      currentKey = headingText;
      continue;
    }
    if (currentKey) {
      buffer.push(line);
    }
  }
  flush();

  return { title, sections };
}

function coerceTicketInput(data: TicketInput, key: string): TicketInputValue | undefined {
  const normalized = normalizeKey(key);
  return data[normalized];
}

export function loadTicketFromFile(filePath: string): Ticket {
  const content = fs.readFileSync(filePath, "utf8");
  const ext = path.extname(filePath).toLowerCase();
  let raw: TicketInput = {};
  let title: string | undefined;

  if (ext === ".yml" || ext === ".yaml") {
    raw = parseYamlSimple(content);
  } else {
    const { frontmatter, body } = splitFrontmatter(content);
    if (frontmatter) {
      raw = parseYamlSimple(frontmatter);
    }
    const parsed = parseMarkdownSections(body);
    title = parsed.title;
    raw = { ...parsed.sections, ...raw };
  }

  const id = path.basename(filePath, ext);
  const normalizedTitle = (coerceTicketInput(raw, "title") as string | undefined) || title || id;
  const problem = (coerceTicketInput(raw, "problem") as string | undefined) ?? "";
  const goal = (coerceTicketInput(raw, "goal") as string | undefined) ?? "";

  const scope = toList(coerceTicketInput(raw, "scope"));
  const outOfScope = toList(coerceTicketInput(raw, "out_of_scope"));
  const constraints = toList(coerceTicketInput(raw, "constraints"));
  const dependencies = toList(coerceTicketInput(raw, "dependencies"));
  const acceptanceCriteria = toList(coerceTicketInput(raw, "acceptance_criteria"));
  const testPlan = toList(coerceTicketInput(raw, "test_plan"));

  return {
    id,
    title: normalizeText(normalizedTitle),
    problem: normalizeText(problem),
    goal: normalizeText(goal),
    scope,
    outOfScope,
    constraints,
    dependencies,
    acceptanceCriteria,
    testPlan
  };
}

export function generateSprintPrompt(ticket: Ticket): string {
  const lines: string[] = [];
  const pushList = (items: string[], fallback: string) => {
    if (!items.length) {
      lines.push(`- ${fallback}`);
      return;
    }
    for (const item of items) {
      lines.push(`- ${item}`);
    }
  };

  lines.push(`SPRINT: ${ticket.title}`);
  lines.push("");
  lines.push("GOAL");
  lines.push(ticket.goal || "TBD");
  lines.push("");
  lines.push("SCOPE");
  lines.push("In scope:");
  pushList(ticket.scope, "TBD");
  lines.push("Out of scope:");
  pushList(ticket.outOfScope, "TBD");
  lines.push("Constraints:");
  pushList(ticket.constraints, "None noted");
  lines.push("Dependencies:");
  pushList(ticket.dependencies, "None noted");
  lines.push("");
  lines.push("FIRST STEP (Codex must do this before coding)");
  lines.push("1) Confirm canonical backend route surface and owning service (avoid split-brain edits).");
  lines.push("2) Confirm whether a migration or schema change is required and where it lives.");
  lines.push("3) Confirm existing test coverage and where to add tests.");
  lines.push("");
  lines.push("GUARDRAILS");
  lines.push("- PR must include tests + rollout notes.");
  lines.push("- No secrets in logs; include requestId in errors/logs.");
  lines.push("- If new env vars are introduced, update `.env.example`.");
  lines.push("");
  lines.push("TASKS");
  lines.push("- Derive tasks from scope, constraints, and acceptance criteria.");
  lines.push("");
  lines.push("TEST PLAN");
  pushList(ticket.testPlan, "TBD");
  lines.push("");
  lines.push("ACCEPTANCE CRITERIA");
  pushList(ticket.acceptanceCriteria, "TBD");
  lines.push("");
  lines.push("ROLLOUT NOTES");
  lines.push("- Flags:");
  lines.push("- Migrations:");
  lines.push("- Smoke tests:");
  lines.push("- Monitoring:");
  lines.push("");
  lines.push("PROBLEM");
  lines.push(ticket.problem || "TBD");

  return lines.join("\n");
}

export function resolveTicketPath(input: string): string {
  const direct = path.resolve(process.cwd(), input);
  if (fs.existsSync(direct)) {
    return direct;
  }

  const root = path.resolve(process.cwd(), "ops", "tickets");
  const candidates = [".md", ".yml", ".yaml"].map((ext) => path.join(root, `${input}${ext}`));
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(`Ticket not found: ${input}`);
}

function warnMissingFields(ticket: Ticket) {
  const missing = REQUIRED_FIELDS.filter((field) => {
    const value = ticket[field];
    if (Array.isArray(value)) return value.length === 0;
    return !value;
  });
  if (!missing.length) return;
  console.warn(`[generateCodexSprint] Missing fields: ${missing.join(", ")}`);
}

function run() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
    console.log("Usage: tsx scripts/generateCodexSprint.ts <ticket-id-or-path> [--out <path>]");
    process.exit(0);
  }

  const input = args[0];
  const outIndex = args.indexOf("--out");
  let outOverride: string | null = null;
  if (outIndex >= 0) {
    const outValue = args[outIndex + 1];
    if (!outValue) {
      throw new Error("Missing value for --out");
    }
    outOverride = outValue;
  }

  const ticketPath = resolveTicketPath(input);
  const ticket = loadTicketFromFile(ticketPath);
  warnMissingFields(ticket);

  const prompt = generateSprintPrompt(ticket);
  const sprintDir = path.resolve(process.cwd(), "ops", "sprints");
  const outputPath = outOverride
    ? path.resolve(process.cwd(), outOverride)
    : path.join(sprintDir, `${ticket.id}.md`);

  if (!fs.existsSync(sprintDir)) {
    fs.mkdirSync(sprintDir, { recursive: true });
  }

  fs.writeFileSync(outputPath, prompt, "utf8");
  console.log(prompt);
  console.error(`[generateCodexSprint] Wrote ${path.relative(process.cwd(), outputPath)}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    run();
  } catch (error) {
    console.error(`[generateCodexSprint] ${(error as Error).message}`);
    process.exit(1);
  }
}
