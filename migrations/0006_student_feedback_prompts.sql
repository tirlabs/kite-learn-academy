-- Record each feedback prompt milestone once per learner account.
CREATE TABLE IF NOT EXISTS student_feedback_prompts (
    user_id TEXT NOT NULL,
    milestone INTEGER NOT NULL CHECK (milestone IN (5, 15, 30, 50, 70, 90)),
    prompted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (user_id, milestone),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
