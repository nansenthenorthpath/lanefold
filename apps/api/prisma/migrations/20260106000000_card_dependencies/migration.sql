CREATE TABLE card_dependencies (
  blocker_id uuid NOT NULL,
  blocked_id uuid NOT NULL,
  board_id   uuid NOT NULL,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CONSTRAINT card_dependencies_not_self CHECK (blocker_id <> blocked_id),
  CONSTRAINT card_dependencies_blocker_same_board FOREIGN KEY (blocker_id, board_id)
    REFERENCES cards (id, board_id) ON DELETE CASCADE,
  CONSTRAINT card_dependencies_blocked_same_board FOREIGN KEY (blocked_id, board_id)
    REFERENCES cards (id, board_id) ON DELETE CASCADE
);

CREATE INDEX card_dependencies_blocked_idx ON card_dependencies (blocked_id);
CREATE INDEX card_dependencies_board_idx ON card_dependencies (board_id);
