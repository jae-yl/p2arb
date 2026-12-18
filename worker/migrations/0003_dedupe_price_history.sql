-- Remove the redundant reverse direction from price_history, keeping only the
-- 15 canonical pairs ordered: divine > chaos > exalted > chance > alchemy > regal.
DELETE FROM price_history
WHERE (
  CASE from_currency
    WHEN 'divine' THEN 0
    WHEN 'chaos' THEN 1
    WHEN 'exalted' THEN 2
    WHEN 'chance' THEN 3
    WHEN 'alchemy' THEN 4
    WHEN 'regal' THEN 5
    ELSE 99
  END
) >= (
  CASE to_currency
    WHEN 'divine' THEN 0
    WHEN 'chaos' THEN 1
    WHEN 'exalted' THEN 2
    WHEN 'chance' THEN 3
    WHEN 'alchemy' THEN 4
    WHEN 'regal' THEN 5
    ELSE 99
  END
);
