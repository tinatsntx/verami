# Ship Log

## 2026-04-19

- Phase 3L added a shared plan-readiness and proposal-assist layer on top of the existing message, warm-intro, plan, and Date Stakes truth instead of inventing a scheduler: the new member-safe readiness model distinguishes not ready, warming up, light ask ready, specific proposal ready, re-engage first, plan already exists, and closed states from the live thread that already exists.
- Overview, matches, and messages now render one reusable “Plan readiness” card that explains why a conversation should stay in bridge mode, move into a light ask, tighten into one specific proposal, or step back into re-engagement first. The quick starts route into the existing concierge draft flow and never auto-send or imply hidden logistics state.
- Concierge operator tooling now uses the same readiness truth in the match dossier and guided-draft families, so proposal bridge, light ask, specific proposal, and plan-confirmation assists are grounded in the same shared model rather than a separate operator-only heuristic.
- Intentionally left out of scope for Phase 3L: autonomous scheduling, shared calendar booking, public reliability scoring, launch-governance work, or any inference that a proposal itself means a date is confirmed.

- Phase 3K added a shared conversation-momentum layer on top of the existing match, message, warm-intro, plan, and Date Stakes truth instead of inventing read receipts, typing signals, or another hidden scheduler: member-safe dashboard summaries now carry only the minimal sender/count/chat-open metadata needed to distinguish opener-ready, reply-needed, planning-ready, cooling, and re-engagement states.
- Overview, matches, and messages now render one reusable “Conversation momentum” card and matching triage chips so the same state labels travel across the member journey: opener ready, waiting on them, reply received, exchange building, momentum at risk, re-engagement ready, planning ready, quiet, or closed. The guidance stays assistive, routes into existing concierge draft help, and never auto-sends or claims hidden delivery knowledge.
- Concierge operator tooling now uses the same momentum vocabulary for actionability and guided-nudge draft families, replacing the older “warm handoff / first-message nudge / soft reopen” wording with opener, reply, momentum, and re-engagement assist states that line up with the member UI.
- Intentionally left out of scope for Phase 3K: autonomous messaging, fake read or typing indicators, public reliability scoring, scheduling/booking changes, launch-governance work, or any deterministic compatibility score.

- Phase 3J added a shared intro-resolution and opening-move layer on top of the existing warm-intro workflow instead of inventing another match state machine: member-safe dashboard payloads now carry a real `resolution` object for `intro_pending_response`, `intro_waiting_on_other_member`, `intro_help_requested`, `opener_ready`, `opener_sent_or_chat_started`, `intro_passed`, and `intro_closed`, derived from stored warm-intro responses plus real thread/chat activity.
- Overview, matches, and messages now surface one truthful “Introduction status” card that separates opener readiness from a live chat handoff, routes members into existing messages or concierge draft help, and keeps the older warm-intro response controls as private guidance rather than pretending the intro itself sent a message.
- Concierge operator tooling now uses the same resolution vocabulary for queue triage, draft-family recommendations, and audit history, including specific intro events for help requested, mutual interest, opener ready, and chat started after intro instead of a single generic response bucket.
- Intentionally left out of scope for Phase 3J: autonomous messaging, fake read/delivery guarantees, scheduling or booking behavior, launch-governance work, and any deterministic compatibility score.

- Phase 3I closed the warm-intro loop by capturing member-side intro responses as durable internal state rather than guessing from message activity: dashboard warm intro packets now carry viewer-safe lifecycle state, private response intent, and timestamps for viewed/responded without exposing any scoring keys or hidden traits.
- Members can now react to a live warm intro directly from overview, matches, and messages with four truthful private outcomes: interested, help me open, not now, or pass. Those responses update the existing warm intro state, can route into real chat or concierge drafting, and explicitly do not auto-message the other person.
- Admin concierge workspace now shows the same conversion truth in one place: queue rows, member dossier, match dossier, and the action timeline can all reflect whether a member still needs to respond, asked concierge for help, or otherwise closed the intro, with immutable `concierge_intro.viewed` and `concierge_intro.responded` audit events.
- Intentionally left out of scope for Phase 3I: autonomous outbound messaging, fake delivery/read guarantees, launch-governance work, scheduler/booking behavior, or any public reliability score.

