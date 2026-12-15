ALTER TABLE cards ADD COLUMN label_ids uuid[] NOT NULL DEFAULT '{}';

UPDATE cards SET label_ids = linked.ids
FROM (SELECT card_id, array_agg(label_id ORDER BY label_id) AS ids FROM card_labels GROUP BY card_id) AS linked
WHERE cards.id = linked.card_id;

CREATE INDEX cards_label_ids_idx ON cards USING gin (label_ids);

CREATE FUNCTION card_labels_sync() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target uuid := COALESCE(NEW.card_id, OLD.card_id);
BEGIN
  UPDATE cards
  SET label_ids = COALESCE((SELECT array_agg(label_id ORDER BY label_id) FROM card_labels WHERE card_id = target), '{}')
  WHERE id = target;
  RETURN NULL;
END;
$$;

CREATE TRIGGER card_labels_sync
  AFTER INSERT OR DELETE ON card_labels
  FOR EACH ROW EXECUTE FUNCTION card_labels_sync();
