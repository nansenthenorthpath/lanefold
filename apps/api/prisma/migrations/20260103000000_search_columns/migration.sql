ALTER TABLE cards
  ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('lanefold_search'::regconfig, title), 'A')
    || setweight(to_tsvector('lanefold_search'::regconfig, description), 'B')
  ) STORED,
  ADD COLUMN search_text text GENERATED ALWAYS AS (lower(title) || ' ' || lower(description)) STORED;

CREATE INDEX cards_search_vector_idx ON cards USING gin (search_vector);
CREATE INDEX cards_search_text_trgm_idx ON cards USING gin (search_text gin_trgm_ops);
CREATE INDEX cards_title_trgm_idx ON cards USING gin ((lower(title)) gin_trgm_ops);
CREATE INDEX cards_custom_idx ON cards USING gin (custom jsonb_path_ops);
CREATE INDEX cards_board_assignee_idx ON cards (board_id, assignee_id) WHERE archived_at IS NULL;
CREATE INDEX cards_board_priority_idx ON cards (board_id, priority) WHERE archived_at IS NULL;
CREATE INDEX cards_board_deadline_idx ON cards (board_id, deadline) WHERE archived_at IS NULL AND deadline IS NOT NULL;
