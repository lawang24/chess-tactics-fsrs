CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  token BLOB NOT NULL,
  iv BLOB NOT NULL,
  account TEXT NOT NULL,
  can_write INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires);
