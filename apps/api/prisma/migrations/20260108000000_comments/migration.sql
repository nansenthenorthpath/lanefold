CREATE TABLE comments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id      uuid NOT NULL,
  board_id     uuid NOT NULL,
  author_id    uuid REFERENCES users (id) ON DELETE SET NULL,
  system_label text,
  body         text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  edited_at    timestamptz,
  CONSTRAINT comments_body_length CHECK (length(btrim(body)) BETWEEN 1 AND 5000),
  CONSTRAINT comments_has_author CHECK (author_id IS NOT NULL OR system_label IS NOT NULL),
  CONSTRAINT comments_card_same_board FOREIGN KEY (card_id, board_id)
    REFERENCES cards (id, board_id) ON DELETE CASCADE
);

CREATE INDEX comments_card_created_idx ON comments (card_id, created_at, id);

CREATE TABLE comment_mentions (
  comment_id uuid NOT NULL REFERENCES comments (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL,
  board_id   uuid NOT NULL,
  PRIMARY KEY (comment_id, user_id),
  CONSTRAINT comment_mentions_member FOREIGN KEY (board_id, user_id)
    REFERENCES board_members (board_id, user_id) ON DELETE CASCADE
);

CREATE INDEX comment_mentions_user_idx ON comment_mentions (user_id, comment_id);
