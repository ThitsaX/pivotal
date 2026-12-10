CREATE TABLE IF NOT EXISTS `request_to_pay` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `role` VARCHAR(16) NOT NULL,
    `fsp_id` VARCHAR(32) NOT NULL,
    `home_id` VARCHAR(128) NULL,
    `transaction_request_id` VARCHAR(36) NOT NULL,
    `payer_fsp_id` VARCHAR(32) NOT NULL,
    `payer_id_type` VARCHAR(32) NOT NULL,
    `payer_id_value` VARCHAR(128) NOT NULL,
    `payer_id_sub_value` VARCHAR(128) NULL,
    `payee_fsp_id` VARCHAR(32) NOT NULL,
    `payee_id_type` VARCHAR(32) NOT NULL,
    `payee_id_value` VARCHAR(128) NOT NULL,
    `payee_display_name` VARCHAR(128) NULL,
    `amount` DECIMAL(34, 4) NOT NULL,
    `currency` VARCHAR(3) NOT NULL,
    `note` VARCHAR(128) NULL,
    `expiration` DATETIME(6) NOT NULL,
    `transaction_request_state` VARCHAR(32) NULL,
    `status` VARCHAR(32) NOT NULL,
    `reason` VARCHAR(64) NULL,
    `error_code` VARCHAR(32) NULL,
    `error_message` TEXT NULL,
    `request_hash` VARCHAR(64) NULL,
    `open_home_id` VARCHAR(128) NULL,
    `completed_transfer_id` VARCHAR(36) NULL,
    `completed_at` DATETIME(6) NULL,
    `created_at` DATETIME(6) NOT NULL,
    `updated_at` DATETIME(6) NOT NULL,
    PRIMARY KEY (`id`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `request_to_pay_attempt` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `request_to_pay_id` BIGINT NOT NULL,
    `home_transaction_id` VARCHAR(128) NULL,
    `quote_id` VARCHAR(36) NULL,
    `transfer_id` VARCHAR(36) NULL,
    `state` VARCHAR(64) NOT NULL,
    `transfer_state` VARCHAR(32) NULL,
    `error_code` VARCHAR(32) NULL,
    `error_message` TEXT NULL,
    `quote_json` JSON NULL,
    `backend_notified` BOOLEAN NOT NULL DEFAULT FALSE,
    `check_count` INT NOT NULL DEFAULT 0,
    `last_checked_at` DATETIME(6) NULL,
    `created_at` DATETIME(6) NOT NULL,
    `updated_at` DATETIME(6) NOT NULL,
    PRIMARY KEY (`id`),
    CONSTRAINT `request_to_pay_attempt_01_fk`
        FOREIGN KEY (`request_to_pay_id`) REFERENCES `request_to_pay` (`id`)
        ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

-- One open request per invoice per FSP (NULL open_home_id allowed many times when closed).
CREATE UNIQUE INDEX `request_to_pay_01_uk`
    ON `request_to_pay` (`fsp_id`, `open_home_id`);

-- Same Hub id can exist once per role (payee row + payer row).
CREATE UNIQUE INDEX `request_to_pay_02_uk`
    ON `request_to_pay` (`transaction_request_id`, `role`);

CREATE INDEX `request_to_pay_03_idx`
    ON `request_to_pay` (`fsp_id`, `home_id`);

CREATE INDEX `request_to_pay_04_idx`
    ON `request_to_pay` (`fsp_id`, `status`);

CREATE INDEX `request_to_pay_05_idx`
    ON `request_to_pay` (`expiration`, `status`);

CREATE INDEX `request_to_pay_attempt_01_idx`
    ON `request_to_pay_attempt` (`request_to_pay_id`);

CREATE INDEX `request_to_pay_attempt_02_idx`
    ON `request_to_pay_attempt` (`transfer_id`);

CREATE INDEX `request_to_pay_attempt_03_idx`
    ON `request_to_pay_attempt` (`quote_id`);
