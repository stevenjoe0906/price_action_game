CREATE TABLE IF NOT EXISTS ai_games (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY(owner, id)
);
