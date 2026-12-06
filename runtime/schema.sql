CREATE TABLE IF NOT EXISTS desk_state (
  scope TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  items TEXT NOT NULL,
  write_id TEXT NOT NULL
);

--> statement-breakpoint

CREATE TABLE IF NOT EXISTS desk_receipts (
  scope TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  signature TEXT NOT NULL,
  response TEXT NOT NULL,
  PRIMARY KEY (scope, operation_id)
);
