ALTER TABLE decks ADD COLUMN training_settings TEXT
  CHECK (training_settings IS NULL OR json_valid(training_settings));
