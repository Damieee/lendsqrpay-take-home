-- LP-108: borrowers with more than one open loan. Read-only.
SELECT user_id, COUNT(*) AS open_loans, GROUP_CONCAT(id ORDER BY id) AS loan_ids,
       SUM(principal) AS total_principal, SUM(total_repayable - amount_paid) AS principal_and_interest_owed,
       TIMESTAMPDIFF(MICROSECOND, MIN(disbursed_at), MAX(disbursed_at)) / 1000 AS ms_apart
FROM loans
WHERE status IN ('active', 'overdue')
GROUP BY user_id
HAVING COUNT(*) > 1
