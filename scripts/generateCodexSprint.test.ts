import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generateSprintPrompt, loadTicketFromFile } from "./generateCodexSprint";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tickets = [
  path.join(rootDir, "ops", "tickets", "sample-chat-gate.md"),
  path.join(rootDir, "ops", "tickets", "sample-pipeline-logs.yml")
];

const requiredSections = [
  "FIRST STEP",
  "SCOPE",
  "TEST PLAN",
  "ACCEPTANCE CRITERIA",
  "ROLLOUT NOTES"
];

for (const ticketPath of tickets) {
  const ticket = loadTicketFromFile(ticketPath);
  const prompt = generateSprintPrompt(ticket);
  assert.ok(prompt.startsWith("SPRINT:"), "prompt should start with SPRINT");
  for (const section of requiredSections) {
    assert.ok(prompt.includes(section), `missing section: ${section}`);
  }
}

console.log("generateCodexSprint tests: ok");
