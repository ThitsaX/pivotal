-- Fresh databases receive the permission, menu and grants from RbacSeeder.
INSERT INTO `permissions` (`id`, `key_name`, `description`, `scope`)
SELECT src.next_id, 'audit.activity.view', 'View portal activity audit history within the role scope.', 'BOTH'
FROM (
    SELECT MAX(`id`) + 1 AS next_id, SUM(`key_name` = 'audit.activity.view') AS already
    FROM `permissions`
) AS src
WHERE src.already = 0;

INSERT IGNORE INTO `role_permissions` (`role_id`, `permission_id`)
SELECT r.`id`, p.`id`
FROM `roles` r
JOIN `permissions` p ON p.`key_name` = 'audit.activity.view'
WHERE r.`is_system` = TRUE AND (
    (r.`code` = 'ADMIN' AND r.`scope` = 'HUB') OR (r.`code` = 'DFSP_ADMIN' AND r.`scope` = 'DFSP')
);

INSERT INTO `menus` (`id`, `menu_key`, `group_label`, `label`, `route`, `sort_order`)
SELECT src.next_id, 'activity-audit', 'Audit', 'Activity Audit', '/views/activity-audit', 20
FROM (
    SELECT MAX(`id`) + 1 AS next_id, SUM(`menu_key` = 'activity-audit') AS already
    FROM `menus`
) AS src
WHERE src.already = 0;

INSERT IGNORE INTO `menu_permissions` (`menu_id`, `permission_id`)
SELECT m.`id`, p.`id`
FROM `menus` m
JOIN `permissions` p ON p.`key_name` = 'audit.activity.view'
WHERE m.`menu_key` = 'activity-audit';
