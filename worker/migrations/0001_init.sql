CREATE TABLE IF NOT EXISTS price_history (
  timestamp INTEGER NOT NULL,
  league TEXT NOT NULL,
  from_currency TEXT NOT NULL,
  to_currency TEXT NOT NULL,
  avg_rate REAL,
  lowest_rate REAL,
  highest_rate REAL,
  from_volume INTEGER NOT NULL DEFAULT 0,
  to_volume INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (timestamp, league, from_currency, to_currency)
);

CREATE INDEX IF NOT EXISTS idx_price_history_lookup
  ON price_history (league, from_currency, to_currency, timestamp DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  ip TEXT NOT NULL,
  hour_bucket INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (ip, hour_bucket)
);
