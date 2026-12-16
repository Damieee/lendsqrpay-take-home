-- LP-101: every wallet whose balance is not the sum of its ledger entries,
-- and the exact amount it is off by. Positive means the wallet holds more than
-- the ledger can explain. Read-only; run it on a replica.
--
-- Wallets with no ledger entries are kept (LEFT JOIN), because a phantom credit
-- is often the only thing that ever happened to them.
SELECT
  w.id                                   AS wallet_id,
  w.user_id,
  w.account_number,
  w.balance                              AS wallet_balance,
  COALESCE(l.ledger_balance, 0)          AS ledger_balance,
  w.balance - COALESCE(l.ledger_balance, 0) AS off_by
FROM wallets w
LEFT JOIN (
  SELECT wallet_id, SUM(CASE direction WHEN 'credit' THEN amount ELSE -amount END) AS ledger_balance
  FROM ledger_entries
  GROUP BY wallet_id
) l ON l.wallet_id = w.id
WHERE w.balance <> COALESCE(l.ledger_balance, 0)
ORDER BY off_by DESC, w.id
