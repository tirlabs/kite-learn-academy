-- Optional learner engagement emails. Existing users remain opted out.
ALTER TABLE users ADD COLUMN email_learning_opt_in INTEGER NOT NULL DEFAULT 0
  CHECK (email_learning_opt_in IN (0, 1));
ALTER TABLE users ADD COLUMN email_learning_opt_in_at TEXT;

CREATE TABLE IF NOT EXISTS email_unsubscribe_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_email_unsubscribe_tokens_user
  ON email_unsubscribe_tokens(user_id);

CREATE TABLE IF NOT EXISTS email_notification_log (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  notification_key TEXT NOT NULL,
  notification_type TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  resend_id TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE(user_id, notification_key)
);
CREATE INDEX IF NOT EXISTS idx_email_notification_log_sent
  ON email_notification_log(sent_at);
CREATE INDEX IF NOT EXISTS idx_email_notification_log_user_sent
  ON email_notification_log(user_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_email_learning_opt_in
  ON users(email_learning_opt_in, email_verified, status);
