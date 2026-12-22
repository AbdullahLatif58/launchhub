CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, website TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL CHECK(json_valid(details)), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS products_name_idx ON products(name COLLATE NOCASE, id);
CREATE INDEX IF NOT EXISTS products_updated_idx ON products(updated_at DESC, id);
CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS campaigns_updated_idx ON campaigns(updated_at DESC, id);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, campaign_id TEXT REFERENCES campaigns(id) ON DELETE RESTRICT,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  recipe_id TEXT NOT NULL, recipe_revision INTEGER NOT NULL, recipe_name TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  status TEXT NOT NULL CHECK(status IN ('queued','dispatching','active','finished','skipped','cancelled','attention')),
  run_id TEXT UNIQUE, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, error TEXT,
  UNIQUE(campaign_id, product_id, recipe_id)
);
CREATE INDEX IF NOT EXISTS jobs_queue_idx ON jobs(status,created_at,id);
CREATE INDEX IF NOT EXISTS jobs_campaign_idx ON jobs(campaign_id,created_at,id);
CREATE INDEX IF NOT EXISTS jobs_product_idx ON jobs(product_id);
CREATE UNIQUE INDEX IF NOT EXISTS jobs_single_active_idx ON jobs((1)) WHERE status IN ('dispatching','active');
CREATE TABLE IF NOT EXISTS imported_drafts (recipe_id TEXT PRIMARY KEY, product_id TEXT NOT NULL);
