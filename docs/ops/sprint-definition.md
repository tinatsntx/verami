# Sprint Definition and Four-Tier Flow

This doc defines how work moves from signal to shipped.

## Four-tier model
Tier 1: Signal
- Raw input: Pulse links, user quotes, bug reports, logs, requestId.

Tier 2: Candidate
- Deduped and scoped.
- Decision: DO, LATER, or DONT.
- Clear rationale and owner.

Tier 3: Sprint
- Codex-ready prompt with acceptance criteria and tests.
- Includes scope boundaries and rollout notes.

Tier 4: Shipped
- PR merged.
- Rollout notes + metrics tracked.
- Post-ship verification complete.

## Sprint prompt template (Tier 3)
```
SPRINT: <title>

GOAL
<what success looks like>

SCOPE
<in scope, out of scope>

TASKS
1) ...
2) ...

TESTS
- ...

ACCEPTANCE CRITERIA
- ...
```

## Definition of Done (DoD)
- Acceptance criteria are met and verified.
- Tests run and results captured.
- Docs or runbooks updated if needed.
- Rollout plan documented, including flags or migrations.
- Metrics or logs added when behavior changes.

## Acceptance criteria standards
- Clear user-visible behavior changes.
- Edge cases listed.
- Observability plan (logs, metrics, dashboards).
- Security or compliance impacts noted.
