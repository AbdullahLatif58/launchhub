-- Preserve legacy workspace ownership while making authenticated ownership strict.
WITH owner AS (
  SELECT "id" FROM "users" ORDER BY "created_at" ASC, "id" ASC LIMIT 1
)
UPDATE "products" SET "user_id" = (SELECT "id" FROM owner) WHERE "user_id" IS NULL AND EXISTS (SELECT 1 FROM owner);

WITH owner AS (
  SELECT "id" FROM "users" ORDER BY "created_at" ASC, "id" ASC LIMIT 1
)
UPDATE "campaigns" SET "user_id" = (SELECT "id" FROM owner) WHERE "user_id" IS NULL AND EXISTS (SELECT 1 FROM owner);

WITH owner AS (
  SELECT "id" FROM "users" ORDER BY "created_at" ASC, "id" ASC LIMIT 1
)
UPDATE "use_cases" SET "user_id" = (SELECT "id" FROM owner) WHERE "user_id" IS NULL AND EXISTS (SELECT 1 FROM owner);

-- Resolve account ownership from the product, campaign or account reference;
-- unlinked legacy jobs belong to the original (oldest) workspace account.
WITH owner AS (
  SELECT "id" FROM "users" ORDER BY "created_at" ASC, "id" ASC LIMIT 1
)
UPDATE "jobs" AS j
SET "user_id" = COALESCE(
  (SELECT p."user_id" FROM "products" AS p WHERE p."id" = j."product_id"),
  (SELECT c."user_id" FROM "campaigns" AS c WHERE c."id" = j."campaign_id"),
  (SELECT a."user_id" FROM "platform_accounts" AS a WHERE a."id" = j."platform_account_id"),
  owner."id"
)
FROM owner
WHERE j."user_id" IS NULL;

WITH owner AS (
  SELECT "id" FROM "users" ORDER BY "created_at" ASC, "id" ASC LIMIT 1
)
UPDATE "workflow_batches" AS b
SET "user_id" = COALESCE((SELECT p."user_id" FROM "products" AS p WHERE p."id" = b."product_id"), owner."id")
FROM owner
WHERE b."user_id" IS NULL;

-- Select one authoritative reusable Google preference per user/email. Prefer
-- verified entries and retain the newest verification metadata and default.
CREATE TEMP TABLE "launchhub_google_account_merge" AS
WITH ranked AS (
  SELECT
    "id", "user_id", "status", "last_verified_at", "is_default", lower(trim("email")) AS "normalized_email",
    first_value("id") OVER (
      PARTITION BY "user_id", lower(trim("email"))
      ORDER BY CASE WHEN "status" = 'verified' THEN 0 ELSE 1 END,
        "last_verified_at" DESC NULLS LAST, "is_default" DESC,
        "updated_at" DESC, "created_at" ASC, "id" ASC
    ) AS "keep_id",
    row_number() OVER (
      PARTITION BY "user_id", lower(trim("email"))
      ORDER BY CASE WHEN "status" = 'verified' THEN 0 ELSE 1 END,
        "last_verified_at" DESC NULLS LAST, "is_default" DESC,
        "updated_at" DESC, "created_at" ASC, "id" ASC
    ) AS "rank"
  FROM "platform_accounts"
  WHERE "platform_id" = 'google' AND "auth_mode" = 'google'
    AND "email" IS NOT NULL AND trim("email") <> ''
)
SELECT * FROM ranked;

UPDATE "platform_accounts" AS keep
SET
  "email" = groups."normalized_email",
  "normalized_email" = groups."normalized_email",
  "status" = CASE WHEN groups."verified" THEN 'verified' ELSE groups."keep_status" END,
  "last_verified_at" = groups."last_verified_at",
  "is_default" = groups."is_default",
  "updated_at" = now()
FROM (
  SELECT "keep_id", "normalized_email",
    bool_or("status" = 'verified') AS "verified",
    max("status") FILTER (WHERE "rank" = 1) AS "keep_status",
    max("last_verified_at") AS "last_verified_at",
    bool_or("is_default") AS "is_default"
  FROM "launchhub_google_account_merge"
  GROUP BY "keep_id", "normalized_email"
) AS groups
WHERE keep."id" = groups."keep_id";

