CREATE TABLE "platform_accounts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "platform_id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "email" TEXT,
    "auth_mode" TEXT NOT NULL,
    "encrypted_secret" TEXT,
    "status" TEXT NOT NULL DEFAULT 'configured',
    "last_verified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "platform_accounts_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "jobs" ADD COLUMN "user_id" TEXT;
ALTER TABLE "jobs" ADD COLUMN "platform_account_id" TEXT;
ALTER TABLE "workflow_batches" ADD COLUMN "user_id" TEXT;

CREATE INDEX "platform_accounts_user_id_platform_id_updated_at_idx"
    ON "platform_accounts"("user_id", "platform_id", "updated_at" DESC);

ALTER TABLE "platform_accounts"
    ADD CONSTRAINT "platform_accounts_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "jobs"
    ADD CONSTRAINT "jobs_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "jobs"
    ADD CONSTRAINT "jobs_platform_account_id_fkey"
    FOREIGN KEY ("platform_account_id") REFERENCES "platform_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "workflow_batches"
    ADD CONSTRAINT "workflow_batches_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
