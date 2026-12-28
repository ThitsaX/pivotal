-- A legacy flag is historical. Do not reopen it or overwrite work already performed.
UPDATE transactions t SET dispute_resolution_status = NULL, dispute_type = NULL, dispute_version = 0
WHERE dispute_version = 1 AND dispute_resolution_status = 'Pending Dispute Resolution'
  AND EXISTS (SELECT 1 FROM transaction_dispute_events e WHERE e.transaction_id = t.id AND e.action = 'migrated')
  AND NOT EXISTS (SELECT 1 FROM transaction_dispute_events e WHERE e.transaction_id = t.id AND e.action <> 'migrated');

ALTER TABLE transactions
    ADD COLUMN dispute_waiting_at DATETIME(3) NULL,
    ADD INDEX transactions_dispute_queue_idx (dispute_resolution_status, dispute_waiting_at, id);

UPDATE transactions t JOIN (
    SELECT transaction_id,
           MAX(CASE WHEN action <> 'comment' THEN created_at END) AS changed_at
    FROM transaction_dispute_events GROUP BY transaction_id
) h ON h.transaction_id = t.id
SET t.dispute_waiting_at = h.changed_at
WHERE t.dispute_resolution_status IS NOT NULL;
