-- Existing shared records stay unclaimed and invisible to the student API.
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS user_id UUID;
CREATE INDEX IF NOT EXISTS assignments_user_due_idx ON assignments (user_id, due);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assignments_owner_required'
    AND conrelid = 'assignments'::regclass) THEN
    ALTER TABLE assignments ADD CONSTRAINT assignments_owner_required
      CHECK (user_id IS NOT NULL) NOT VALID;
  END IF;
END $$;
-- NOT VALID preserves old records but enforces ownership on every new write.
-- Counts only: no AI prompts or responses are stored.
CREATE TABLE IF NOT EXISTS assistant_usage (
  user_id UUID NOT NULL,
  usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
  requests INTEGER NOT NULL DEFAULT 0 CHECK (requests >= 0),
  PRIMARY KEY (user_id, usage_date)
);
