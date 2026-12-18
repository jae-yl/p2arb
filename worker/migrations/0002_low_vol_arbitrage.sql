CREATE TABLE IF NOT EXISTS low_vol_arbitrage_snapshots (
  timestamp INTEGER NOT NULL,
  league TEXT NOT NULL,
  PRIMARY KEY (timestamp, league)
);

CREATE TABLE IF NOT EXISTS low_vol_arbitrage (
  timestamp INTEGER NOT NULL,
  league TEXT NOT NULL,
  cycle_key TEXT NOT NULL,
  item_a TEXT NOT NULL,
  item_b TEXT NOT NULL,
  item_c TEXT NOT NULL,
  profit_percent REAL NOT NULL,
  bottleneck_volume INTEGER NOT NULL,
  rate_ab REAL NOT NULL,
  rate_bc REAL NOT NULL,
  rate_ca REAL NOT NULL,
  PRIMARY KEY (timestamp, league, cycle_key)
);

CREATE INDEX IF NOT EXISTS idx_low_vol_arb_lookup
  ON low_vol_arbitrage (league, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_low_vol_arb_cycle
  ON low_vol_arbitrage (league, cycle_key, timestamp DESC);
