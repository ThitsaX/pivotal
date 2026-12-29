// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import * as assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {after, before, describe, it} from 'node:test';
import {Connection, createConnection, RowDataPacket} from 'mysql2/promise';
import {DataSource} from 'typeorm';
import {
    ActivityAction, ActivityAuditContext, ActivityAuditRepository, ActivityAuditStorageError, ActivityAuditWriter,
} from '@core/audit/activity';
import {ActivityAuditEvent} from '@core/audit/activity/activity-audit-event.entity';

const url = process.env.AUDIT_TEST_MYSQL_URL;
const socket = process.env.AUDIT_TEST_MYSQL_SOCKET;

describe('Activity audit on MySQL', {skip: !url && !socket}, () => {
    const database = `activity_audit_test_${randomUUID().replace(/-/g, '')}`;
    const configured = url ? new URL(url) : null;
    const user = configured == null ? 'root' : decodeURIComponent(configured.username);
    const endpoint = configured == null ? {} : {
        host: configured.hostname,
        port: Number(configured.port || 3306),
        password: decodeURIComponent(configured.password),
    };
    const core = resolve(__dirname, '../../../../packages/core');
    const actorUserId = '9007199254741201';
    const hub = {kind: 'hub'} as const;
    const orange = {kind: 'dfsp', fspId: 'orange'} as const;
    let conn: Connection;
    let db: DataSource;
    let replica: DataSource;
    let writer: ActivityAuditWriter;
    let read: ActivityAuditRepository;
    let databaseCreated = false;

    const loadMigration = (area: string, file: string) => readFile(resolve(core, area, 'domain/sql', file), 'utf8');
    const runMigration = async (area: string, file: string): Promise<void> => {
        await conn.query(await loadMigration(area, file));
    };

    before(async () => {
        conn = await createConnection({...endpoint, user, socketPath: socket, multipleStatements: true});
        await conn.query(`CREATE DATABASE \`${database}\``);
        databaseCreated = true;
        await conn.query(`USE \`${database}\``);
        for (const file of [
            'V1__create_roles.sql', 'V2__create_users.sql', 'V3__create_refresh_tokens.sql',
            'V4__create_permissions.sql', 'V5__create_role_permissions.sql',
            'V6__create_menus.sql', 'V7__create_menu_permissions.sql',
        ]) {
            await runMigration('auth', file);
        }
        await runMigration('audit', 'V1_11__create_activity_audit_events.sql');

        const open = (name: string) => new DataSource({
            name, type: 'mysql', ...endpoint, username: user, database, timezone: 'Z',
            supportBigNumbers: true, bigNumberStrings: true, entities: [ActivityAuditEvent],
            extra: {...(socket == null ? {} : {socketPath: socket})},
        }).initialize();
        db = await open('audit_test_writer');
        replica = await open('audit_test_second_writer');
        writer = new ActivityAuditWriter(db.getRepository(ActivityAuditEvent));
        read = new ActivityAuditRepository(replica.getRepository(ActivityAuditEvent));
        await conn.query('ALTER TABLE activity_audit_events AUTO_INCREMENT = 9007199254740993');
    });

    after(async () => {
        try {
            await replica?.destroy();
            await db?.destroy();
        } finally {
            if (conn != null) {
                try {
                    if (databaseCreated) {
                        await conn.query(`DROP DATABASE \`${database}\``);
                    }
                } finally {
                    await conn.end();
                }
            }
        }
    });

    it('upgrades a populated RBAC install and leaves fresh seeding possible', async () => {
        const file = 'V16__add_activity_audit_permission.sql';
        await runMigration('auth', file);
        const [fresh] = await conn.query<RowDataPacket[]>('SELECT id FROM permissions');
        assert.equal(fresh.length, 0);

        await conn.query(`INSERT INTO roles (id, code, name, scope, is_system) VALUES
            (1, 'ADMIN', 'Hub Admin', 'HUB', true), (2, 'DFSP_ADMIN', 'DFSP Admin', 'DFSP', true),
            (3, 'DFSP_USER', 'DFSP Operator', 'DFSP', true), (4, 'CUSTOM', 'Custom', 'HUB', false)`);
        await conn.query("INSERT INTO permissions (id, key_name, description, scope) VALUES (50, 'legacy.view', 'Legacy', 'BOTH')");
        await conn.query("INSERT INTO menus (id, menu_key, group_label, label, route) VALUES (50, 'legacy', 'Audit', 'Legacy', '/legacy')");
        await conn.query('INSERT INTO role_permissions (role_id, permission_id) VALUES (4, 50)');

        await runMigration('auth', file);
        await runMigration('auth', file);

        const [granted] = await conn.query<RowDataPacket[]>(`
            SELECT p.key_name, p.scope, r.code FROM permissions p
            JOIN role_permissions rp ON rp.permission_id = p.id JOIN roles r ON r.id = rp.role_id
            ORDER BY r.id
        `);
        assert.deepEqual(granted.map((row) => [row.key_name, row.scope, row.code]), [
            ['audit.activity.view', 'BOTH', 'ADMIN'],
            ['audit.activity.view', 'BOTH', 'DFSP_ADMIN'],
            ['legacy.view', 'BOTH', 'CUSTOM'],
        ]);
        const [menus] = await conn.query<RowDataPacket[]>(`
            SELECT m.route FROM menus m JOIN menu_permissions mp ON m.id = mp.menu_id
            JOIN permissions p ON p.id = mp.permission_id WHERE p.key_name = 'audit.activity.view'
        `);
        assert.deepEqual(menus.map((row) => row.route), ['/views/activity-audit']);
    });

    it('appends exactly represented generated BIGINT IDs across concurrent writers', async () => {
        const otherWriter = new ActivityAuditWriter(replica.getRepository(ActivityAuditEvent));
        const context = new ActivityAuditContext(ActivityAction.UserCreate);
        context.actor = {userId: actorUserId, fspId: 'HUB'};
        context.target('100', 'orange');
        const result = {
            outcome: 'SUCCESS',
            changes: {
                before: null,
                after: {email: 'test@example.test', password: 'password-canary', passwordHash: 'hash-canary'},
                redactedFields: ['password'],
            },
        } as const;

        const ids = await Promise.all([writer.insert(context, result), otherWriter.insert(context, result)]);
        assert.deepEqual(ids.sort(), ['9007199254740993', '9007199254740994']);

        const first = await read.findById(hub, ids[0]);
        assert.equal(first?.actorUserId, actorUserId);
        assert.deepEqual(first?.valueChanged, {
            email: {old: null, new: 'test@example.test'},
            password: {old: null, new: null, redacted: true},
        });
        assert.equal((await read.findById(hub, ids[1]))?.id, ids[1]);
    });

    it('rolls back changes on write failure and audit events on business rollback', async () => {
        await conn.query('CREATE TABLE changed_resource (id INT PRIMARY KEY, label VARCHAR(40))');
        await conn.query("INSERT INTO changed_resource VALUES (1, 'old')");
        await conn.query(`
            CREATE TRIGGER reject_audit_insert BEFORE INSERT ON activity_audit_events
              FOR EACH ROW BEGIN
                IF NEW.resource_id = 'reject' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test'; END IF;
              END
        `);
        const context = new ActivityAuditContext(ActivityAction.RoleUpdate);
        context.target('reject');

        await assert.rejects(writer.transaction(context, async (manager) => {
            await manager.query("UPDATE changed_resource SET label = 'new' WHERE id = 1");
            await writer.insert(context, {outcome: 'SUCCESS'}, manager);
        }), ActivityAuditStorageError);
        assert.equal(context.recorded, false);

        context.target('rollback');
        let id: string | undefined;
        await assert.rejects(writer.transaction(context, async (manager) => {
            id = await writer.insert(context, {outcome: 'SUCCESS'}, manager);
            throw new Error('Business rollback');
        }), /Business rollback/);

        const [rows] = await conn.query<RowDataPacket[]>('SELECT label FROM changed_resource WHERE id = 1');
        assert.equal(rows[0].label, 'old');
        assert.equal(await read.findById(hub, id!), null);
    });

    it('scopes list and detail before pagination and preserves six-digit timestamps', async () => {
        await conn.query(`
            INSERT INTO users (id, email, password_hash, role_id) VALUES (?, 'old@example.test', 'fixture', 1)
        `, [actorUserId]);

        const events = [
            ['9107199254742000', '2026-10-23 12:00:00.025001', 'HUB', 'orange', 'USER.UPDATE', 'SUCCESS'],
            ['9107199254742001', '2026-10-23 12:00:00.025002', 'orange', 'orange', 'USER.UPDATE', 'SUCCESS'],
            ['9107199254742002', '2026-10-23 12:00:00.025002', 'orange', 'orange', 'USER.UPDATE', 'SUCCESS'],
            ['9107199254742003', '2026-10-23 12:00:00.025003', 'HUB', 'Orange', 'USER.UPDATE', 'SUCCESS'],
            ['9107199254742004', '2026-10-23 12:00:00.025004', 'Orange', 'orange', 'USER.UPDATE', 'DENIED'],
            ['9107199254742005', '2026-10-23 12:00:00.025005', 'HUB', 'orange', 'USER.FSP_UPDATE', 'SUCCESS'],
            ['9107199254742006', '2026-10-23 12:00:00.025006', null, 'orange', 'USER.UPDATE', 'FAILURE'],
            ['9107199254742007', '2026-10-23 12:00:00.025007', 'HUB', null, 'ROLE.UPDATE', 'SUCCESS'],
        ] as const;
        for (const [id, createdAt, actor, target, action, outcome] of events) {
            await conn.query(`INSERT INTO activity_audit_events
                (id, created_at, actor_user_id, fsp_id, target_fsp_id, action_code, resource_type, outcome)
                VALUES (?, ?, ?, ?, ?, ?, 'USER', ?)`, [id, createdAt, actorUserId, actor, target, action, outcome]);
        }
        const filters = {
            from: '2026-10-23T12:00:00.025001Z', to: '2026-10-23T12:00:00.025007Z', limit: 1, actorUserId,
        };
        const first = await read.list(orange, filters);
        assert.equal(first.items[0].id, events[2][0]);
        assert.equal(first.items[0].createdAt, '2026-10-23T12:00:00.025002Z');
        const second = await read.list(orange, {...filters, cursor: first.nextCursor!});
        assert.equal(second.items[0].id, events[1][0]);
        const third = await read.list(orange, {...filters, cursor: second.nextCursor!});
        assert.equal(third.items[0].id, events[0][0]);
        assert.equal(third.nextCursor, null);
        assert.equal((await read.list(hub, {...filters, limit: 20})).items.length, events.length);
        await assert.rejects(read.list(orange, {...filters, targetFspId: 'Orange'}));

        for (const [id] of events.slice(3)) {
            assert.equal(await read.findById(orange, id), null);
            assert.equal((await read.findById(hub, id))?.id, id);
        }

        const [visible] = events[0];
        await conn.query("UPDATE users SET email = 'renamed@example.test', fsp_id = 'other' WHERE id = ?", [actorUserId]);
        assert.equal((await read.findById(orange, visible))?.actorEmail, 'renamed@example.test');
        await conn.query('DELETE FROM users WHERE id = ?', [actorUserId]);
        const retained = await read.findById(orange, visible);
        assert.equal(retained?.actorEmail, null);
        assert.equal(retained?.actorUserId, actorUserId);
        assert.equal(retained?.fspId, 'HUB');
    });
});
