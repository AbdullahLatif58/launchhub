ALTER TABLE "extension_sessions"
  ADD COLUMN "refresh_token_hash" TEXT,
  ADD COLUMN "runner_id" TEXT,
  ADD COLUMN "extension_id" TEXT,
  ADD COLUMN "version" TEXT,
  ADD COLUMN "active_run_id" TEXT,
  ADD COLUMN "refresh_expires_at" TIMESTAMPTZ(3);

CREATE UNIQUE INDEX "extension_sessions_refresh_token_hash_key"
  ON "extension_sessions"("refresh_token_hash");
CREATE UNIQUE INDEX "extension_sessions_runner_id_key"
  ON "extension_sessions"("runner_id");
CREATE INDEX "extension_sessions_user_id_last_seen_idx"
  ON "extension_sessions"("user_id", "last_seen" DESC);

-- Existing extension sessions remain valid. Bind each to its existing stable
-- session row so the next authenticated heartbeat can persist runner status.
UPDATE "extension_sessions" SET "runner_id" = "id" WHERE "runner_id" IS NULL;

ALTER TABLE "jobs" ADD COLUMN "runner_id" TEXT;
CREATE INDEX "jobs_user_runner_status_idx"
  ON "jobs"("user_id", "runner_id", "status", "created_at", "id");
CREATE UNIQUE INDEX "jobs_one_active_per_runner_idx"
  ON "jobs"("user_id", "runner_id")
  WHERE "runner_id" IS NOT NULL AND "status" IN ('active', 'dispatching');

ALTER TABLE "queue_controls"
  ADD COLUMN "manual_paused" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN "runner_id" TEXT NOT NULL DEFAULT '__default__';

ALTER TABLE "queue_controls" DROP CONSTRAINT "queue_controls_pkey";
ALTER TABLE "queue_controls" ADD CONSTRAINT "queue_controls_pkey" PRIMARY KEY ("user_id", "runner_id");
CREATE INDEX "queue_controls_user_runner_idx" ON "queue_controls"("user_id", "runner_id");
