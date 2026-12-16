-- LP-101 repair. NOT run by any migration: it lowers customer balances, so Finance signs off the
-- output of lp-101-find-drift.sql first. The ledger is correct (the transfers were rolled back and
-- the senders were never debited), so the phantom credit is removed from the balance.
--
-- Only wallets that still hold the phantom amount are touched. If one has already spent it
-- (ledger_balance < 0), recover it or write it off with a ledger entry instead.
START TRANSACTION;

-- Lock first, so no transfer can move these wallets between the read and the write.
SELECT id, balance FROM wallets
WHERE id IN (1864, 4569, 7128, 14144, 18633, 25506, 33630, 34002, 37116)
ORDER BY id FOR UPDATE;

UPDATE wallets w
JOIN (
  SELECT wl.id, COALESCE(SUM(CASE le.direction WHEN 'credit' THEN le.amount ELSE -le.amount END), 0) AS ledger_balance
  FROM wallets wl
  LEFT JOIN ledger_entries le ON le.wallet_id = wl.id
  WHERE wl.id IN (1864, 4569, 7128, 14144, 18633, 25506, 33630, 34002, 37116)
  GROUP BY wl.id
) l ON l.id = w.id
SET w.balance = l.ledger_balance
WHERE l.ledger_balance >= 0 AND w.balance > l.ledger_balance;

-- Expect 9 rows changed and lp-101-find-drift.sql to return nothing. Then:
COMMIT;
