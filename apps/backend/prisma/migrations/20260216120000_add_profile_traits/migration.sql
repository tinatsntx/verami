DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'educationlevel') THEN
    CREATE TYPE "EducationLevel" AS ENUM (
      'HS',
      'SOME_COLLEGE',
      'BACHELORS',
      'MASTERS',
      'DOCTORATE',
      'TRADE',
      'OTHER',
      'PREFER_NOT'
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'financialcomfort') THEN
    CREATE TYPE "FinancialComfort" AS ENUM ('TIGHT', 'STABLE', 'COMFORTABLE', 'VERY_COMFORTABLE', 'PREFER_NOT');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'spendingstyle') THEN
    CREATE TYPE "SpendingStyle" AS ENUM ('SAVER', 'BALANCED', 'SPENDER', 'PREFER_NOT');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'workintensity') THEN
    CREATE TYPE "WorkIntensity" AS ENUM (
      'PREDICTABLE',
      'SEASONAL',
      'STARTUP_HOURS',
      'TRAVEL_HEAVY',
      'SHIFT_WORK',
      'PREFER_NOT'
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'educationpreferencestrictness') THEN
    CREATE TYPE "EducationPreferenceStrictness" AS ENUM ('NO_PREF', 'NICE_TO_HAVE', 'MUST_HAVE');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'industry') THEN
    CREATE TYPE "Industry" AS ENUM (
      'TECH',
      'HEALTHCARE',
      'EDUCATION',
      'GOVERNMENT',
      'TRADES',
      'CREATIVE',
      'FINANCE',
      'HOSPITALITY',
      'OTHER',
      'PREFER_NOT'
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'workstyle') THEN
    CREATE TYPE "WorkStyle" AS ENUM ('REMOTE', 'HYBRID', 'ONSITE', 'PREFER_NOT');
  END IF;
END $$;

ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "education_level" "EducationLevel";
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "financial_comfort" "FinancialComfort";
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "spending_style" "SpendingStyle";
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "work_intensity" "WorkIntensity";
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "education_preference_strictness" "EducationPreferenceStrictness";
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "lifestyle_preferences" JSONB;
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "industry" "Industry";
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "work_style" "WorkStyle";
