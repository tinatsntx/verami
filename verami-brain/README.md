# Verami Brain

Thread → Task → Implementation pipeline for Verami.

This system is built to stop feature ideas from getting lost across chats/docs and convert them into trackable implementation work.

## What this does

1. **Ingest threads** from `verami-brain/threads/inbox`
2. **Extract implementation tasks** (LLM if `OPENAI_API_KEY` is set; heuristic fallback if not)
3. **Audit repo gap** against extracted tasks
4. **Create GitHub issues** (if GitHub token/repo env vars are set)
5. **Generate reports**:
   - `verami-brain/reports/implementation-status.md`
   - `verami-brain/reports/roadmap.md`

## Folder layout

- `threads/inbox/` — drop new thread captures here
- `threads/processed/` — files moved here after processing
- `tasks/tasks.json` — canonical task list
- `tasks/implementation_status.json` — task list + audit metadata
- `reports/` — generated status + roadmap outputs
- `scripts/` — automation scripts

## Quick start

From repo root:

```bash
cd verami-brain
npm run thread-sync
```

or step-by-step:

```bash
npm run extract
npm run audit
npm run issues
npm run roadmap
npm run cto-memo
```

## Phase 2 enhancements (implemented)

- **Auto area labels on GitHub issues** via `create_issues.js`:
  - `area:matching`, `area:payments`, `area:ux`, `area:growth`, `area:security`
- **Priority labels**:
  - `priority:high`, `priority:medium`, `priority:low`
- **Weekly CTO memo** generator:
  - `npm run cto-memo`
  - outputs `verami-brain/reports/cto-weekly-memo.md`

## Required/optional env vars

### Optional for better extraction

- `OPENAI_API_KEY`
- `VERAMI_BRAIN_MODEL` (default: `gpt-5-mini`)

### Optional for GitHub issue creation

- `GITHUB_TOKEN`
- `GITHUB_OWNER`
- `GITHUB_REPO`

(or `GITHUB_REPOSITORY=owner/repo`)

## Thread capture (manual, reliable)

### Fastest method

1. Create a markdown file in `threads/inbox/`
2. Paste important chat thread text
3. Run `npm run thread-sync`

### Suggested file name

`2026-03-03-camera-roll-chemistry.md`

## Bookmarklet ("Send to Verami Brain")

Create a bookmark with this URL:

```javascript
javascript:(()=>{const t=document.body.innerText.slice(0,150000);const b=new Blob([`# Verami Brain Thread Capture\n\nDate: ${new Date().toISOString()}\nSource: ChatGPT\n\n## Raw conversation\n\n${t}`],{type:'text/plain'});const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=`verami-thread-${Date.now()}.md`;a.click();})();
```

Then move downloaded file into `threads/inbox/` and run `npm run thread-sync`.

## What to automate next (recommended)

1. **Weekly cron** for `npm run thread-sync` (Mon 3:00 AM)
2. **Idea Radar** ingestion sources (Reddit/X/competitor updates) to `threads/inbox/`
3. **Liquidity Engine board** (Texas coverage metrics + city-cluster capacity planner)
4. **Codex implementation loop** for issues with label `verami-brain`

## Safety

- This pipeline only creates issues and reports by default.
- Keep merge/deploy approvals human-controlled.
- Validate generated issues before implementation.
