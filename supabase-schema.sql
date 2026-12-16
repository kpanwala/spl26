-- Run this SQL in your Supabase SQL Editor (https://supabase.com)
-- Optimized for minimal bandwidth on Supabase Free Tier:
-- 1) `live_state` holds ONE tiny row ('current') updated on every ball/wicket/undo.
-- 2) Viewers subscribe to Realtime changes on `live_state` only (no polling!).
-- 3) `teams`, `players`, and `match_records` are fetched once on load and only refreshed when `data_version` bumps.

CREATE TABLE IF NOT EXISTS teams (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS players (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    category CHAR(1) NOT NULL CHECK (category IN ('A', 'B')),
    is_captain BOOLEAN DEFAULT false
);

CREATE TABLE IF NOT EXISTS match_records (
    id TEXT PRIMARY KEY,
    match_number INT NOT NULL CHECK (match_number BETWEEN 1 AND 12),
    batting_team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    bowling_team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    batting_order JSONB NOT NULL DEFAULT '[]'::jsonb,
    bowling_overs JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS live_state (
    id TEXT PRIMARY KEY DEFAULT 'current',
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    data_version BIGINT NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ DEFAULT now()
);

INSERT INTO live_state (id, payload, data_version)
VALUES ('current', '{}'::jsonb, 1)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE players ENABLE ROW LEVEL SECURITY;
ALTER TABLE match_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all on teams" ON teams;
CREATE POLICY "Allow all on teams" ON teams FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all on players" ON players;
CREATE POLICY "Allow all on players" ON players FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all on match_records" ON match_records;
CREATE POLICY "Allow all on match_records" ON match_records FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all on live_state" ON live_state;
CREATE POLICY "Allow all on live_state" ON live_state FOR ALL USING (true) WITH CHECK (true);

ALTER PUBLICATION supabase_realtime ADD TABLE live_state;
