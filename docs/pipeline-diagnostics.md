# Pipeline Diagnostics

Set `MATCH_DIAGNOSTICS_SAMPLE_RATE=0.1` to enable 10% sampling for structured JSON
pipeline logs with fields:
`ts, svc, stage, corr_id, user_id, op_id, lat_ms, q_depth, payload_sz, err`.

## p50/p95 from logs

Example for matcher score latency:

```bash
# Save logs to pipeline.log first.
jq -r 'select(.svc=="matcher" and .stage=="score" and .lat_ms!=null) | .lat_ms' pipeline.log \
  | python - <<'PY'
import sys, math
vals = [float(line) for line in sys.stdin if line.strip()]
vals.sort()
def pct(p):
    if not vals:
        return None
    k = (len(vals) - 1) * p
    f = math.floor(k)
    c = math.ceil(k)
    if f == c:
        return vals[int(k)]
    return vals[f] + (vals[c] - vals[f]) * (k - f)
print("count", len(vals))
print("p50", pct(0.50))
print("p95", pct(0.95))
PY
```
