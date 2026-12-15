DELETE FROM email_verification_tokens;

ALTER TABLE email_verification_tokens DROP CONSTRAINT email_verification_tokens_hash_unique;
ALTER TABLE email_verification_tokens ADD COLUMN attempts integer NOT NULL DEFAULT 0;
ALTER TABLE email_verification_tokens ADD CONSTRAINT email_verification_tokens_attempts_nonnegative CHECK (attempts >= 0);
