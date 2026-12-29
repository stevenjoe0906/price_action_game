CREATE TABLE IF NOT EXISTS ai_chart_events (
  owner TEXT NOT NULL,
  game_id TEXT NOT NULL,
  chart_number INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY(owner, game_id, chart_number, revision)
);
