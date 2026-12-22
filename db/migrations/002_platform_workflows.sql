CREATE TABLE IF NOT EXISTS workflow_batches (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('queued','running','completed','failed','partial')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS workflow_batches_product_idx ON workflow_batches(product_id,created_at DESC);
CREATE TABLE IF NOT EXISTS workflow_executions (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES workflow_batches(id) ON DELETE CASCADE,
  job_id TEXT UNIQUE REFERENCES jobs(id) ON DELETE SET NULL,
  platform_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('queued','active','completed','verified','pending_verification','failed','skipped','cancelled')),
  errors TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(errors)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(batch_id,platform_id)
);
CREATE INDEX IF NOT EXISTS workflow_executions_batch_idx ON workflow_executions(batch_id,status);
