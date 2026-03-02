ALTER TABLE "region_launch_configs"
ADD COLUMN IF NOT EXISTS "zip_prefixes_json" JSONB,
ADD COLUMN IF NOT EXISTS "pilot_cities_json" JSONB;
