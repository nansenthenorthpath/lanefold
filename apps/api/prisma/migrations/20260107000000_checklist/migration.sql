ALTER TABLE cards
  ADD COLUMN checklist_total integer NOT NULL DEFAULT 0,
  ADD COLUMN checklist_done integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT cards_checklist_counts CHECK (checklist_total >= 0 AND checklist_done BETWEEN 0 AND checklist_total);

CREATE TABLE checklist_items (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id    uuid NOT NULL,
  board_id   uuid NOT NULL,
  text       text NOT NULL,
  done       boolean NOT NULL DEFAULT false,
  position   text COLLATE "C" NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT checklist_items_text_length CHECK (length(btrim(text)) BETWEEN 1 AND 300),
  CONSTRAINT checklist_items_position_not_empty CHECK (position <> ''),
  CONSTRAINT checklist_items_card_position_unique UNIQUE (card_id, position),
  CONSTRAINT checklist_items_card_same_board FOREIGN KEY (card_id, board_id)
    REFERENCES cards (id, board_id) ON DELETE CASCADE
);

CREATE FUNCTION checklist_items_sync() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target uuid := COALESCE(NEW.card_id, OLD.card_id);
BEGIN
  UPDATE cards
  SET checklist_total = (SELECT count(*) FROM checklist_items WHERE card_id = target),
      checklist_done = (SELECT count(*) FROM checklist_items WHERE card_id = target AND done)
  WHERE id = target;
  RETURN NULL;
END;
$$;

CREATE TRIGGER checklist_items_sync
  AFTER INSERT OR UPDATE OF done OR DELETE ON checklist_items
  FOR EACH ROW EXECUTE FUNCTION checklist_items_sync();

CREATE INDEX cards_open_checklist_idx ON cards (board_id)
  WHERE archived_at IS NULL AND checklist_done < checklist_total;
