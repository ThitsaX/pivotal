ALTER TABLE `transactions`
    ADD COLUMN `payer_name` VARCHAR(512) NULL,
    ADD COLUMN `payee_name` VARCHAR(512) NULL,
    ALGORITHM=INSTANT;
