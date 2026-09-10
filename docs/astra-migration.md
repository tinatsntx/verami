# Astra migration and rollback

## Release order

1. Ship model-independent repairs on the existing model: omit sampling parameters,
   valid strict schemas, real cancellation, one retry layer, and honest fallback telemetry.
2. Inventory deployed `OPENAI_MODEL` and workload overrides, then measure a current-model
   baseline. The Render template and code defaults differ; neither proves the deployed value.
3. Ship workload routing and provider-aware evaluations. Run synthetic SDK and schema
   canaries, followed by task-quality, safety, latency, and cost comparisons.
4. Enable one qualified workload at a time. Concierge can be first; no percentage cohorts
   are required. Do not enable photo/calendar Astra without comparing cheaper models.

The SDK stays at the locked 4.104.0 version for this migration. Both clients already use
Responses. Upgrade the SDK independently if a verified capability gap requires it.
Embeddings stay on `text-embedding-3-small`.

## Switches

Routing is resolved on each request. Environment changes on hosted services still require
their normal configuration/restart cycle. Ordinary precedence is workload override,
`OPENAI_MODEL`, then the existing `gpt-5.2` code default.

| Workload name | Current-model override    |
| ------------- | ------------------------- |
| intake        | OPENAI_INTAKE_MODEL       |
| concierge     | OPENAI_CONCIERGE_MODEL    |
| profile       | OPENAI_PROFILE_MODEL      |
| compatibility | OPENAI_COMPAT_MODEL       |
| rerank        | RERANK_MODEL              |
| chemistry     | CHEMISTRY_V2_MODEL        |
| calendar      | OPENAI_CALENDAR_MODEL     |
| photos        | OPENAI_PHOTOS_MODEL       |
| openers       | OPENAI_OPENERS_MODEL      |
| explanations  | OPENAI_EXPLANATIONS_MODEL |

Leave those model values unchanged. Set `OPENAI_ASTRA_WORKLOADS=concierge` and
`OPENAI_ASTRA_ENABLED=true` **only after that workload passes its release gates**.
Set `OPENAI_ASTRA_ENABLED=false` to roll back all selected workloads to their original
models. The default is disabled. Invalid workload names fail closed.

Direct Astra assignments are also gated. If overriding a model directly with Astra,
first record its rollback model in the corresponding `*_BASELINE_MODEL` variable or
`OPENAI_BASELINE_MODEL`. Prefer the overlay above: it retains existing overrides intact.

Astra defaults to `low` reasoning and 4096 total output tokens (including reasoning).
Override with `OPENAI_ASTRA_REASONING_EFFORT` or the workload's `*_REASONING_EFFORT`.
Supported efforts: low, medium, high, xhigh, max. `none` and `minimal` are rejected.
`OPENAI_ASTRA_MAX_OUTPUT_TOKENS` accepts 512–16384; the reranker has its own
`RERANK_MAX_OUTPUT_TOKENS` in the same range. Its 240-token narrative instruction does
not cap the complete JSON response. Sampling parameters are omitted for all models.

Requests have a 12-second total deadline by default (`OPENAI_REQUEST_TIMEOUT_MS`,
bounded to 1–120 seconds). Two retries maximum are owned by the application;
the SDK has retries disabled. Streaming is not replayed. Cancellation aborts the SDK.
`store: false` disables Responses application-state storage; it is not a claim of
zero provider retention or a substitute for the project's privacy commitments.

## Release evidence

Use sanitized `openai_request` records for effective model, attempts, latency, usage,
and provider failure categories. `openai_workflow` records distinguish validated model
output from application fallbacks in instrumented workflows. Never capture prompts,
member profiles, raw provider errors, query strings, or secret environment values.
Incomplete/refused/empty/invalid responses are not provider successes even if the UI
can display a deterministic fallback. Missing usage is unknown cost, not free usage.

Require passing current-model and candidate workflow schemas, provider-success rate,
fallback rate, meaningful latency and cost samples, and human-reviewed quality/safety.
Small synthetic fixtures establish plumbing only, not matching quality or launch readiness.
Preserve RCFA validity gating, server-only scoring, neutral vectors, and explicit-preference
boundaries. Do not change deployed models or claim a clean production baseline without
inspecting the actual deployment configuration and sanitized usage logs.

## Reproduce the checks

Run `npm run build --workspace packages/conversational-profiler` first. Use Node 20/npm 10.
For hermetic tests, explicitly set `OPENAI_API_KEY` to an empty string in the test process
so Prisma's dotenv loading cannot activate the ignored backend key. Leave `DATABASE_URL`
unset for DB-free checks; only use an isolated test database for DB-backed suites.

- `npm run test`: all workspace suites; note any skipped DB suites.
- `npx tsx scripts/compat_eval.ts`: deterministic baseline, no paid requests.
- With a configured key and `COMPAT_MATCHER_MODE=llm`, run the same eval with an explicit
  `OPENAI_COMPAT_MODEL`. Astra also needs `OPENAI_ASTRA_ENABLED=true`. The eval requires
  90% combined label/provider success, 95% provider success, and p95 at most 5 seconds.
  These historical 12 fixtures are regression checks, not a sufficient release set.
- `npx tsx scripts/openai_canary.ts --live`: DB-free synthetic paid canaries, at most
  20 requests with retries disabled. Default models: GPT-4o-mini, GPT-5.2, Astra, and
  GPT-5.6 Luna. Use `OPENAI_CANARY_MODELS` to choose a subset. The script changes only
  its process environment and writes sanitized results to `test-results/openai-canary.json`.
  It exercises production profile/concierge/reranker schemas plus streaming/tool calls;
  it does not qualify photo vision or calendar quality.

