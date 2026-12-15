CREATE INDEX IF NOT EXISTS cards_facets_idx ON cards (board_id)
  INCLUDE (assignee_id, priority, label_ids, created_at, deadline, custom)
  WHERE archived_at IS NULL;
