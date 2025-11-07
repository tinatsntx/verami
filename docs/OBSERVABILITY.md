## Observability & Experiments

### Metrics & Dashboards

- **Match activation**: creation, extensions, first messages, and expirations are recorded through `recordMatchActivation`.
- **IDV funnel**: attempts, approvals, and declines increment `recordIdvFunnel`.
- **Call metrics**: start/end/feedback events propagate to `recordCallMetric`.
- **Safety KPIs**: moderation, block, and report actions hit `recordSafetyKpi`.
- **Experiment exposure**: `recordExperimentExposure` keeps per-variation counts.

Dashboards can be consumed via `registerDashboardExporter`, which receives an immutable snapshot whenever a metric changes.

### Experiments

`packages/api/src/experiments/sdk.ts` deterministically assigns users to variations, persists the assignment, and logs exposures. Use `experimentSDK.assign(userId, experimentKey)` anywhere you need to gate new behavior.

### Telemetry & SLOs

- OpenTelemetry SDK exports traces/metrics via OTLP (`OTEL_EXPORTER_OTLP_ENDPOINT`). Without an endpoint, spans print to the console for development.
- Request redaction (`redactRequestMiddleware`) strips emails and phone numbers from logged payloads.
- `SLOMonitor` enforces a 99.5% availability target (`SLO_TARGET`). When the rolling error budget is exhausted, the `verami-slo` logger warns with the request context.
