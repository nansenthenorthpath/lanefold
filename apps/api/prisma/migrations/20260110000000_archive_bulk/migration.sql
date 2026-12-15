ALTER TABLE card_activity ADD COLUMN source text;

CREATE TYPE bulk_status AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED');

CREATE TABLE bulk_jobs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id    uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  actor_id    uuid REFERENCES users (id) ON DELETE SET NULL,
  action      jsonb NOT NULL,
  status      bulk_status NOT NULL DEFAULT 'QUEUED',
  total       integer NOT NULL DEFAULT 0,
  processed   integer NOT NULL DEFAULT 0,
  changed     integer NOT NULL DEFAULT 0,
  skipped     integer NOT NULL DEFAULT 0,
  error       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  started_at  timestamptz,
  finished_at timestamptz,
  CONSTRAINT bulk_jobs_counts CHECK (processed >= 0 AND changed + skipped <= processed AND processed <= total)
);

CREATE INDEX bulk_jobs_board_idx ON bulk_jobs (board_id, created_at DESC);

CREATE TABLE bulk_job_items (
  job_id  uuid NOT NULL REFERENCES bulk_jobs (id) ON DELETE CASCADE,
  seq     integer NOT NULL,
  card_id uuid NOT NULL,
  status  text NOT NULL DEFAULT 'pending',
  reason  text,
  PRIMARY KEY (job_id, seq),
  CONSTRAINT bulk_job_items_status CHECK (status IN ('pending', 'changed', 'skipped'))
);

CREATE INDEX bulk_job_items_status_idx ON bulk_job_items (job_id, status, seq);
