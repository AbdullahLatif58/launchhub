-- Add username to users and backfill existing accounts
ALTER TABLE "users" ADD COLUMN "username" TEXT NOT NULL DEFAULT '';
UPDATE "users" SET "username" = split_part("email", '@', 1) WHERE "username" = '' AND "email" LIKE '%@%';

-- Add normalized_email and is_default to platform_accounts
ALTER TABLE "platform_accounts" ADD COLUMN "normalized_email" TEXT;
ALTER TABLE "platform_accounts" ADD COLUMN "is_default" BOOLEAN NOT NULL DEFAULT false;

-- Consolidate duplicate platform accounts per (user_id, platform_id, lower(trim(email)))
WITH ranked AS (
  SELECT
    "id",
    "user_id",
    "platform_id",
    lower(trim("email")) AS norm_email,
    "status",
    "last_verified_at",
    FIRST_VALUE("id") OVER (
      PARTITION BY "user_id", "platform_id", lower(trim("email"))
      ORDER BY
        CASE WHEN "status" = 'verified' THEN 0 WHEN "status" = 'configured' THEN 1 ELSE 2 END ASC,
        "last_verified_at" DESC NULLS LAST,
        "updated_at" DESC,
        "created_at" ASC,
        "id" ASC
    ) AS keep_id,
    MAX("last_verified_at") OVER (
      PARTITION BY "user_id", "platform_id", lower(trim("email"))
    ) AS best_verified_at,
    BOOL_OR("status" = 'verified') OVER (
      PARTITION BY "user_id", "platform_id", lower(trim("email"))
    ) AS any_verified
  FROM "platform_accounts"
  WHERE "email" IS NOT NULL AND trim("email") <> ''
),
repoint AS (
  UPDATE "jobs" j
  SET "platform_account_id" = r.keep_id
  FROM ranked r
  WHERE j."platform_account_id" = r."id" AND r."id" <> r.keep_id
)
UPDATE "platform_accounts" p
SET
  "status" = CASE WHEN r.any_verified THEN 'verified' ELSE p."status" END,
  "last_verified_at" = COALESCE(r.best_verified_at, p."last_verified_at")
FROM ranked r
WHERE p."id" = r.keep_id AND p."id" = r."id";

DELETE FROM "platform_accounts" p
USING (
  SELECT
    "id",
    FIRST_VALUE("id") OVER (
      PARTITION BY "user_id", "platform_id", lower(trim("email"))
      ORDER BY
        CASE WHEN "status" = 'verified' THEN 0 WHEN "status" = 'configured' THEN 1 ELSE 2 END ASC,
        "last_verified_at" DESC NULLS LAST,
        "updated_at" DESC,
        "created_at" ASC,
        "id" ASC
    ) AS keep_id
  FROM "platform_accounts"
  WHERE "email" IS NOT NULL AND trim("email") <> ''
) dup
WHERE p."id" = dup."id" AND dup."id" <> dup.keep_id;

UPDATE "platform_accounts"
SET "normalized_email" = lower(trim("email"))
WHERE "email" IS NOT NULL AND trim("email") <> '';

-- Set one default Google account per user
WITH first_google AS (
  SELECT DISTINCT ON ("user_id") "id"
  FROM "platform_accounts"
  WHERE "platform_id" = 'google'
  ORDER BY "user_id", CASE WHEN "status" = 'verified' THEN 0 ELSE 1 END, "last_verified_at" DESC NULLS LAST, "updated_at" DESC, "created_at" ASC
)
UPDATE "platform_accounts" p
SET "is_default" = true
FROM first_google fg
WHERE p."id" = fg."id";

CREATE UNIQUE INDEX "platform_accounts_user_id_platform_id_normalized_email_key"
  ON "platform_accounts"("user_id", "platform_id", "normalized_email");

-- Add user scoping and uniqueness columns to products, campaigns, and use_cases
ALTER TABLE "products" ADD COLUMN "user_id" TEXT;
ALTER TABLE "products" ADD COLUMN "normalized_name" TEXT NOT NULL DEFAULT '';
ALTER TABLE "products" ADD COLUMN "normalized_website" TEXT NOT NULL DEFAULT '';

ALTER TABLE "campaigns" ADD COLUMN "user_id" TEXT;
ALTER TABLE "use_cases" ADD COLUMN "user_id" TEXT;

CREATE INDEX "products_user_id_updated_at_id_idx" ON "products"("user_id", "updated_at" DESC, "id");
CREATE INDEX "campaigns_user_id_updated_at_id_idx" ON "campaigns"("user_id", "updated_at" DESC, "id");
CREATE INDEX "use_cases_user_id_name_id_idx" ON "use_cases"("user_id", "name", "id");

ALTER TABLE "products"
  ADD CONSTRAINT "products_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "campaigns"
  ADD CONSTRAINT "campaigns_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "use_cases"
  ADD CONSTRAINT "use_cases_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Enforce unique product name and unique website URL per user workspace (when non-empty)
CREATE UNIQUE INDEX "products_user_normalized_name_key"
  ON "products"(COALESCE("user_id", '__global__'), "normalized_name")
  WHERE "normalized_name" <> '';

CREATE UNIQUE INDEX "products_user_normalized_website_key"
  ON "products"(COALESCE("user_id", '__global__'), "normalized_website")
  WHERE "normalized_website" <> '';
