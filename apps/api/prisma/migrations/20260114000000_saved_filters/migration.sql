CREATE TABLE saved_filters (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id   uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name       text NOT NULL,
  query      jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT saved_filters_name_length CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  CONSTRAINT saved_filters_query_object CHECK (jsonb_typeof(query) = 'object'),
  CONSTRAINT saved_filters_unique_name UNIQUE (board_id, user_id, name)
);

CREATE INDEX saved_filters_owner_idx ON saved_filters (board_id, user_id, created_at);
