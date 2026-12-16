-- LP-102: transfers that ran more than once for a single Idempotency-Key.
-- The first run is what the borrower asked for; every row returned here is an extra debit to refund
-- (amount + fee). Read-only.
SELECT
  x.user_id,
  x.idempotency_key,
  x.first_reference,
  t.reference        AS duplicate_reference,
  t.sender_wallet_id,
  t.receiver_wallet_id,
  t.amount,
  t.fee,
  t.amount + t.fee   AS refund_due,
  t.created_at
FROM (
  SELECT
    user_id,
    idempotency_key,
    JSON_UNQUOTE(JSON_EXTRACT(response_body, '$.data.reference')) AS reference,
    FIRST_VALUE(JSON_UNQUOTE(JSON_EXTRACT(response_body, '$.data.reference')))
      OVER (PARTITION BY user_id, idempotency_key ORDER BY id) AS first_reference
  FROM idempotency_keys
  WHERE response_status = 201
) x
JOIN transfers t ON t.reference = x.reference
WHERE x.reference <> x.first_reference
ORDER BY t.created_at
