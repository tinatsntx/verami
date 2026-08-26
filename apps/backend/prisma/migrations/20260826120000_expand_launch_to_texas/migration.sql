-- Canonicalize the former DFW launch region to a statewide Texas region.
-- Eligibility is enforced by the backend state outline/ZIP evaluator; the
-- radius below is retained only for legacy display and distance metrics. The
-- 450-mile value keeps older clients' metadata statewide; backend eligibility
-- still uses the Texas outline and must not use this radius as an auth fallback.

DO $$
DECLARE
  statewide_zip_prefixes JSONB := to_jsonb(ARRAY[
    '733',
    '750', '751', '752', '753', '754', '755', '756', '757', '758', '759',
    '760', '761', '762', '763', '764', '765', '766', '767', '768', '769',
    '770', '771', '772', '773', '774', '775', '776', '777', '778', '779',
    '780', '781', '782', '783', '784', '785', '786', '787', '788', '789',
    '790', '791', '792', '793', '794', '795', '796', '797', '798', '799',
    '885'
  ]::TEXT[]);
  legacy_config "region_launch_configs"%ROWTYPE;
  legacy_config_found BOOLEAN := FALSE;
BEGIN
  -- If the canonical row does not exist yet, promote an existing canonical
  -- spelling or legacy regional row. When both a canonical row and legacy
  -- row exist during a rolling deploy, the legacy row is the source of truth
  -- for the unrelated auto-promote/admin provenance below; launch access is
  -- always forced open by the final UPDATE.
  IF NOT EXISTS (SELECT 1 FROM "region_launch_configs" WHERE "region_key" = 'texas') THEN
    SELECT r.*
    INTO legacy_config
    FROM "region_launch_configs" AS r
    WHERE LOWER(BTRIM(r."region_key")) IN ('texas', 'dfw', 'dallas', 'dallas-fort-worth')
    ORDER BY CASE LOWER(BTRIM(r."region_key"))
      WHEN 'texas' THEN 0
      WHEN 'dfw' THEN 1
      WHEN 'dallas-fort-worth' THEN 2
      WHEN 'dallas' THEN 3
      ELSE 4
    END,
    r."updated_at" DESC,
    r."region_key"
    LIMIT 1;
    legacy_config_found := FOUND;

    IF legacy_config_found THEN
      UPDATE "region_launch_configs"
      SET "region_key" = 'texas'
      WHERE "region_key" = legacy_config."region_key";
    END IF;
  ELSE
    -- Prefer the former DFW row when both rows exist, matching the previous
    -- migration's provenance-preserving behavior. The other legacy aliases
    -- are handled and removed below as well.
    SELECT r.*
    INTO legacy_config
    FROM "region_launch_configs" AS r
    WHERE LOWER(BTRIM(r."region_key")) IN ('dfw', 'dallas', 'dallas-fort-worth')
    ORDER BY CASE LOWER(BTRIM(r."region_key"))
      WHEN 'dfw' THEN 0
      WHEN 'dallas-fort-worth' THEN 1
      WHEN 'dallas' THEN 2
      ELSE 3
    END,
    r."updated_at" DESC,
    r."region_key"
    LIMIT 1;
    legacy_config_found := FOUND;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM "region_launch_configs" WHERE "region_key" = 'texas') THEN
    INSERT INTO "region_launch_configs" (
      "region_key",
      "name",
      "center_lat",
      "center_lng",
      "radius_miles",
      "mode",
      "region_enabled",
      "admits_paused",
      "invites_paused",
      "new_member_daily_cap",
      "active_member_cap",
      "fallback_message",
      "auto_promote_enabled",
      "promote_criteria_json",
      "zip_prefixes_json",
      "pilot_cities_json",
      "updated_at",
      "updated_by_admin_id"
    ) VALUES (
      'texas',
      'Texas',
      31.0,
      -99.9,
      450,
      'PUBLIC',
      TRUE,
      FALSE,
      FALSE,
      NULL,
      NULL,
      NULL,
      FALSE,
      NULL,
      statewide_zip_prefixes,
      '[]'::JSONB,
      CURRENT_TIMESTAMP,
      NULL
    );
  END IF;

  UPDATE "region_launch_configs" AS texas
  SET
    "name" = 'Texas',
    "center_lat" = 31.0,
    "center_lng" = -99.9,
    "radius_miles" = 450,
    -- Texas is a public statewide beta. These assignments intentionally
    -- override any stale DFW/rolling-deploy controls in every source-row
    -- scenario, including a previously paused or waitlist-only row.
    "mode" = 'PUBLIC'::"LaunchAccessMode",
    "region_enabled" = TRUE,
    "admits_paused" = FALSE,
    "invites_paused" = FALSE,
    "new_member_daily_cap" = NULL,
    "active_member_cap" = NULL,
    "fallback_message" = NULL,
    "auto_promote_enabled" = CASE
      WHEN legacy_config_found THEN legacy_config.auto_promote_enabled
      ELSE texas."auto_promote_enabled"
    END,
    "promote_criteria_json" = CASE
      WHEN legacy_config_found AND legacy_config.promote_criteria_json IS NOT NULL
        THEN legacy_config.promote_criteria_json
      ELSE texas."promote_criteria_json"
    END,
    "zip_prefixes_json" = statewide_zip_prefixes,
    "pilot_cities_json" = '[]'::JSONB,
    "updated_at" = CURRENT_TIMESTAMP,
    "updated_by_admin_id" = CASE
      WHEN legacy_config_found THEN COALESCE(legacy_config.updated_by_admin_id, texas."updated_by_admin_id")
      ELSE texas."updated_by_admin_id"
    END
  WHERE texas."region_key" = 'texas';

  -- Remove every legacy spelling, including mixed-case/whitespace variants,
  -- after the canonical row has been established. This makes reruns safe and
  -- prevents stale aliases from being selected by a later application boot.
  DELETE FROM "region_launch_configs"
  WHERE LOWER(BTRIM("region_key")) IN ('texas', 'dfw', 'dallas', 'dallas-fort-worth')
    AND "region_key" <> 'texas';
