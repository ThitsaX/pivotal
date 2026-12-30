-- Fresh installations receive these permissions and menus from RbacSeeder.
INSERT INTO `permissions` (`id`, `key_name`, `description`, `scope`)
SELECT base.last_id + seed.offset_id, seed.key_name, seed.description, seed.scope
FROM (SELECT MAX(`id`) AS last_id FROM `permissions`) AS base
CROSS JOIN (
    SELECT 1 AS offset_id, 'audit.disputes.make' AS key_name,
        'Report, assign, or submit dispute actions for the user’s participant or the Hub.' AS description, 'BOTH' AS scope
    UNION ALL
    SELECT 2, 'audit.disputes.check',
        'Approve or reject dispute actions for the user’s DFSP.', 'DFSP'
) AS seed
LEFT JOIN `permissions` AS existing ON existing.key_name = seed.key_name
WHERE base.last_id IS NOT NULL AND existing.id IS NULL;

INSERT IGNORE INTO `role_permissions` (`role_id`, `permission_id`)
SELECT r.id, p.id
FROM `roles` r
JOIN `permissions` p ON p.key_name IN ('audit.disputes.make', 'audit.disputes.check')
WHERE r.code = 'ADMIN';

INSERT IGNORE INTO `menus` (`id`, `menu_key`, `group_label`, `label`, `route`, `sort_order`)
SELECT base.last_id + 1, 'disputes', 'Audit', 'Disputes', '/views/disputes', 20
FROM (SELECT MAX(`id`) AS last_id FROM `menus`) AS base
WHERE base.last_id IS NOT NULL;

INSERT IGNORE INTO `menu_permissions` (`menu_id`, `permission_id`)
SELECT m.id, p.id
FROM `menus` m
JOIN `permissions` p ON p.key_name = 'audit.transactions.list'
WHERE m.menu_key = 'disputes';
