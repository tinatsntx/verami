# Pulse Triage

Use this doc to turn raw signals into clear, actionable candidates.

## Tier 1: Signal capture
Paste raw inputs in this format:

```
- source: Pulse
  link: <url>
  summary: <1-2 sentences>
  quote: "<user quote>"
  requestId: <id or n/a>
  date: YYYY-MM-DD
```

If you have multiple links, keep one block per link. If you have a bug report, include repro notes.

## Tier 2: Candidate output
After dedupe, create a short list with a decision:

```
- title: <short name>
  decision: DO | LATER | DONT
  rationale: <why now or why not>
  scope: <what is included>
  impact: <pilot impact, user segment>
  links: [<source1>, <source2>]
```

Create GitHub issues using the templates once a candidate is marked DO.

## Triage checklist
- already exists? where?
- pilot impact?
- security or compliance risk?
- effort vs leverage?

## Output expectations
- A deduped candidate list with decisions.
- A short rationale for each decision.
- Links back to the original signals.
