# Experiment Summary (Match Ranking)

Allocation format (examples):
- `{"control": 0.9, "spark": 0.1}`
- `[{"variant":"control","weight":0.9},{"variant":"spark","weight":0.1}]`

Daily summary query (Postgres):
```sql
-- replace :experiment_key and :outcome_type as needed
WITH experiment AS (
  SELECT id, key
  FROM experiments
  WHERE key = :experiment_key
),
exposures AS (
  SELECT
    user_id,
    variant,
    DATE(created_at) AS day,
    MIN(created_at) AS first_exposure
  FROM experiment_exposures
  WHERE experiment_id = (SELECT id FROM experiment)
  GROUP BY user_id, variant, DATE(created_at)
),
outcomes AS (
  SELECT
    user_id,
    variant,
    created_at AS outcome_at
  FROM experiment_outcomes
  WHERE experiment_id = (SELECT id FROM experiment)
    AND type = :outcome_type
),
joined AS (
  SELECT
    e.variant,
    e.day,
    EXTRACT(EPOCH FROM (o.outcome_at - e.first_exposure)) / 60.0 AS minutes_to_outcome
  FROM exposures e
  LEFT JOIN outcomes o
    ON o.user_id = e.user_id
    AND o.variant = e.variant
    AND o.outcome_at >= e.first_exposure
)
SELECT
  variant,
  day,
  COUNT(*) AS exposures,
  COUNT(minutes_to_outcome) AS outcomes,
  ROUND(COUNT(minutes_to_outcome)::numeric / NULLIF(COUNT(*), 0), 4) AS conversion_rate,
  PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY minutes_to_outcome) AS p50_minutes,
  PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY minutes_to_outcome) AS p95_minutes
FROM joined
GROUP BY variant, day
ORDER BY day DESC, variant ASC;
```
