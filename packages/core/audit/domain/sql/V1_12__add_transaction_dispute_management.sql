ALTER TABLE `transactions`
    ADD COLUMN `payee_dispute` BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN `payer_dispute` BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN `dispute_resolution_status` VARCHAR(40) NULL,
    ADD COLUMN `dispute_resolution` VARCHAR(32) NULL,
    ADD COLUMN `dispute_type` VARCHAR(32) NULL,
    ADD COLUMN `dispute_version` INT UNSIGNED NOT NULL DEFAULT 0,
    ADD COLUMN `dispute_submitted_by` BIGINT NULL,
    ADD COLUMN `dispute_submitted_fsp_id` VARCHAR(64) NULL,
    ADD COLUMN `patch_failed_at` DATETIME(6) NULL,
    ADD COLUMN `patch_last_requested_at` DATETIME(6) NULL,
    ADD COLUMN `patch_succeeded_at` DATETIME(6) NULL,
    ADD INDEX `transactions_dispute_status_idx` (`dispute_resolution_status`, `transaction_started_at`, `id`),
    ADD INDEX `transactions_dispute_candidate_idx` (`possible_dispute`, `dispute_resolution_status`, `patch_failed_at`);

CREATE TABLE `transaction_dispute_events` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `transaction_id` BIGINT NOT NULL,
    `action` VARCHAR(32) NOT NULL,
    `from_status` VARCHAR(40) NULL,
    `to_status` VARCHAR(40) NULL,
    `dispute_type` VARCHAR(32) NULL,
    `resolution` VARCHAR(32) NULL,
    `actor_id` BIGINT NULL,
    `actor_email` VARCHAR(255) NULL,
    `actor_fsp_id` VARCHAR(64) NULL,
    `actor_role` VARCHAR(64) NULL,
    `note` TEXT NULL,
    `created_at` DATETIME(6) NOT NULL,
    PRIMARY KEY (`id`),
    KEY `transaction_dispute_events_01_idx` (`transaction_id`, `id`),
    CONSTRAINT `transaction_dispute_events_transaction_fk` FOREIGN KEY (`transaction_id`) REFERENCES `transactions` (`id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE `transaction_dispute_evidence` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `event_id` BIGINT NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `content_type` VARCHAR(80) NOT NULL,
    `content` MEDIUMBLOB NOT NULL,
    PRIMARY KEY (`id`),
    KEY `transaction_dispute_evidence_01_idx` (`event_id`, `id`),
    CONSTRAINT `transaction_dispute_evidence_event_fk` FOREIGN KEY (`event_id`) REFERENCES `transaction_dispute_events` (`id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

UPDATE `transactions`
SET `payee_dispute` = TRUE,
    `dispute_resolution_status` = 'Pending Dispute Resolution',
    `dispute_type` = 'Failed_Credit_Posting',
    `dispute_version` = 1
WHERE `possible_dispute` = TRUE;

UPDATE `transactions`
SET `patch_succeeded_at` = `dispute_resolved_at`
WHERE `dispute_resolved_at` IS NOT NULL;

INSERT INTO `transaction_dispute_events`
    (`transaction_id`, `action`, `to_status`, `dispute_type`, `note`, `created_at`)
SELECT `id`, 'migrated', `dispute_resolution_status`, `dispute_type`,
       'Imported from the legacy dispute flag.', UTC_TIMESTAMP(6)
FROM `transactions`
WHERE `payee_dispute` = TRUE;
