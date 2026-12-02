import * as assert from 'node:assert/strict';
import {beforeEach, describe, it} from 'node:test';
import {
    ADMIN_ROLE_CODE,
    DFSP_ADMIN_ROLE_CODE,
    DFSP_USER_ROLE_CODE,
    Menu,
    MenuPermission,
    Permission,
    Role,
    RolePermission,
} from '../../../../../packages/core/auth/domain/model';
import {
    MenuPermissionRepository,
    MenuRepository,
    PermissionRepository,
    RolePermissionRepository,
    RoleRepository,
} from '../../../../../packages/core/auth/domain/repository';
import {RbacSeeder} from '../../../../../packages/core/auth/domain/seed';

interface State {
    roles:           Map<string, Role>;
    permissions:     Map<string, Permission>;
    rolePermissions: RolePermission[];
    menus:           Map<string, Menu>;
    menuPermissions: MenuPermission[];
    idSeq:           number;
}

function freshState(): State {
    return {
        roles:           new Map(),
        permissions:     new Map(),
        rolePermissions: [],
        menus:           new Map(),
        menuPermissions: [],
        idSeq:           1,
    };
}

function nextId(state: State): string {
    const id = String(state.idSeq);
    state.idSeq += 1;
    return id;
}

function makeRoleRepository(state: State): RoleRepository {
    return {
        async save(role: Role): Promise<Role> {
            role.id = nextId(state);
            state.roles.set(role.code, role);
            return role;
        },
        async findByCode(code: string): Promise<Role | null> {
            return state.roles.get(code) ?? null;
        },
        async count(): Promise<number> {
            return state.roles.size;
        },
    } as unknown as RoleRepository;
}

function makePermissionRepository(state: State): PermissionRepository {
    return {
        async save(perm: Permission): Promise<Permission> {
            perm.id = nextId(state);
            state.permissions.set(perm.keyName, perm);
            return perm;
        },
        async findByKeyName(key: string): Promise<Permission | null> {
            return state.permissions.get(key) ?? null;
        },
        async count(): Promise<number> {
            return state.permissions.size;
        },
    } as unknown as PermissionRepository;
}

function makeRolePermissionRepository(state: State): RolePermissionRepository {
    return {
        async save(rp: RolePermission): Promise<RolePermission> {
            state.rolePermissions.push(rp);
            return rp;
        },
        async count(): Promise<number> {
            return state.rolePermissions.length;
        },
    } as unknown as RolePermissionRepository;
}

function makeMenuRepository(state: State): MenuRepository {
    return {
        async save(menu: Menu): Promise<Menu> {
            menu.id = nextId(state);
            state.menus.set(menu.menuKey, menu);
            return menu;
        },
        async findByMenuKey(key: string): Promise<Menu | null> {
            return state.menus.get(key) ?? null;
        },
        async count(): Promise<number> {
            return state.menus.size;
        },
    } as unknown as MenuRepository;
}

function makeMenuPermissionRepository(state: State): MenuPermissionRepository {
    return {
        async save(mp: MenuPermission): Promise<MenuPermission> {
            state.menuPermissions.push(mp);
            return mp;
        },
        async count(): Promise<number> {
            return state.menuPermissions.length;
        },
    } as unknown as MenuPermissionRepository;
}

function makeSeeder(state: State): RbacSeeder {
    return new RbacSeeder(
        makeRoleRepository(state),
        makePermissionRepository(state),
        makeRolePermissionRepository(state),
        makeMenuRepository(state),
        makeMenuPermissionRepository(state),
    );
}