- Phase 3H added a durable warm-intro and guided-nudge loop to the existing concierge workspace instead of creating another subsystem: operators can now save member-facing warm intro packets with audience and workflow state, preview the exact member-safe card, and keep private rationale separate from anything shown to members.
- Members now see that warm intro guidance directly in the shipped dashboard overview, matches, and messages flows, with the same neutral explanation structure each time: why this could work, one easy first topic, one grounded next step, and an optional safety reminder. The viewed signal is logged truthfully as an internal audit event only when the card is actually rendered; nothing here pretends a message was sent.
- Admin `/ops` now has dedicated warm-intro and guided-nudge controls layered into the concierge workspace, including packet creation, preview meta, manual workflow states like `copied` or `sent_via_existing_channel`, and timeline visibility through the existing action log rather than a separate analytics surface.
- Intentionally left out of scope for Phase 3H: auto-send behavior, fake delivery/read guarantees, launch-governance work, scheduler/booking changes, public reliability scoring, or any operator affordance that implies a nudge was delivered when it was only drafted.

- Phase 3G added a durable concierge queue-triage layer on top of the Phase 3F operator workspace: the admin payload now carries bucketed member and match queues (`needs_action`, `waiting_on_member`, `resolved`, `safety_review`), latest ownership/state, last-touch timestamps, and selected-target action history instead of a purely read-only dossier snapshot.
- Concierge actions are now first-class internal workflow records with assignment, status, reason tags, internal notes, optional assistive draft text, and immutable audit history, so operators can create or update follow-up threads without hiding the work inside ad hoc notes or ephemeral browser state.
- The ops UI now exposes queue bucket filters, target switching, assignment/status controls, an action editor, and a timeline card that reflects saved concierge action threads plus audit events for the selected member or match.
- Intentionally left out of scope for Phase 3G: launch-governance changes, fake scheduler/booking behavior, public reliability scores, autonomous outbound messaging, or any operator action that implies a message was sent when it was only drafted.

- Phase 3F turned the admin ops surface into a real concierge workspace instead of a release-only dashboard: operators can now open one read-only workspace payload that carries a member queue, match queue, member dossier, match dossier, and assistive draft context without stitching together disconnected member/admin screens.
- The new internal member dossier summarizes grounded operator truth already present in shipped systems, including verification and membership state, live conversation and planning counts, outcome-memory highlights, relationship profile summary, safety/reliability-adjacent flags, and a concise next-best-action list without inventing new risk labels or public scores.
- The new internal match dossier turns existing overlap, conversation, plan, Date Stakes, post-plan reflection, and report/moderation truth into human-readable operator guidance such as whether a match is warming up, ready for a plan prompt, needs confirmation, needs a soft re-open, or should pause for safety review.
- Concierge operators now also get assistive-only draft helpers for warm intros, first-message nudges, plan-confirmation follow-ups, post-plan reflections, soft reopen prompts, and safety/support check-ins; drafts are editable and copyable, and nothing in this slice auto-sends or invents hidden scheduling behavior.
- Intentionally left out of scope for Phase 3F: launch-governance changes, fake booking/scheduler state, public reliability or safety scores, realtime architecture changes, and any autonomous concierge messaging.

## 2026-04-18

- Phase 3B extended the shared match journey model beyond simple chat-open state into a truthful conversation-to-plan layer: warm conversations now distinguish between “chat just opened,” “waiting for a more meaningful exchange,” “ready for next-step planning,” “reply needed,” and “momentum cooling,” while still reusing only shipped match, message, verification, membership, and Date Stakes data.
- Match detail and live-message surfaces now share a reusable next-step planning card so members can see whether the correct move is keep talking, unblock verification or membership, open Date Stakes, or ask Concierge for planning help without dead-end copy or fake scheduling state.
- Dashboard overview now surfaces a premium “My next step” module that highlights the highest-priority action, one warm match, one reply-needing momentum, and active/pending Date Stakes status so opening `/dashboard` reads like a guided path toward a real date instead of a pile of unrelated widgets.
- Concierge now previews the later planning-assist use cases it supports in live match flows, including first-date ideas, timing prompts, momentum recovery, and moving a warm chat into a real plan, all framed as drafts and guidance rather than hidden automation.

