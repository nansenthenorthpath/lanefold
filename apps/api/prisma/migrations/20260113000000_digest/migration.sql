ALTER TABLE users
  ADD COLUMN time_zone text NOT NULL DEFAULT 'Europe/Kyiv',
  ADD COLUMN locale text NOT NULL DEFAULT 'uk',
  ADD COLUMN digest_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN next_digest_at timestamptz,
  ADD COLUMN next_digest_zone text,
  ADD CONSTRAINT users_locale_check CHECK (locale IN ('uk', 'en'));

CREATE INDEX users_next_digest_idx ON users (next_digest_at) WHERE digest_enabled;

CREATE TYPE digest_status AS ENUM ('SENT', 'EMPTY', 'SKIPPED', 'FAILED');

CREATE TABLE digest_log (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  local_date date NOT NULL,
  time_zone text NOT NULL,
  status digest_status NOT NULL,
  due_today integer NOT NULL DEFAULT 0,
  overdue integer NOT NULL DEFAULT 0,
  mentions integer NOT NULL DEFAULT 0,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, local_date)
);
