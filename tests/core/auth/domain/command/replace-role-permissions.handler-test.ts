import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {BadRequestException, ConflictException, NotFoundException} from '@nestjs/common';
import {
    PermissionRepository,
    RolePermissionRepository,
    RoleRepository,
    UserRepository,
} from '../../../../../packages/core/auth/domain';
import {ReplaceRolePermissionsCommand, ReplaceRolePermissionsHandler}
    from '../../../../../packages/core/auth/domain/command';
import {ADMIN_ROLE_CODE, DFSP_ADMIN_ROLE_CODE, DFSP_USER_ROLE_CODE, Permission, PermissionKey, PermissionScope, Role, RoleScope} from '../../../../../packages/core/auth/domain/model';

interface State {
    rolesById:           Map<string, Role>;
    permissionsByKey:    Map<string, Permission>;
    currentKeysByRoleId: Map<string, string[]>;
    replaceCalls:        Array<{roleId: string; permissionIds: string[]}>;
    invalidateForRoleCalls: string[];
}

// Inline scope map so tests don't need to import the seed catalogue.
const PERMISSION_SCOPES: Record<string, PermissionScope> = {
    [PermissionKey.ADMIN_USERS_MANAGE]:        'HUB',
    [PermissionKey.ADMIN_ROLES_MANAGE]:        'HUB',
    [PermissionKey.ADMIN_PERMISSIONS_LIST]:    'HUB',
    [PermissionKey.ADMIN_DFSP_USERS_MANAGE]:   'DFSP',
    [PermissionKey.AUDIT_TRANSACTIONS_LIST]:   'BOTH',
    [PermissionKey.AUDIT_TRANSACTIONS_VIEW]:   'BOTH',
    [PermissionKey.PARTICIPANT_LIST]:          'HUB',
    [PermissionKey.PARTICIPANT_ACCESS_KEY_UPDATE]: 'HUB',
    [PermissionKey.SETTINGS_APPEARANCE_UPDATE]:    'HUB',
};

function freshState(): State {
    const state: State = {
        rolesById:           new Map(),
        permissionsByKey:    new Map(),
        currentKeysByRoleId: new Map(),
        replaceCalls:        [],
        invalidateForRoleCalls: [],
    };

    const allKeys = Object.keys(PERMISSION_SCOPES);
    for (const [i, key] of allKeys.entries()) {
        const p = new Permission(key, PERMISSION_SCOPES[key], `${key} desc`, `perm-${i + 1}`);
        state.permissionsByKey.set(key, p);
    }

    // Synthesise a DFSP-only permission so we can exercise the HUB×DFSP mismatch branch.
    state.permissionsByKey.set('dfsp.only.action', new Permission('dfsp.only.action', 'DFSP', 'DFSP-only test perm', 'perm-dfsp-only'));

    return state;
}

function addSystemRole(state: State, id: string, code: string, scope: RoleScope, currentKeys: string[]): Role {
    const r = new Role(code, code, scope, null, true, id);
    state.rolesById.set(id, r);
    state.currentKeysByRoleId.set(id, currentKeys);
    return r;
}

function addUserRole(state: State, id: string, code: string, scope: RoleScope, currentKeys: string[]): Role {
    const r = new Role(code, code, scope, null, false, id);
    state.rolesById.set(id, r);
    state.currentKeysByRoleId.set(id, currentKeys);
    return r;
}

function makeHandler(state: State): ReplaceRolePermissionsHandler {
    const roleRepo = {
        async findById(id: string): Promise<Role | null> {
            return state.rolesById.get(id) ?? null;
        },
    } as unknown as RoleRepository;

    const permRepo = {
        async findByKeyNames(keys: string[]): Promise<Permission[]> {
            return keys
                .map((k) => state.permissionsByKey.get(k))
                .filter((p): p is Permission => p != null);
        },
    } as unknown as PermissionRepository;

    const rpRepo = {
        async findPermissionKeysByRoleId(roleId: string): Promise<string[]> {
            return state.currentKeysByRoleId.get(roleId) ?? [];
        },
        async replaceForRole(roleId: string, permissionIds: string[]): Promise<void> {
            state.replaceCalls.push({roleId, permissionIds});
        },
    } as unknown as RolePermissionRepository;

    const userRepo = {
        async invalidateTokensForRole(roleId: string): Promise<void> {
            state.invalidateForRoleCalls.push(roleId);
        },
    } as unknown as UserRepository;

    return new ReplaceRolePermissionsHandler(roleRepo, permRepo, rpRepo, userRepo);
}

