-- Remove non-main leagues (Standard, Early Access, HC Early Access, and Private Leagues)
-- so only the current main challenge leagues remain in D1.
DELETE FROM price_history
WHERE league IN ('Standard', 'HC Standard', 'Early Access', 'HC Early Access', 'Hardcore')
   OR league LIKE '%(PL%)';

DELETE FROM low_vol_arbitrage
WHERE league IN ('Standard', 'HC Standard', 'Early Access', 'HC Early Access', 'Hardcore')
   OR league LIKE '%(PL%)';

DELETE FROM low_vol_arbitrage_snapshots
WHERE league IN ('Standard', 'HC Standard', 'Early Access', 'HC Early Access', 'Hardcore')
   OR league LIKE '%(PL%)';