END $$;

UPDATE "users"
SET "launch_region_key" = 'texas'
WHERE LOWER(BTRIM("launch_region_key")) IN ('texas', 'dfw', 'dallas', 'dallas-fort-worth')
  AND "launch_region_key" <> 'texas';

DO $$
DECLARE
  legacy_referral "referral_config"%ROWTYPE;
  legacy_referral_found BOOLEAN := FALSE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "referral_config" WHERE "region_key" = 'texas') THEN
    SELECT r.*
    INTO legacy_referral
    FROM "referral_config" AS r
    WHERE LOWER(BTRIM(r."region_key")) IN ('texas', 'dfw', 'dallas', 'dallas-fort-worth')
    ORDER BY CASE LOWER(BTRIM(r."region_key"))
      WHEN 'texas' THEN 0
      WHEN 'dfw' THEN 1
      WHEN 'dallas-fort-worth' THEN 2
      WHEN 'dallas' THEN 3
      ELSE 4
    END,
    r."updated_at" DESC,
    r."region_key"
    LIMIT 1;
    legacy_referral_found := FOUND;

    IF legacy_referral_found THEN
      UPDATE "referral_config"
      SET "region_key" = 'texas'
      WHERE "region_key" = legacy_referral."region_key";
    END IF;
  ELSE
    SELECT r.*
    INTO legacy_referral
    FROM "referral_config" AS r
    WHERE LOWER(BTRIM(r."region_key")) IN ('dfw', 'dallas', 'dallas-fort-worth')
    ORDER BY CASE LOWER(BTRIM(r."region_key"))
      WHEN 'dfw' THEN 0
      WHEN 'dallas-fort-worth' THEN 1
      WHEN 'dallas' THEN 2
      ELSE 3
    END,
    r."updated_at" DESC,
    r."region_key"
    LIMIT 1;
    legacy_referral_found := FOUND;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM "referral_config" WHERE "region_key" = 'texas') THEN
    INSERT INTO "referral_config" (
      "region_key",
      "founding_months",
      "referral_months",
      "annual_referral_cap",
      "min_active_days",
      "min_messages",
      "updated_at",
      "updated_by_admin_id"
    ) VALUES ('texas', 2, 1, 6, 2, 1, CURRENT_TIMESTAMP, NULL)
    ON CONFLICT ("region_key") DO NOTHING;
  END IF;

  IF legacy_referral_found THEN
    UPDATE "referral_config" AS texas
    SET
      "founding_months" = legacy_referral.founding_months,
      "referral_months" = legacy_referral.referral_months,
      "annual_referral_cap" = legacy_referral.annual_referral_cap,
      "min_active_days" = legacy_referral.min_active_days,
      "min_messages" = legacy_referral.min_messages,
      "updated_at" = CURRENT_TIMESTAMP,
      "updated_by_admin_id" = COALESCE(legacy_referral.updated_by_admin_id, texas."updated_by_admin_id")
    WHERE texas."region_key" = 'texas';
  END IF;

  DELETE FROM "referral_config"
  WHERE LOWER(BTRIM("region_key")) IN ('texas', 'dfw', 'dallas', 'dallas-fort-worth')
    AND "region_key" <> 'texas';
END $$;

-- Keep the historical KPI series while avoiding the unique (date, region)
-- collision when multiple legacy/canonical keys existed during rollout. The
-- former DFW series wins a same-day collision, then the other aliases, then a
-- pre-existing canonical row; rows on non-colliding dates are all retained.
WITH ranked AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "date"
      ORDER BY CASE LOWER(BTRIM("region_key"))
        WHEN 'dfw' THEN 0
        WHEN 'dallas-fort-worth' THEN 1
        WHEN 'dallas' THEN 2
        WHEN 'texas' THEN 3
        ELSE 4
      END,
      "created_at" DESC,
      "id"
    ) AS row_rank
  FROM "pilot_kpi_daily"
  WHERE LOWER(BTRIM("region_key")) IN ('texas', 'dfw', 'dallas', 'dallas-fort-worth')
)
DELETE FROM "pilot_kpi_daily" AS duplicate
USING ranked
WHERE duplicate."id" = ranked."id"
  AND ranked.row_rank > 1;

UPDATE "pilot_kpi_daily"
SET "region_key" = 'texas'
WHERE LOWER(BTRIM("region_key")) IN ('texas', 'dfw', 'dallas', 'dallas-fort-worth')
  AND "region_key" <> 'texas';