- Phase 3A started the match-to-date actionability slice by adding a shared match journey model that turns existing match, message, verification, membership, and Date Stakes state into human-readable states such as `new_match`, `conversation_ready`, `planning_next_step`, `follow_up_needed`, and `stake_confirmed`.
- Match and dashboard surfaces now use that shared state so members can see why a match exists, what state it is in, whether Date Stakes are relevant yet, and what the best next move is without falling back to numeric compatibility framing or dead-end “planning” placeholders.
- Messages now includes an explicit “What happens next” module and a concierge planning handoff, while the browser coverage now checks that a warm match surfaces planning guidance and a match-scoped Date Stakes CTA in the live messages flow.
- This slice stayed intentionally out of launch-governance work and only added one small backend truthfulness change: dashboard match-profile payloads now include existing Date Stakes state so member surfaces can show real stake status instead of guessing.

- Phase F1 ended as the final truthful launch-execution stop state: `operator_blocked_no_repo_changes`. The locked candidate is still `5c81351df37e6f51501fe143b4e6e4f00786f646`, the authoritative dry-run is still [24566521976](https://github.com/tinatsntx/duet-concierge/actions/runs/24566521976), and no truthful managed live dispatch was authorized.
- I rechecked the final governance gate and the stop packet is unchanged: `pilot-live-signoff` still has `protection_rules=[]`, a fresh required-reviewer attempt still fails with GitHub `422`, repo and environment secret scopes are still empty, and there is still no owner-approved fallback governance artifact in repo evidence.

## 2026-04-17

- Phase L1 ended with the same truthful stop state: `operator_blocked_no_repo_changes`. The locked candidate is still `5c81351df37e6f51501fe143b4e6e4f00786f646`, the authoritative dry-run is still [24566521976](https://github.com/tinatsntx/duet-concierge/actions/runs/24566521976), and no truthful managed live dispatch was authorized.
- I rechecked the final live-dispatch prerequisites and the stop packet is unchanged: `pilot-live-signoff` still has `protection_rules=[]`, a fresh required-reviewer attempt still fails with GitHub `422`, repo and environment secret scopes are still empty, and there is still no owner-approved fallback governance record in repo evidence.

- Phase G2 ended with the same truthful stop state: `operator_blocked_no_repo_changes`. The locked candidate is still `5c81351df37e6f51501fe143b4e6e4f00786f646`, the authoritative dry-run is still [24566521976](https://github.com/tinatsntx/duet-concierge/actions/runs/24566521976), and no truthful managed live dispatch was authorized.
- I rechecked the owner-signoff and secret-provisioning path and the blockers are unchanged: `pilot-live-signoff` still has `protection_rules=[]`, a fresh required-reviewer attempt still fails with GitHub `422`, repo and environment secret scopes are still empty, and there is still no owner-approved fallback governance record in repo evidence.

- Phase G1 ended with the same truthful blocker state: `operator_blocked_no_repo_changes`. The locked candidate is still `5c81351df37e6f51501fe143b4e6e4f00786f646`, the authoritative dry-run is still [24566521976](https://github.com/tinatsntx/duet-concierge/actions/runs/24566521976), and no truthful managed live dispatch was authorized.
- I rechecked the protected-environment and fallback-governance paths and neither is available yet: `pilot-live-signoff` still has no protection rules, required-reviewer setup still fails with GitHub `422`, secret scopes remain empty, and no owner-approved fallback document exists in repo evidence.

- Phase O3 ended with the same terminal launch state: `operator_blocked_no_repo_changes`. The locked candidate is still `5c81351df37e6f51501fe143b4e6e4f00786f646`, the authoritative dry-run is still [24566521976](https://github.com/tinatsntx/duet-concierge/actions/runs/24566521976), and no truthful managed live dispatch was possible.
- I rechecked the two allowed governance paths and neither exists yet: required-reviewer protection still fails with GitHub `422` on the current billing plan, and there is still no owner-approved fallback path in repo evidence; secret scopes and fresh protected live evidence are still missing.

- Phase O2 ended with the same truthful stop condition: `operator_blocked_no_repo_changes`. The locked candidate is still `5c81351df37e6f51501fe143b4e6e4f00786f646`, the authoritative managed dry-run is still [24566521976](https://github.com/tinatsntx/duet-concierge/actions/runs/24566521976), and the live workflow is still `not_dispatched`.
- I rechecked the governance path and it is still unavailable: `pilot-live-signoff` remains unprotected, required-reviewer setup still fails with GitHub `422` billing-plan limits, secret scopes are still empty, and there is still no owner-approved fallback path that would justify changing workflow policy in the repo.

- Phase O1 confirmed the launch state is still a terminal `operator_blocked_no_repo_changes` handoff: the authoritative candidate remains `5c81351df37e6f51501fe143b4e6e4f00786f646`, no later managed-runner artifact pack superseded run [24566521976](https://github.com/tinatsntx/duet-concierge/actions/runs/24566521976), and the live workflow is still `not_dispatched`.
- I re-verified the platform gate and got the same result: `pilot-live-signoff` still has no protection rules, required-reviewer setup still fails with GitHub `422` billing-plan limits, repo and environment secret scopes are still empty, and no owner-approved fallback or fresh protected live evidence was available in-session.

- Phase 2.15 locked the authoritative candidate at `5c81351df37e6f51501fe143b4e6e4f00786f646`: I downloaded the later candidate-like managed-runner artifacts and confirmed they either resolved to `no_go/freeze` (`24536846268`, `24536365493`, `24535718673`) or never uploaded a usable artifact pack (`24535457432`), so none superseded run [24566521976](https://github.com/tinatsntx/duet-concierge/actions/runs/24566521976).
- I re-attempted required-reviewer protection on `pilot-live-signoff` and GitHub returned the same `422` billing-plan limitation; repo-level, dry-run environment, and live environment secret scopes are still empty, so Phase 2.15 ends as a terminal `operator_blocked_no_repo_changes` handoff back to platform owners rather than another 2.x coding loop.

- Phase 2.14 ended with a third truthful `operator_blocked_no_repo_changes` closure: the approved candidate is still `5c81351df37e6f51501fe143b4e6e4f00786f646`, the authoritative managed dry-run is still [24566521976](https://github.com/tinatsntx/duet-concierge/actions/runs/24566521976), and no later artifact-backed managed run superseded that proof.
- I provisioned the `pilot-live-signoff` environment name in GitHub, but the live contract still cannot be treated as protected because GitHub rejected required-reviewer setup with `422` on the current billing plan, and the repo plus environment secret scopes are still empty for the live lane.

- Phase 2.13 ended with a second truthful `operator_blocked_no_repo_changes` closure: the approved candidate is still `5c81351df37e6f51501fe143b4e6e4f00786f646`, the authoritative managed dry-run is still [24566521976](https://github.com/tinatsntx/duet-concierge/actions/runs/24566521976) with outcome `awaiting_operator_dispatch`, and no later code changes invalidate that proof.
- I did not dispatch a fake or under-specified live run because the protected live prerequisites are still missing in-session: `pilot-live-signoff` is still absent from the repo environments list, and fresh live auth, DB confirmation, attestation, drill evidence, and protected health capture were not available.

- Phase 2.12 ended with a truthful `operator_blocked_no_repo_changes` closure: the approved live candidate remains `5c81351df37e6f51501fe143b4e6e4f00786f646`, the latest managed dry-run already resolves to `awaiting_operator_dispatch`, and no new repo-origin blockers were found.
- I did not dispatch a fake or under-specified live run because the remaining blockers are protected/operator inputs only: the live `pilot-live-signoff` environment is not configured in GitHub, and fresh live attestation, drill evidence, protected health, and protected secrets were not available in-session.

- Closed the last deterministic Phase 2.10/2.11 managed-runner repo defect: `scripts/release/signoff.cjs` now classifies `Protected live health capture is missing.` as an operator-dispatch blocker, which is the condition the dry-run artifact proved was misclassified.
- Re-ran the managed release lane on branch `codex/phase-2-11-authoritative-dry-run-closure-live-go` at commit `5c81351df37e6f51501fe143b4e6e4f00786f646`; run [24566521976](https://github.com/tinatsntx/duet-concierge/actions/runs/24566521976) completed successfully, uploaded the full artifact pack, and resolved to `awaiting_operator_dispatch`.
- Froze further repo changes after that rerun because the remaining blockers are protected env/auth/live-evidence inputs only; live signoff, first-cohort activation, and watch start now require human/operator execution through the managed runner.

## 2026-04-16

- Hardened the managed release lane for Phase 2.10 so `.github/workflows/release-go-no-go.yml` now pins the exact release SHA, distinguishes `dry_run` vs `live`, writes workflow metadata, and drives the authoritative outcomes `pilot_go`, `no_go/freeze`, or `awaiting_operator_dispatch`.
- Fixed the protected Phase 2.10 managed runner after a real dry-run exposed two concrete workflow defects: GitHub rejected direct raw-SHA checkout fetches, and always-run watch capture needed artifact directories even when an earlier step failed.
- Tightened the canonical managed-runner toolchain after the protected dry-run surfaced repo-proof drift: bootstrap is now immutable via `npm ci`, the repo default Node version is `20.19.4`, and hidden release artifact directories are now uploaded instead of being silently skipped.
- Fixed the remaining concrete defects exposed by the protected dry-run: Phase 2.10 drill summaries now preserve validated file-backed dry-run evidence instead of fabricating missing drills, repo-proof failures caused solely by missing protected DB/admin secrets are classified as operator-dispatch blockers, and the workflow now exits successfully only for dry-run `awaiting_operator_dispatch` after uploading the full artifact pack.
- Normalized the bundled Phase 2.10 dry-run example attestation and drill evidence at dispatch time so the managed runner rewrites the current release SHA, protected URLs, environment tags, workflow metadata, and fresh timestamps into `.release-inputs/` before validation and signoff.
- Extended release evidence persistence and `/admin/ops` exports so signoff, attestation, health captures, drills, and cohort events now carry shared release metadata (`releaseSha`, workflow run, source, operator/approver, dry-run flag) plus a decision summary and blocker ledger.
- Updated admin ops visibility and tests to surface the Phase 2.10 launch posture, authoritative outcome, dry-run/live mode, and export actions for the full release packet, decision summary, and blocker ledger.
- Refreshed the release runbooks, templates, and example evidence files around the Phase 2.10 managed-runner contract and first-cohort watch rules.
- Added a derived pilot launch-state contract so admin and ops now standardize on `internal_only`, `invite_only_small_cohort`, `invite_only_expanded`, `waitlist_only`, and `pilot_paused` without changing the underlying launch gate schema.
- Extended `/api/admin/pilot/health` to include 24h and 7d pilot KPIs, launch-control audit history, worker backlog health, cron task freshness, and the latest recorded release signoff evidence.
- Added a persisted release-signoff record path at `/api/admin/release/signoff` plus a stricter `npm run release:signoff:staging` operator script that writes a human-readable evidence artifact and fails closed when proof is missing.
- Reworked `/admin/ops` into a launch-readiness surface with effective launch mode, last signoff state, worker/cron health, pilot KPI tables, and recent launch-control history.
- Reworked `/admin` -> `Pilot` so operators can apply named pilot presets and inspect recent launch-control audit history from one panel.
- Added Phase 2.5 production docs for signoff, drills, and pilot go/no-go / rollback.

## 2026-04-18

- Phase 3E turned the existing plan and feedback truth into a private outcome-memory layer: dashboard payloads now carry the viewer's saved post-plan connection, logistics, safety, and note fields, and the shared plan journey derives truthful post-plan states such as pending check-in, reflection saved, follow-up likely, cooled after plan, and safety follow-up without inventing a booking system or pretending a date happened.
- Matches, messages, and the overview hub now render a shared “What we learned” card only when a real plan exists, summarizing the current post-plan state in plain language, keeping the memory private, and surfacing the next best action plus concierge quick starts instead of a public reputation score.
- Concierge context now includes the same post-plan outcome memory and reliability brief, so later-stage drafting can react to whether the thread resumed, cooled off, or raised safety concerns after the scheduled plan window.
- Safety continuity now stays visible after planning: the private outcome card reminds members that reflection is private, report/block tools still matter after a plan, and low-safety check-ins shift the guidance toward caution rather than more momentum.
- Intentionally left out of scope for Phase 3E: fake scheduler state, shared calendar invites, any public reliability badge or ranking, launch-governance work, and any inference that a past plan automatically means a successful date.

- Phase 3D made the confirmed-plan path feel like a real member tool without inventing a scheduler: the shared plan-loop model now derives personal reminder utilities, change-of-plan guidance, and private post-plan reflection states from the existing `DatePlan`, `DateStake`, and viewer `Feedback` truth already on the dashboard payload.
- Matches and messages now render plan utilities from one shared card: upcoming confirmed plans can generate a personal Google Calendar reminder or `.ics` reminder file and copy plan details, while past plans shift into a private check-in flow with an optional local-only “remind me later” hide state.
- The same shared model now carries recovery guidance so members can update saved plan details, reopen messages, or use Concierge for a cleaner re-proposal without implying that Verami books venues, sends invites, or knows whether the date happened.
- Dashboard overview and Concierge copy were tightened around the same truth: overview now surfaces the live plan-loop timing and next action, and Concierge explicitly frames later help as drafts for reminders, plan changes, and post-plan follow-through instead of hidden automation.
- Intentionally left out of scope for Phase 3D: calendar booking integration, shared invite sending, any inference that a past plan means the date happened, launch-governance work, and any public reliability score.
- Phase 3D also closed one real repo defect exposed by the canonical validation gate: the dashboard matches test that was intermittently racing the selected-detail pane now waits for the plan-loop surface deterministically before asserting deep links.

- Phase 3C extended the match-to-date loop with truthful plan confirmation and follow-through state instead of inventing a scheduler: the dashboard summary/profile payload now exposes the latest per-match `DatePlan`, current viewer `Feedback`, and existing `DateStake` state through one member-safe plan summary.
- Members can now confirm one simple plan from live match surfaces and submit a post-plan check-in after the scheduled time passes, using the existing backend `DatePlan` and `Feedback` models rather than fake completion heuristics or hidden scoring.
- Matches, messages, and the overview hub now share one plan-loop model with states for ready-to-confirm, confirmed, stake pending/confirmed, follow-up due, and check-in submitted, while concierge copy now explicitly frames plan-confirmation and post-plan follow-through as assistive drafting rather than hidden scheduling.
- Intentionally left out of scope for Phase 3C: calendar booking, fake date outcomes, launch-governance work, and any inference that a scheduled plan automatically became a successful date.
- Slice 6C extended the shared member-journey/status layer through intake, so profile setup now shows one guided rail with explicit required vs optional steps, clearer save/continue labels, and a truthful handoff into RCFA quick check-in, Chemistry, and post-submit next steps.
- Slice 6C also aligned Concierge and the planning/payment path with the same journey language: Concierge now explains why follow-up questions matter, what output it produces, and how resume works; membership, dashboard payments, Date Stakes, and PayPal success/cancel screens now describe Free Core vs paid lanes in plain language and route members back into the product instead of dead-end detours.
- Shared trust copy was tightened again for this slice by letting the safety tools card render a support-only state when report actions are not relevant, so concierge can keep manual-block/help visibility without pretending a reporting action exists there.
- Intentionally left out of scope for Slice 6C: launch-governance work, backend architecture changes, ranking/algorithm changes, and any Chemistry or RCFA expansion beyond copy and journey framing.
- Added a reusable member journey model and status rail across launch gate, waitlist, login, dashboard overview, profile, verification, privacy, matches, and messages so members see one coherent path from access through trust, profile signal, curated intros, planning, and safety.
- Extended trust and safety cues into match-detail and live-message surfaces with consistent report/manual-block support, while aligning match explainability copy so fit notes read as conversation starters rather than deterministic scores.

## 2026-04-15

- Declared `apps/backend` as the canonical production member backend and documented route ownership.
- Moved scheduled business jobs off the HTTP server path into dedicated `worker` and `cron` entrypoints.
- Added production startup assertions for unsafe auth bypasses, weak secrets, missing CORS/webhook config, and stub-backed trust features.
- Added explicit feature-flag gating for RCFA-adjacent trust surfaces:
  - `ID_AGE_CHECK_ENABLED`
  - `SELFIE_AGE_GATE_ENABLED`
  - `FACE_CHECK_ENABLED`
  - `CHEMISTRY_ENABLED`
- Removed stale security middleware TODO drift and aligned the backend E2E workspace script with the repo Playwright suite.
- Pointed the RCFA web client to the canonical member backend instead of primary/legacy fallback hopping.
- Added targeted route throttles for concierge generation and report submission.
- Removed member-facing numeric match scoring and score-component UI so matching stays explanation- and vector-based.
- Replaced remaining production-facing "coming soon" copy with current-state messaging for membership, chemistry mobile flow, concierge placeholders, and intake media upload.
- Added an explicit trust registry with admin and ops visibility so production modes are `vendor_backed`, `manual_review_only`, `disabled`, or `internal_eval_only`.
- Turned member reports into moderation cases with severity, status, assignee, event history, and admin audit.
- Added retention job tracking, sensitive-artifact purge paths, export expiry pruning, and deletion-time artifact cleanup.
- Added pilot-health and launch-control admin surfaces for region enablement, admit pause, invite pause, cohort caps, and fallback messaging.
- Expanded CI-safe browser coverage for admin ops health and dashboard privacy request flows.
