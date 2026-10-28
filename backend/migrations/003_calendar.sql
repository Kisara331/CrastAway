-- Opt-in only: applied when CALENDAR_ENABLED=true. No existing rows are changed.
CREATE TABLE IF NOT EXISTS calendar_accounts (
  user_id UUID PRIMARY KEY,
  preferences JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS calendar_events (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  data JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS calendar_events_owner ON calendar_events(user_id);
CREATE TABLE IF NOT EXISTS calendar_sessions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  assignment_id UUID NOT NULL,
  title TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL CHECK (ends_at > starts_at),
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','active','completed','missed','canceled')),
  actual_start TIMESTAMPTZ,
  actual_end TIMESTAMPTZ,
  reason TEXT NOT NULL
);
-- No cascading foreign key: historical sessions survive assignment deletion.
CREATE INDEX IF NOT EXISTS calendar_sessions_owner_time ON calendar_sessions(user_id, starts_at);
CREATE TABLE IF NOT EXISTS calendar_proposals (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  snapshot TEXT NOT NULL,
  data JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS calendar_proposals_owner ON calendar_proposals(user_id);
