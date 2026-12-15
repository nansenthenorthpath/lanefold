CREATE TYPE automation_run_status AS ENUM ('QUEUED', 'RUNNING', 'SUCCESS', 'FAILED', 'SKIPPED');

CREATE TABLE automation_rules (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id   uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  name       text NOT NULL,
  enabled    boolean NOT NULL DEFAULT true,
  trigger    jsonb NOT NULL,
  conditions jsonb NOT NULL DEFAULT '[]'::jsonb,
  actions    jsonb NOT NULL,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT automation_rules_name_length CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  CONSTRAINT automation_rules_actions_not_empty CHECK (jsonb_typeof(actions) = 'array' AND jsonb_array_length(actions) > 0),
  CONSTRAINT automation_rules_conditions_array CHECK (jsonb_typeof(conditions) = 'array')
);

CREATE INDEX automation_rules_board_enabled_idx ON automation_rules (board_id) WHERE enabled;

CREATE TABLE automation_runs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id      uuid REFERENCES automation_rules (id) ON DELETE SET NULL,
  board_id     uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  card_id      uuid REFERENCES cards (id) ON DELETE SET NULL,
  card_title   text,
  rule_name    text NOT NULL,
  rule         jsonb NOT NULL,
  trigger_type text NOT NULL,
  event_key    text NOT NULL,
  depth        integer NOT NULL DEFAULT 0,
  status       automation_run_status NOT NULL DEFAULT 'QUEUED',
  attempts     integer NOT NULL DEFAULT 0,
  error        text,
  results      jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now(),
  started_at   timestamptz,
  finished_at  timestamptz,
  CONSTRAINT automation_runs_unique_event UNIQUE (rule_id, event_key),
  CONSTRAINT automation_runs_depth_not_negative CHECK (depth >= 0)
);

CREATE INDEX automation_runs_board_idx ON automation_runs (board_id, created_at DESC, id DESC);
CREATE INDEX automation_runs_rule_idx ON automation_runs (rule_id, created_at DESC, id DESC);
CREATE INDEX automation_runs_queued_idx ON automation_runs (created_at) WHERE status = 'QUEUED';