describe('RbacSeeder', () => {

    let state: State;

    beforeEach(() => {
        state = freshState();
    });

    it('cold-boot seeds IAM roles, permissions, grants and menus', async () => {

        const result = await makeSeeder(state).seed();

        assert.equal(result.roles.inserted, 3);
        assert.equal(result.permissions.inserted, 20);
        assert.equal(result.rolePermissions.inserted, 28);
        assert.equal(result.menus.inserted, 13);
        assert.equal(result.menuPermissions.inserted, 14);

        for (const step of Object.values(result)) {
            assert.equal(step.skipped, false);
        }
    });

    it('seeds all system roles with the right scopes', async () => {

        await makeSeeder(state).seed();

        assert.ok(state.roles.has(ADMIN_ROLE_CODE));
        assert.ok(state.roles.has(DFSP_ADMIN_ROLE_CODE));
        assert.ok(state.roles.has(DFSP_USER_ROLE_CODE));
        assert.equal(state.roles.get(ADMIN_ROLE_CODE)!.scope, 'HUB');
        assert.equal(state.roles.get(DFSP_ADMIN_ROLE_CODE)!.scope, 'DFSP');
        assert.equal(state.roles.get(DFSP_USER_ROLE_CODE)!.scope, 'DFSP');
    });

    it('tags audit permissions BOTH and hub/admin/participant permissions HUB', async () => {

        await makeSeeder(state).seed();

        assert.equal(state.permissions.get('audit.transactions.list')!.scope, 'BOTH');
        assert.equal(state.permissions.get('audit.transactions.view')!.scope, 'BOTH');
        assert.equal(state.permissions.get('admin.users.manage')!.scope, 'HUB');
        assert.equal(state.permissions.get('admin.dfsp-users.manage')!.scope, 'DFSP');
        assert.equal(state.permissions.get('hub.currency.add')!.scope, 'HUB');
        assert.equal(state.permissions.get('participant.list')!.scope, 'HUB');
        assert.equal(state.permissions.get('participant.access-key.update')!.scope, 'HUB');
        assert.equal(state.permissions.get('participant.payer-display-name.update')!.scope, 'HUB');
        assert.equal(state.permissions.get('participant.certificate.enroll')!.scope, 'HUB');
        assert.equal(state.permissions.get('participant.certificate.view')!.scope, 'HUB');
        assert.equal(state.permissions.get('participant.certificate.revoke')!.scope, 'HUB');
    });

    it('gives no DFSP-scoped role a certificate permission', async () => {

        await makeSeeder(state).seed();

        // Enrollment is operator-mediated on purpose: self-service would make a portal login the
        // root of trust for a cryptographic identity.
        const dfspRoleId = state.roles.get(DFSP_USER_ROLE_CODE)!.id;
        const granted = state.rolePermissions
            .filter((rp) => rp.roleId === dfspRoleId)
            .map((rp) => [...state.permissions.values()].find((p) => p.id === rp.permissionId)!.keyName);

        assert.ok(granted.every((key) => !key.startsWith('participant.certificate.')));
    });

    it('grants ADMIN all permissions, DFSP_ADMIN delegated user management, and DFSP_USER audit only', async () => {

        await makeSeeder(state).seed();

        const adminRoleId = state.roles.get(ADMIN_ROLE_CODE)!.id;
        const dfspAdminRoleId = state.roles.get(DFSP_ADMIN_ROLE_CODE)!.id;
        const dfspRoleId = state.roles.get(DFSP_USER_ROLE_CODE)!.id;

        const adminGrants = state.rolePermissions.filter((rp) => rp.roleId === adminRoleId);
        const dfspAdminGrants = state.rolePermissions.filter((rp) => rp.roleId === dfspAdminRoleId);
        const dfspGrants = state.rolePermissions.filter((rp) => rp.roleId === dfspRoleId);

        assert.equal(adminGrants.length, 20);
        assert.equal(dfspAdminGrants.length, 5);
        assert.equal(dfspGrants.length, 3);

        const permission = state.permissions.get('audit.activity.view')!;
        assert.equal(permission.scope, 'BOTH');
        assert.ok(adminGrants.some((grant) => grant.permissionId === permission.id));
        assert.ok(dfspAdminGrants.some((grant) => grant.permissionId === permission.id));
        assert.ok(dfspGrants.every((grant) => grant.permissionId !== permission.id));
        const menu = state.menus.get('activity-audit')!;
        assert.equal(menu.route, '/views/activity-audit');
        assert.ok(state.menuPermissions.some((link) => link.menuId === menu.id && link.permissionId === permission.id));
    });

    it('seeds the admin permission keys', async () => {

        await makeSeeder(state).seed();

        assert.ok(state.permissions.has('admin.users.manage'));
        assert.ok(state.permissions.has('admin.dfsp-users.manage'));
        assert.ok(state.permissions.has('admin.roles.manage'));
        assert.ok(state.permissions.has('admin.permissions.list'));
    });

    it('seeds the three Admin-group menus in sort_order', async () => {

        await makeSeeder(state).seed();

        const adminMenus = [...state.menus.values()]
            .filter((m) => m.groupLabel === 'Admin')
            .sort((a, b) => a.sortOrder - b.sortOrder);

        assert.equal(adminMenus.length, 3);
        assert.deepEqual(
            adminMenus.map((m) => m.menuKey),
            ['admin-users', 'admin-roles', 'admin-permissions'],
        );
        assert.deepEqual(
            adminMenus.map((m) => m.sortOrder),
            [10, 20, 30],
        );
    });

    it('warm-boot is a no-op when every table already has rows', async () => {

        await makeSeeder(state).seed();
        const firstAdminPermCount = state.rolePermissions.length;

        const second = await makeSeeder(state).seed();

        for (const step of Object.values(second)) {
            assert.equal(step.inserted, 0);
            assert.equal(step.skipped, true);
        }
        assert.equal(state.rolePermissions.length, firstAdminPermCount, 'warm-boot must not duplicate role_permissions');
    });
});
