-- Additive: preserves all existing rows and ownership rules.
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS subtasks JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE assistant_usage ADD COLUMN IF NOT EXISTS last_request_at TIMESTAMPTZ;
