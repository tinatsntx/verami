# Agent Loop Guardrails

This doc explains how to move work from Signal to Shipped and how to generate a Codex sprint prompt with guardrails.

## Flow (Signal -> Candidate -> Sprint -> Shipped)
Tier 1: Signal
- Raw input: Pulse links, user quotes, bug reports, logs, requestId.

Tier 2: Candidate
- Deduped and scoped.
- Decision: DO, LATER, or DONT.
- Stored as a ticket in `ops/tickets/`.

Tier 3: Sprint
- Codex-ready prompt with acceptance criteria and tests.
- Includes scope boundaries and rollout notes.
- Generated in `ops/sprints/`.

Tier 4: Shipped
- PR merged.
- Rollout notes + metrics tracked.
- Post-ship verification complete.

## Ticket format (Tier 2)
Store a ticket as `ops/tickets/<id>.md` or `ops/tickets/<id>.yml`.
Supported fields:
- Problem
- Goal
- Scope
- Out of scope
- Constraints
- Dependencies
- Acceptance Criteria
- Test Plan

Markdown tickets can use YAML frontmatter plus sections with headings. YAML tickets should use the field names above.

## Generate sprint prompt (Tier 3)
```
tsx scripts/generateCodexSprint.ts <ticket-id-or-path>
```
Outputs:
- Prints the sprint prompt to stdout
- Writes `ops/sprints/<id>.md`

Optional:
```
tsx scripts/generateCodexSprint.ts <ticket-id-or-path> --out ops/sprints/<id>-custom.md
```

## Guardrails (always include)
- Confirm canonical backend route surface and owning service (avoid split-brain edits).
- Confirm if a migration is required and where it lives.
- Confirm existing test coverage and where to add tests.
- PR must include tests + rollout notes.
- No secrets in logs; include requestId in errors/logs.
- If new env vars are introduced, update `.env.example`.

## Pitfalls and how to detect them
- Split-brain backend edits: search for the endpoint first; if it exists in multiple services, pick the canonical owner.
- Missing migrations: check if `apps/backend/prisma/schema.prisma` changed without a new migration.
- No tests: verify where tests live and add or update them.
- Secrets in logs: log identifiers only; never log raw tokens or PII.

## Codex pre-code checklist
- Locate canonical API surface and owning service.
- Confirm existing models, flags, and env vars.
- Decide if a migration is required.
- Identify test entry points and add coverage.
- Write rollout notes (flags, migrations, smoke tests, monitoring).

## Preflight helper (optional)
```
tsx scripts/preflight.ts --endpoint /v1/example
```
Checks:
- Env var presence (names only)
- Prisma schema change without migration (hint)
- Endpoint string duplication across services (quick scan)
