CREATE TABLE "experiments" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "key" TEXT NOT NULL,
  "description" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT false,
  "start_at" TIMESTAMP(3),
  "end_at" TIMESTAMP(3),
  "allocation_json" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "experiments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "experiments_key_key" ON "experiments"("key");

CREATE TABLE "experiment_assignments" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "experiment_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "variant" TEXT NOT NULL,
  "reason" TEXT NOT NULL DEFAULT 'auto',
  "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "experiment_assignments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "experiment_assignment_unique" ON "experiment_assignments"("experiment_id", "user_id");
CREATE INDEX "experiment_assignment_user_idx" ON "experiment_assignments"("user_id");

CREATE TABLE "experiment_exposures" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "experiment_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "variant" TEXT NOT NULL,
  "surface" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "experiment_exposures_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "experiment_exposure_experiment_idx" ON "experiment_exposures"("experiment_id");
CREATE INDEX "experiment_exposure_user_idx" ON "experiment_exposures"("user_id");

CREATE TABLE "experiment_outcomes" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "experiment_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "variant" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "meta_json" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "experiment_outcomes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "experiment_outcome_experiment_idx" ON "experiment_outcomes"("experiment_id");
CREATE INDEX "experiment_outcome_user_idx" ON "experiment_outcomes"("user_id");

ALTER TABLE "experiment_assignments"
  ADD CONSTRAINT "experiment_assignments_experiment_id_fkey"
  FOREIGN KEY ("experiment_id") REFERENCES "experiments"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "experiment_assignments"
  ADD CONSTRAINT "experiment_assignments_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "experiment_exposures"
  ADD CONSTRAINT "experiment_exposures_experiment_id_fkey"
  FOREIGN KEY ("experiment_id") REFERENCES "experiments"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "experiment_exposures"
  ADD CONSTRAINT "experiment_exposures_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "experiment_outcomes"
  ADD CONSTRAINT "experiment_outcomes_experiment_id_fkey"
  FOREIGN KEY ("experiment_id") REFERENCES "experiments"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "experiment_outcomes"
  ADD CONSTRAINT "experiment_outcomes_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
