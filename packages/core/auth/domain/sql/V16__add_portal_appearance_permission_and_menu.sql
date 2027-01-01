-- Backfill existing installations. On fresh installs, leave empty tables to RbacSeeder.
INSERT INTO `permissions` (`id`, `key_name`, `description`, `scope`)
SELECT src.next_id,
       'settings.appearance.update',
       'Update the portal logo and browser favicon.',
       'HUB'
FROM (
    SELECT MAX(`id`) + 1                                  AS next_id,
           COUNT(*)                                       AS total,
           SUM(`key_name` = 'settings.appearance.update') AS already
    FROM `permissions`
) AS src
WHERE src.total > 0
  AND src.already = 0;

-- Other HUB roles receive this permission only through explicit assignment.
INSERT IGNORE INTO `role_permissions` (`role_id`, `permission_id`)
SELECT r.`id`, p.`id`
FROM `roles` r
JOIN `permissions` p ON p.`key_name` = 'settings.appearance.update'
WHERE r.`code` = 'ADMIN';

INSERT INTO `menus` (`id`, `menu_key`, `parent_id`, `group_label`, `label`, `route`, `sort_order`)
SELECT src.next_id,
       'settings-general',
       NULL,
       'Settings',
       'General',
       '/views/settings-general',
       10
FROM (
    SELECT MAX(`id`) + 1                        AS next_id,
           COUNT(*)                             AS total,
           SUM(`menu_key` = 'settings-general') AS already
    FROM `menus`
) AS src
WHERE src.total > 0
  AND src.already = 0;

INSERT IGNORE INTO `menu_permissions` (`menu_id`, `permission_id`)
SELECT m.`id`, p.`id`
FROM `menus` m
JOIN `permissions` p ON p.`key_name` = 'settings.appearance.update'
WHERE m.`menu_key` = 'settings-general';
