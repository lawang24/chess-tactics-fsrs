CREATE TABLE decks (
  account TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  synced INTEGER NOT NULL,
  fresh TEXT NOT NULL,
  write_id TEXT NOT NULL
);

CREATE TABLE mistakes (
  account TEXT NOT NULL REFERENCES decks(account),
  puzzle_id TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (account, puzzle_id)
);
