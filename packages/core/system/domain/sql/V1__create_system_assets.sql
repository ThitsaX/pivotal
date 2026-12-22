CREATE TABLE IF NOT EXISTS `system_assets` (
    `id` BIGINT NOT NULL,
    `asset_key` VARCHAR(128) NOT NULL,
    `file_name` VARCHAR(255) NOT NULL,
    `object_key` VARCHAR(512) NOT NULL,
    `content_type` VARCHAR(100) NOT NULL,
    `file_size` BIGINT UNSIGNED NOT NULL,
    `created_by` BIGINT NOT NULL,
    `updated_by` BIGINT NOT NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `system_assets_01_uk_asset_key` (`asset_key`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