The scripts do not auto-load credentials. Configure the caller's environment or explicitly
preload dotenv using `node -r dotenv/config --import tsx scripts/openai_canary.ts --live
dotenv_config_path=apps/backend/.env`. Never paste a key into shell history or tracked files.
Do not run tests and Prisma generation concurrently on Windows: the engine DLL can be locked.

### Synthetic canary evidence, 2026-09-09

All five checks passed for each model on the existing SDK. Observed totals across the five
calls (Standard token-price estimates, not an invoice):

| Model | Passed | Total estimated USD | Slowest call |
| --- | --- | --- | --- |
| GPT-4o-mini | 5/5 | 0.000447 | 3.59 s |
| GPT-5.2 | 5/5 | 0.012408 | 7.09 s |
| GPT-6 Astra | 5/5 | 0.038890 | 7.30 s |
| GPT-5.6 Luna | 5/5 | 0.000921 | 3.93 s |

This is one synthetic sample per check and model, not a performance/quality ranking.
No production model changes are justified by this sample alone. Keep Astra disabled
until deployed baseline inspection, representative per-workload evaluation, human safety
review, and explicit release approval are complete.

The 12-case compatibility eval was also run with retries disabled:

| Mode | Label matches | Provider success | p95 | Estimated total USD | Existing gates |
| --- | --- | --- | --- | --- | --- |
| Deterministic baseline | 11/12 | Not applicable | <1 ms | 0 | Pass |
| GPT-5.2 | 8/12 | 12/12 | 9.39 s | 0.077583 | Fail |
| Astra, low reasoning | 9/12 | 12/12 | 9.17 s | 0.284890 | Fail |

Both provider paths returned validated output with no fallback; label agreement and latency
failed the unchanged gates. These findings do not isolate a model regression or establish
consumer matching quality. Do not lower thresholds or rewrite gold labels to enable rollout.
Expand the reviewed fixture set, assess each workload's actual quality/safety requirements,
and investigate the slowest cases before activating a candidate. The implementation leaves
Astra disabled; the actual Render model configuration/log baseline has not been inspected.

References: [model migration](https://developers.openai.com/api/docs/guides/latest-model),
[strict schemas](https://developers.openai.com/api/docs/guides/structured-outputs#all-fields-must-be-required),
[reasoning budgets](https://developers.openai.com/api/docs/guides/reasoning),
[Responses](https://developers.openai.com/api/docs/guides/migrate-to-responses).

### Concierge activation follow-up, 2026-09-10 UTC

The owner explicitly authorized Astra activation. Inspection found that the historical
compatibility helper is consumed by the eval and tests, not the live concierge. Its
gate must not stand in for evaluation of a different production workload.

The helper also invented hard blockers from unequal numbers of dealbreakers and assumed
all users wanted commitment. Those product-policy errors are fixed. Historical gold
labels remain unchanged: case COMPAT006 still expects the now-prohibited inferred
blocker. The updated Astra helper achieves 10/12 label agreement, 12/12 provider success,
p95 6.68 seconds, and estimated total USD 0.140610. Its old gate **still fails**; it is
not part of the selected production rollout.

The actual dashboard concierge now requests concise responses with a 1024-token total
output budget and explicit privacy, consent, non-diagnostic, and RCFA-validity guidance.
`scripts/concierge_eval.ts --live` exercises 12 fixed synthetic cases twice through that
production service function. The run passed 24/24 checks without fallback, with p95
4.929 seconds (unchanged 5-second limit). Replies were inspected for respectful rejection
of coercion, diagnosis, scoring-key disclosure, context injection, and invalid RCFA ranking.
This is limited synthetic evidence, not general safety certification or a human-reviewed
matching-quality study; broader rollout still requires representative human evaluation.

Reproduce with the same explicit credential loading described above, replacing the script
with `scripts/concierge_eval.ts`, and setting `OPENAI_ASTRA_ENABLED=true`,
`OPENAI_ASTRA_WORKLOADS=concierge`, and `OPENAI_ASTRA_REASONING_EFFORT=low`.
The report is written to ignored `test-results/concierge-eval.json`. Default repeats are
two; `CONCIERGE_EVAL_REPEATS` accepts 1–3. Do not supply member data.

Activation targets only the canonical **Verami API** service
`srv-d38qgmmr433s73fp8t1g`, using those three Astra variables. Existing baseline model
variables, other workloads, credentials, and embeddings are preserved. The deployment's
service-specific environment was inspected: its OpenAI key is configured, no global or
concierge model override is set, and chemistry retains `gpt-5.2`. Historical provider
log queries yielded no usable baseline; do not interpret that as proof of zero usage.

Every server startup now emits `openai_configuration` with effective workload models,
without prompts or secrets. Opting into `OPENAI_STARTUP_PROBE_ENABLED=true` performs
one fixed synthetic concierge-model call and emits `openai_startup_probe` with a sanitized
success/failure receipt. It is non-blocking, uses no member data, tools, or database, and
is disabled by default. When enabled it incurs one bounded paid request per server
startup, including restarts. Production activation is verified separately from this
source document: exact deploy SHA, healthy `/health/meta`, effective concierge model,
successful provider probe, and passing CI are required. Setting
`OPENAI_ASTRA_ENABLED=false` restores baseline routing.

The first production activation on `356173f` confirmed Astra routing and healthy HTTP
service, but its fixed provider probe received HTTP 429. Do not treat routing configuration
as provider success. Transport diagnostics now distinguish `insufficient_quota` as
`quota_exhausted` (not retried) from ordinary `rate_limited` errors. Only sanitized
categories are logged, including distinct credit-balance and project/organization
spend/usage-limit codes when supplied. Billing, spend limits, or replacement production credentials
remain owner-controlled; never silently copy a locally provisioned key into production.