describe('ReplaceRolePermissionsHandler', () => {

    it('atomically replaces the permission set and invalidates tokens for everyone in the role', async () => {

        const state = freshState();
        addUserRole(state, 'role-ops', 'OPS', 'HUB',[PermissionKey.PARTICIPANT_LIST]);

        const output = await makeHandler(state).execute(new ReplaceRolePermissionsCommand(
            new ReplaceRolePermissionsCommand.Input('role-ops', [
                PermissionKey.AUDIT_TRANSACTIONS_LIST,
                PermissionKey.AUDIT_TRANSACTIONS_VIEW,
            ]),
        ));

        assert.equal(state.replaceCalls.length, 1);
        assert.equal(state.replaceCalls[0].roleId, 'role-ops');
        assert.equal(state.replaceCalls[0].permissionIds.length, 2);
        assert.deepEqual(state.invalidateForRoleCalls, ['role-ops']);
        assert.deepEqual(output.permissionKeys.sort(), [
            PermissionKey.AUDIT_TRANSACTIONS_LIST,
            PermissionKey.AUDIT_TRANSACTIONS_VIEW,
        ].sort());
    });

    it('deduplicates incoming permission keys', async () => {

        const state = freshState();
        addUserRole(state, 'role-ops', 'OPS', 'HUB',[]);

        await makeHandler(state).execute(new ReplaceRolePermissionsCommand(
            new ReplaceRolePermissionsCommand.Input('role-ops', [
                PermissionKey.AUDIT_TRANSACTIONS_LIST,
                PermissionKey.AUDIT_TRANSACTIONS_LIST,
                PermissionKey.AUDIT_TRANSACTIONS_VIEW,
            ]),
        ));

        assert.equal(state.replaceCalls[0].permissionIds.length, 2);
    });

    it('rejects 404 when the role does not exist', async () => {

        const state = freshState();
        await assert.rejects(
            makeHandler(state).execute(new ReplaceRolePermissionsCommand(
                new ReplaceRolePermissionsCommand.Input('missing', []),
            )),
            (error: unknown) => error instanceof NotFoundException
                && (error.getResponse() as {code: string}).code === 'ADMIN_ROLE_NOT_FOUND',
        );
    });

    it('rejects 400 PERMISSION_NOT_FOUND when an incoming key does not exist', async () => {

        const state = freshState();
        addUserRole(state, 'role-ops', 'OPS', 'HUB',[]);

        await assert.rejects(
            makeHandler(state).execute(new ReplaceRolePermissionsCommand(
                new ReplaceRolePermissionsCommand.Input('role-ops', ['does.not.exist']),
            )),
            (error: unknown) => error instanceof BadRequestException
                && (error.getResponse() as {code: string}).code === 'ADMIN_PERMISSION_NOT_FOUND',
        );
        assert.equal(state.replaceCalls.length, 0);
    });

    it('rejects 409 ROLE_CANNOT_REMOVE_ADMIN_KEY when ADMIN would lose an admin.* key', async () => {

        const state = freshState();
        addSystemRole(state, 'role-admin', ADMIN_ROLE_CODE, 'HUB',[
            PermissionKey.ADMIN_USERS_MANAGE,
            PermissionKey.ADMIN_ROLES_MANAGE,
            PermissionKey.AUDIT_TRANSACTIONS_LIST,
        ]);

        // Payload drops ADMIN_USERS_MANAGE — must be rejected.
        await assert.rejects(
            makeHandler(state).execute(new ReplaceRolePermissionsCommand(
                new ReplaceRolePermissionsCommand.Input('role-admin', [
                    PermissionKey.ADMIN_ROLES_MANAGE,
                    PermissionKey.AUDIT_TRANSACTIONS_LIST,
                ]),
            )),
            (error: unknown) => error instanceof ConflictException
                && (error.getResponse() as {code: string}).code === 'ADMIN_ROLE_CANNOT_REMOVE_ADMIN_KEY',
        );
        assert.equal(state.replaceCalls.length, 0);
        assert.equal(state.invalidateForRoleCalls.length, 0);
    });

    it('rejects 409 ROLE_CANNOT_REMOVE_ADMIN_KEY when DFSP_ADMIN would lose its admin key', async () => {

        const state = freshState();
        addSystemRole(state, 'role-dfsp-admin', DFSP_ADMIN_ROLE_CODE, 'DFSP',[
            PermissionKey.ADMIN_DFSP_USERS_MANAGE,
            PermissionKey.AUDIT_TRANSACTIONS_LIST,
        ]);

        await assert.rejects(
            makeHandler(state).execute(new ReplaceRolePermissionsCommand(
                new ReplaceRolePermissionsCommand.Input('role-dfsp-admin', [PermissionKey.AUDIT_TRANSACTIONS_LIST]),
            )),
            (error: unknown) => error instanceof ConflictException
                && (error.getResponse() as {code: string}).code === 'ADMIN_ROLE_CANNOT_REMOVE_ADMIN_KEY',
        );
        assert.equal(state.replaceCalls.length, 0);
        assert.equal(state.invalidateForRoleCalls.length, 0);
    });

    it('allows DFSP_USER system role to drop accidental admin.dfsp-users.manage grants', async () => {

        const state = freshState();
        addSystemRole(state, 'role-dfsp-user', DFSP_USER_ROLE_CODE, 'DFSP',[
            PermissionKey.ADMIN_DFSP_USERS_MANAGE,
            PermissionKey.AUDIT_TRANSACTIONS_LIST,
        ]);

        await makeHandler(state).execute(new ReplaceRolePermissionsCommand(
            new ReplaceRolePermissionsCommand.Input('role-dfsp-user', [PermissionKey.AUDIT_TRANSACTIONS_LIST]),
        ));

        assert.equal(state.replaceCalls.length, 1);
        assert.deepEqual(state.invalidateForRoleCalls, ['role-dfsp-user']);
    });
    it('allows system role edits that keep all admin.* keys and add/remove non-admin keys', async () => {

        const state = freshState();
        addSystemRole(state, 'role-admin', ADMIN_ROLE_CODE, 'HUB',[
            PermissionKey.ADMIN_USERS_MANAGE,
            PermissionKey.ADMIN_ROLES_MANAGE,
            PermissionKey.AUDIT_TRANSACTIONS_LIST,
        ]);

        await makeHandler(state).execute(new ReplaceRolePermissionsCommand(
            new ReplaceRolePermissionsCommand.Input('role-admin', [
                PermissionKey.ADMIN_USERS_MANAGE,
                PermissionKey.ADMIN_ROLES_MANAGE,
                PermissionKey.PARTICIPANT_LIST,
            ]),
        ));

        assert.equal(state.replaceCalls.length, 1);
        assert.deepEqual(state.invalidateForRoleCalls, ['role-admin']);
    });

    it('non-system roles can drop admin.* keys freely', async () => {

        const state = freshState();
        addUserRole(state, 'role-custom', 'CUSTOM', 'HUB', [PermissionKey.ADMIN_USERS_MANAGE]);

        await makeHandler(state).execute(new ReplaceRolePermissionsCommand(
            new ReplaceRolePermissionsCommand.Input('role-custom', [PermissionKey.PARTICIPANT_LIST]),
        ));

        assert.equal(state.replaceCalls.length, 1);
        assert.deepEqual(state.invalidateForRoleCalls, ['role-custom']);
    });

    it('rejects 400 ROLE_PERMISSION_SCOPE_MISMATCH when a HUB role is given a DFSP-only perm', async () => {

        const state = freshState();
        addUserRole(state, 'role-hub', 'HUB_ROLE', 'HUB', []);

        await assert.rejects(
            makeHandler(state).execute(new ReplaceRolePermissionsCommand(
                new ReplaceRolePermissionsCommand.Input('role-hub', ['dfsp.only.action']),
            )),
            (error: unknown) => error instanceof BadRequestException
                && (error.getResponse() as {code: string}).code === 'ADMIN_ROLE_PERMISSION_SCOPE_MISMATCH',
        );
        assert.equal(state.replaceCalls.length, 0);
        assert.equal(state.invalidateForRoleCalls.length, 0);
    });

    it('allows a custom HUB operator role to manage portal appearance', async () => {

        const state = freshState();
        const role = addUserRole(state, 'role-ops', 'OPS', 'HUB', []);
        const key = PermissionKey.SETTINGS_APPEARANCE_UPDATE;

        await makeHandler(state).execute(new ReplaceRolePermissionsCommand(
            new ReplaceRolePermissionsCommand.Input(role.id, [key]),
        ));

        assert.deepEqual(state.replaceCalls, [{
            roleId: role.id,
            permissionIds: [state.permissionsByKey.get(key)!.id],
        }]);
        assert.deepEqual(state.invalidateForRoleCalls, [role.id]);
    });

    for (const key of [PermissionKey.PARTICIPANT_ACCESS_KEY_UPDATE, PermissionKey.SETTINGS_APPEARANCE_UPDATE]) {
        it(`rejects assigning HUB-only ${key} to a DFSP role without changing grants or sessions`, async () => {

            const state = freshState();
            addUserRole(state, 'role-dfsp', 'DFSP_ROLE', 'DFSP', []);

            await assert.rejects(
                makeHandler(state).execute(new ReplaceRolePermissionsCommand(
                    new ReplaceRolePermissionsCommand.Input('role-dfsp', [key]),
                )),
                (error: unknown) => error instanceof BadRequestException
                    && (error.getResponse() as {code: string}).code === 'ADMIN_ROLE_PERMISSION_SCOPE_MISMATCH',
            );
            assert.equal(state.replaceCalls.length, 0);
            assert.equal(state.invalidateForRoleCalls.length, 0);
        });
    }

    it('allows BOTH-scoped perms to be assigned to either HUB or DFSP roles', async () => {

        const state = freshState();
        addUserRole(state, 'role-dfsp', 'DFSP_ROLE', 'DFSP', []);

        await makeHandler(state).execute(new ReplaceRolePermissionsCommand(
            new ReplaceRolePermissionsCommand.Input('role-dfsp', [
                PermissionKey.AUDIT_TRANSACTIONS_LIST,
                PermissionKey.AUDIT_TRANSACTIONS_VIEW,
            ]),
        ));

        assert.equal(state.replaceCalls.length, 1);
    });
});
