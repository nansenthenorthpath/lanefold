ALTER TABLE users ADD COLUMN email_verified_at timestamptz;

UPDATE users SET email_verified_at = now();

CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email));

CREATE TABLE email_verification_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT email_verification_tokens_hash_unique UNIQUE (token_hash),
  CONSTRAINT email_verification_tokens_hash_length CHECK (length(token_hash) = 64),
  CONSTRAINT email_verification_tokens_expiry_after_creation CHECK (expires_at > created_at)
);

CREATE INDEX email_verification_tokens_user_idx ON email_verification_tokens (user_id, created_at DESC);