-- Repoint queue records and historical run snapshots before removing duplicates.
UPDATE "jobs" AS j
SET "platform_account_id" = m."keep_id"
FROM "launchhub_google_account_merge" AS m
WHERE j."platform_account_id" = m."id" AND m."id" <> m."keep_id";

UPDATE "recorder_snapshots" AS s
SET "payload" = jsonb_set(
  s."payload", '{runs}',
  (
    SELECT COALESCE(jsonb_object_agg(r.key,
      CASE WHEN m."id" IS NOT NULL
        THEN jsonb_set(r.value, '{platformAccountId}', to_jsonb(m."keep_id"), true)
        ELSE r.value END
    ), '{}'::jsonb)
    FROM jsonb_each(COALESCE(s."payload"->'runs', '{}'::jsonb)) AS r
    LEFT JOIN "launchhub_google_account_merge" AS m
      ON m."id" = r.value->>'platformAccountId' AND m."id" <> m."keep_id"
  ), true
)
WHERE jsonb_typeof(s."payload"->'runs') = 'object'
  AND EXISTS (
    SELECT 1 FROM jsonb_each(s."payload"->'runs') AS r
    JOIN "launchhub_google_account_merge" AS m
      ON m."id" = r.value->>'platformAccountId' AND m."id" <> m."keep_id"
  );

DELETE FROM "platform_accounts" AS duplicate
USING "launchhub_google_account_merge" AS m
WHERE duplicate."id" = m."id" AND m."id" <> m."keep_id";

DROP TABLE "launchhub_google_account_merge";

UPDATE "platform_accounts"
SET "normalized_email" = lower(trim("email"))
WHERE "email" IS NOT NULL AND trim("email") <> '';

-- Preserve a single default even if older account rows had multiple flags.
WITH ranked AS (
  SELECT "id", row_number() OVER (
    PARTITION BY "user_id" ORDER BY "is_default" DESC,
      CASE WHEN "status" = 'verified' THEN 0 ELSE 1 END,
      "last_verified_at" DESC NULLS LAST, "updated_at" DESC, "created_at" ASC, "id" ASC
  ) AS "rank"
  FROM "platform_accounts" WHERE "platform_id" = 'google' AND "auth_mode" = 'google'
)
UPDATE "platform_accounts" AS p SET "is_default" = ranked."rank" = 1
FROM ranked WHERE p."id" = ranked."id";

CREATE UNIQUE INDEX "users_normalized_email_key"
  ON "users" (lower(trim("email")));

CREATE UNIQUE INDEX "platform_accounts_user_google_normalized_email_key"
  ON "platform_accounts" ("user_id", "normalized_email")
  WHERE "platform_id" = 'google' AND "auth_mode" = 'google' AND "normalized_email" IS NOT NULL;

CREATE UNIQUE INDEX "platform_accounts_user_one_default_google_key"
  ON "platform_accounts" ("user_id")
  WHERE "platform_id" = 'google' AND "auth_mode" = 'google' AND "is_default" = true;

-- Give old recorder runs an owner. The audit confirmed these unowned runs
-- predate all but the original workspace account; preserve them under it.
WITH owner AS (
  SELECT "id" FROM "users" ORDER BY "created_at" ASC, "id" ASC LIMIT 1
)
UPDATE "recorder_snapshots" AS s
SET "payload" = jsonb_set(
  s."payload", '{runs}',
  (
    SELECT COALESCE(jsonb_object_agg(r.key,
      CASE WHEN r.value->>'ownerUserId' IS NULL
        THEN jsonb_set(r.value, '{ownerUserId}', to_jsonb(owner."id"), true)
        ELSE r.value END
    ), '{}'::jsonb)
    FROM jsonb_each(COALESCE(s."payload"->'runs', '{}'::jsonb)) AS r
  ), true
)
FROM owner
WHERE jsonb_typeof(s."payload"->'runs') = 'object'
  AND EXISTS (
    SELECT 1 FROM jsonb_each(s."payload"->'runs') AS r
    WHERE r.value->>'ownerUserId' IS NULL
  );
