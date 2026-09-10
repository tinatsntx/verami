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

References: [model migration](https://developers.openai.com/api/docs/guides/latest-model),
[strict schemas](https://developers.openai.com/api/docs/guides/structured-outputs#all-fields-must-be-required),
[reasoning budgets](https://developers.openai.com/api/docs/guides/reasoning),
[Responses](https://developers.openai.com/api/docs/guides/migrate-to-responses).
