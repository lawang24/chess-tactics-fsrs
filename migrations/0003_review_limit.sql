-- Accounts without an explicit limit use the application default.
ALTER TABLE decks ADD COLUMN review_limit INTEGER
  CHECK (review_limit BETWEEN 1 AND 9007199254740991);
