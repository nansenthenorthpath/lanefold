CREATE TYPE board_role AS ENUM ('OWNER', 'EDITOR', 'VIEWER');
CREATE TYPE card_priority AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');
CREATE TYPE custom_field_type AS ENUM ('TEXT', 'NUMBER', 'SELECT', 'DATE');

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  name          text NOT NULL,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_unique UNIQUE (email),
  CONSTRAINT users_email_lowercase CHECK (email = lower(email)),
  CONSTRAINT users_name_not_blank CHECK (length(btrim(name)) > 0)
);

CREATE TABLE boards (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT boards_name_length CHECK (length(btrim(name)) BETWEEN 1 AND 120)
);

CREATE TABLE board_members (
  board_id   uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role       board_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, user_id)
);

CREATE UNIQUE INDEX board_members_one_owner ON board_members (board_id) WHERE role = 'OWNER';
CREATE INDEX board_members_user_idx ON board_members (user_id);

CREATE TABLE columns (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id   uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  name       text NOT NULL,
  position   text COLLATE "C" NOT NULL,
  wip_limit  integer,
  card_count integer NOT NULL DEFAULT 0,
  is_done    boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT columns_name_length CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT columns_wip_positive CHECK (wip_limit IS NULL OR wip_limit > 0),
  CONSTRAINT columns_count_not_negative CHECK (card_count >= 0),
  CONSTRAINT columns_within_wip CHECK (wip_limit IS NULL OR card_count <= wip_limit),
  CONSTRAINT columns_board_position_unique UNIQUE (board_id, position),
  CONSTRAINT columns_id_board_unique UNIQUE (id, board_id)
);

CREATE TABLE labels (
  id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  name     text NOT NULL,
  color    text NOT NULL,
  CONSTRAINT labels_name_length CHECK (length(btrim(name)) BETWEEN 1 AND 40),
  CONSTRAINT labels_color_format CHECK (color ~ '^#[0-9a-fA-F]{3,8}$'),
  CONSTRAINT labels_id_board_unique UNIQUE (id, board_id)
);

CREATE UNIQUE INDEX labels_board_name_unique ON labels (board_id, lower(name));

CREATE TABLE cards (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id    uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  column_id   uuid,
  title       text NOT NULL,
  description text NOT NULL DEFAULT '',
  position    text COLLATE "C" NOT NULL,
  assignee_id uuid,
  priority    card_priority NOT NULL DEFAULT 'MEDIUM',
  deadline    timestamptz,
  custom      jsonb NOT NULL DEFAULT '{}'::jsonb,
  version     integer NOT NULL DEFAULT 1,
  archived_at timestamptz,
  external_id text,
  created_by  uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cards_title_length CHECK (length(btrim(title)) BETWEEN 1 AND 300),
  CONSTRAINT cards_position_not_empty CHECK (position <> ''),
  CONSTRAINT cards_version_positive CHECK (version >= 1),
  CONSTRAINT cards_custom_is_object CHECK (jsonb_typeof(custom) = 'object'),
  CONSTRAINT cards_column_unless_archived CHECK (archived_at IS NOT NULL OR column_id IS NOT NULL),
  CONSTRAINT cards_column_position_unique UNIQUE (column_id, position),
  CONSTRAINT cards_id_board_unique UNIQUE (id, board_id),
  CONSTRAINT cards_column_same_board FOREIGN KEY (column_id, board_id)
    REFERENCES columns (id, board_id) ON DELETE SET NULL (column_id),
  CONSTRAINT cards_assignee_is_member FOREIGN KEY (board_id, assignee_id)
    REFERENCES board_members (board_id, user_id) ON DELETE SET NULL (assignee_id)
);

CREATE UNIQUE INDEX cards_board_external_id_unique ON cards (board_id, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX cards_board_updated_idx ON cards (board_id, updated_at DESC, id DESC) WHERE archived_at IS NULL;
CREATE INDEX cards_assignee_idx ON cards (assignee_id) WHERE assignee_id IS NOT NULL;
CREATE INDEX cards_deadline_idx ON cards (deadline) WHERE deadline IS NOT NULL AND archived_at IS NULL;

CREATE TABLE card_labels (
  card_id  uuid NOT NULL,
  label_id uuid NOT NULL,
  board_id uuid NOT NULL,
  PRIMARY KEY (card_id, label_id),
  CONSTRAINT card_labels_card_same_board FOREIGN KEY (card_id, board_id)
    REFERENCES cards (id, board_id) ON DELETE CASCADE,
  CONSTRAINT card_labels_label_same_board FOREIGN KEY (label_id, board_id)
    REFERENCES labels (id, board_id) ON DELETE CASCADE
);

CREATE INDEX card_labels_label_idx ON card_labels (label_id);

CREATE TABLE custom_fields (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id   uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  key        text NOT NULL,
  name       text NOT NULL,
  type       custom_field_type NOT NULL,
  options    jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT custom_fields_key_format CHECK (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  CONSTRAINT custom_fields_name_length CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  CONSTRAINT custom_fields_board_key_unique UNIQUE (board_id, key),
  CONSTRAINT custom_fields_options_match_type CHECK (
    (type = 'SELECT' AND options IS NOT NULL AND jsonb_typeof(options) = 'array' AND jsonb_array_length(options) > 0)
    OR (type <> 'SELECT' AND options IS NULL)
  )
);

CREATE TABLE card_activity (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id    uuid NOT NULL,
  board_id   uuid NOT NULL,
  actor_id   uuid REFERENCES users (id) ON DELETE SET NULL,
  kind       text NOT NULL,
  changes    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT card_activity_kind_format CHECK (kind ~ '^[a-z_]+$'),
  CONSTRAINT card_activity_card_same_board FOREIGN KEY (card_id, board_id)
    REFERENCES cards (id, board_id) ON DELETE CASCADE
);

CREATE INDEX card_activity_card_idx ON card_activity (card_id, created_at DESC, id DESC);

CREATE FUNCTION cards_maintain_column_count() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_column uuid;
  new_column uuid;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.archived_at IS NULL THEN
    old_column := OLD.column_id;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.archived_at IS NULL THEN
    new_column := NEW.column_id;
  END IF;

  IF old_column IS NOT DISTINCT FROM new_column THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Lock columns in id order so concurrent cross moves cannot deadlock.
  IF old_column IS NOT NULL AND (new_column IS NULL OR old_column < new_column) THEN
    UPDATE columns SET card_count = card_count - 1 WHERE id = old_column;
    IF new_column IS NOT NULL THEN
      UPDATE columns SET card_count = card_count + 1 WHERE id = new_column;
    END IF;
  ELSE
    IF new_column IS NOT NULL THEN
      UPDATE columns SET card_count = card_count + 1 WHERE id = new_column;
    END IF;
    IF old_column IS NOT NULL THEN
      UPDATE columns SET card_count = card_count - 1 WHERE id = old_column;
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER cards_column_count
AFTER INSERT OR UPDATE OF column_id, archived_at OR DELETE ON cards
FOR EACH ROW EXECUTE FUNCTION cards_maintain_column_count();
