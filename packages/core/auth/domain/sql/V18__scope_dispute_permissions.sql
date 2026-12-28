-- Preserve existing maker/checker assignments while allowing separate stage grants.
INSERT INTO permissions (id, key_name, description, scope)
SELECT base.last_id + seed.offset_id, seed.key_name, seed.description, seed.scope
FROM (SELECT MAX(id) AS last_id FROM permissions) base
CROSS JOIN (
    SELECT 1 AS offset_id, 'dispute.view' AS key_name, 'View and comment on disputes involving this DFSP.' AS description, 'DFSP' AS scope
    UNION ALL SELECT 2 AS offset_id, 'dispute.resolve.submit' AS key_name, 'Submit payee resolutions.' AS description, 'DFSP' AS scope
    UNION ALL SELECT 3 AS offset_id, 'dispute.resolve.approve' AS key_name, 'Approve or reject payee resolutions.' AS description, 'DFSP' AS scope
    UNION ALL SELECT 4 AS offset_id, 'dispute.cancelDebit.submit' AS key_name, 'Record a payer refund.' AS description, 'DFSP' AS scope
    UNION ALL SELECT 5 AS offset_id, 'dispute.cancelDebit.approve' AS key_name, 'Approve or reject payer refunds.' AS description, 'DFSP' AS scope
    UNION ALL SELECT 6 AS offset_id, 'dispute.hub.view' AS key_name, 'View and comment on Hub disputes.' AS description, 'HUB' AS scope
) seed
LEFT JOIN permissions p ON p.key_name = seed.key_name
WHERE base.last_id IS NOT NULL AND p.id IS NULL;

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, grant_key.id
FROM roles r
JOIN role_permissions rp ON rp.role_id = r.id
JOIN permissions old_key ON old_key.id = rp.permission_id
JOIN permissions grant_key ON grant_key.scope = r.scope AND grant_key.key_name LIKE 'dispute.%'
WHERE old_key.key_name IN ('audit.disputes.make', 'audit.disputes.check')
  AND (grant_key.key_name IN ('dispute.view','dispute.hub.view')
       OR (old_key.key_name = 'audit.disputes.make' AND grant_key.key_name LIKE '%.submit')
       OR (old_key.key_name = 'audit.disputes.check' AND grant_key.key_name LIKE '%.approve'));

DELETE mp FROM menu_permissions mp JOIN menus m ON m.id = mp.menu_id WHERE m.menu_key = 'disputes';
INSERT INTO menu_permissions (menu_id, permission_id)
SELECT m.id, p.id FROM menus m JOIN permissions p ON p.key_name IN ('dispute.view','dispute.hub.view')
WHERE m.menu_key = 'disputes';
