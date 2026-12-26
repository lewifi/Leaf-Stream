-- One row a player: their three letters, a fingerprint of the key their phone keeps, and their best finished run.
CREATE TABLE players (
  name TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  points INTEGER NOT NULL,
  time REAL NOT NULL,
  runs INTEGER NOT NULL DEFAULT 1,
  seen INTEGER NOT NULL
);
CREATE INDEX players_rank ON players (points DESC, time ASC);
