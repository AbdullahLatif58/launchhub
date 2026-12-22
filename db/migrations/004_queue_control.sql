CREATE TABLE IF NOT EXISTS queue_controls (
  user_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'paused',
  updated_at TEXT NOT NULL
);
