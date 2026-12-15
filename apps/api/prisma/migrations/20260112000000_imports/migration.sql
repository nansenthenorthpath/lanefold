CREATE TYPE import_status AS ENUM ('UPLOADED', 'QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED', 'ROLLED_BACK');

CREATE TABLE imports (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id       uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  actor_id       uuid REFERENCES users (id) ON DELETE SET NULL,
  filename       text NOT NULL,
  path           text NOT NULL,
  size_bytes     bigint NOT NULL,
  delimiter      text NOT NULL DEFAULT ',',
  headers        jsonb NOT NULL DEFAULT '[]'::jsonb,
  mapping        jsonb,
  update_existing boolean NOT NULL DEFAULT false,
  default_column_id uuid,
  status         import_status NOT NULL DEFAULT 'UPLOADED',
  cancel_mode    text,
  total_rows     integer,
  processed_rows integer NOT NULL DEFAULT 0,
  created_count  integer NOT NULL DEFAULT 0,
  updated_count  integer NOT NULL DEFAULT 0,
  unchanged_count integer NOT NULL DEFAULT 0,
  failed_count   integer NOT NULL DEFAULT 0,
  error          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  started_at     timestamptz,
  finished_at    timestamptz,
  CONSTRAINT imports_cancel_mode CHECK (cancel_mode IS NULL OR cancel_mode IN ('keep', 'rollback'))
);

CREATE INDEX imports_board_idx ON imports (board_id, created_at DESC);

CREATE TABLE import_errors (
  import_id uuid NOT NULL REFERENCES imports (id) ON DELETE CASCADE,
  id        bigserial,
  row_number integer NOT NULL,
  field     text NOT NULL,
  reason    text NOT NULL,
  raw       jsonb NOT NULL,
  PRIMARY KEY (import_id, id)
);

ALTER TABLE cards ADD COLUMN import_id uuid REFERENCES imports (id) ON DELETE SET NULL;
CREATE INDEX cards_import_idx ON cards (import_id) WHERE import_id IS NOT NULL;
