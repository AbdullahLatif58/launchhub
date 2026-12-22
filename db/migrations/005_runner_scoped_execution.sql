ALTER TABLE jobs ADD COLUMN user_id TEXT;
ALTER TABLE jobs ADD COLUMN runner_id TEXT;
UPDATE jobs SET user_id=COALESCE(json_extract(payload,'$.userId'),'local') WHERE user_id IS NULL;

DROP INDEX IF EXISTS jobs_single_active_idx;
CREATE INDEX IF NOT EXISTS jobs_user_runner_status_idx ON jobs(user_id,runner_id,status,created_at,id);
CREATE UNIQUE INDEX IF NOT EXISTS jobs_one_active_per_runner_idx
  ON jobs(COALESCE(user_id,'local'),COALESCE(runner_id,'local-runner'))
  WHERE status IN ('dispatching','active');

ALTER TABLE queue_controls RENAME TO queue_controls_v4;
CREATE TABLE queue_controls (
  user_id TEXT NOT NULL,
  runner_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'paused',
  manual_paused INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(user_id,runner_id)
);
INSERT INTO queue_controls(user_id,runner_id,status,manual_paused,updated_at)
  SELECT user_id,'__default__',status,0,updated_at FROM queue_controls_v4;
DROP TABLE queue_controls_v4;
