CREATE TYPE notification_kind AS ENUM ('MENTION', 'ASSIGNED', 'CARD_CHANGED', 'SYSTEM');

CREATE TABLE notifications (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  board_id     uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  card_id      uuid,
  kind         notification_kind NOT NULL,
  actor_id     uuid REFERENCES users (id) ON DELETE SET NULL,
  window_start timestamptz NOT NULL,
  event_count  integer NOT NULL DEFAULT 1,
  summary      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  read_at      timestamptz,
  CONSTRAINT notifications_count_positive CHECK (event_count >= 1),
  CONSTRAINT notifications_card_same_board FOREIGN KEY (card_id, board_id)
    REFERENCES cards (id, board_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX notifications_group_idx
  ON notifications (user_id, card_id, kind, window_start)
  WHERE card_id IS NOT NULL AND kind <> 'MENTION';

CREATE UNIQUE INDEX notifications_mention_idx
  ON notifications ((summary ->> 'commentId'), user_id)
  WHERE kind = 'MENTION';

CREATE INDEX notifications_user_recent_idx ON notifications (user_id, updated_at DESC, id DESC);
CREATE INDEX notifications_user_unread_idx ON notifications (user_id) WHERE read_at IS NULL;
