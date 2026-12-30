// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import { Inject, Injectable, Logger } from '@nestjs/common';
import { DbTarget } from '@shared/typeorm';
import {
    ADMIN_ROLE_CODE,
    DFSP_ADMIN_ROLE_CODE,
    DFSP_USER_ROLE_CODE,
    Menu,
    MenuPermission,
    Permission,
    PermissionKey,
    PermissionScope,
    Role,
    RolePermission,
    RoleScope,
} from '../model';
import {
    MenuPermissionRepository,
    MenuRepository,
    PermissionRepository,
    RolePermissionRepository,
    RoleRepository,
} from '../repository';

export interface RbacStepResult {
    inserted: number;
    skipped: boolean;
}

export interface RbacSeedResult {
    roles: RbacStepResult;
    permissions: RbacStepResult;
    rolePermissions: RbacStepResult;
    menus: RbacStepResult;
    menuPermissions: RbacStepResult;
}

interface RoleSeed {
    code: string;
    name: string;
    scope: RoleScope;
    description: string;
}

interface PermissionSeed {
    keyName: string;
    scope: PermissionScope;
    description: string;
}

interface MenuSeed {
    menuKey: string;
    groupLabel: string;
    label: string;
    route: string;
    sortOrder: number;
    permissionKey: string;
}

const ROLE_SEEDS: RoleSeed[] = [
    {code: ADMIN_ROLE_CODE,      name: 'System Administrator', scope: 'HUB',  description: 'Full access to all hub operations.'},
    {code: DFSP_ADMIN_ROLE_CODE, name: 'DFSP Administrator',   scope: 'DFSP', description: 'Administrator scoped to manage users within a single FSP.'},
    {code: DFSP_USER_ROLE_CODE,  name: 'DFSP Operator',        scope: 'DFSP', description: 'Operator scoped to a single FSP by fsp_id.'},
];

const PERMISSION_SEEDS: PermissionSeed[] = [
    {keyName: PermissionKey.DISPUTE_VIEW, scope: 'DFSP', description: 'View and comment on disputes involving this DFSP.'},
    {keyName: PermissionKey.DISPUTE_RESOLVE_SUBMIT, scope: 'DFSP', description: 'Submit payee resolutions.'},
    {keyName: PermissionKey.DISPUTE_RESOLVE_APPROVE, scope: 'DFSP', description: 'Approve or reject payee resolutions.'},
    {keyName: PermissionKey.DISPUTE_CANCEL_SUBMIT, scope: 'DFSP', description: 'Record a payer refund.'},
    {keyName: PermissionKey.DISPUTE_CANCEL_APPROVE, scope: 'DFSP', description: 'Approve or reject payer refunds.'},
    {keyName: PermissionKey.DISPUTE_HUB_VIEW, scope: 'HUB', description: 'View and comment on Hub disputes.'},
    {keyName: PermissionKey.HUB_CURRENCY_ADD,                scope: 'HUB',  description: 'Provision hub settlement accounts for a new currency.'},
    {keyName: PermissionKey.HUB_SIGNING_KEYS_UPDATE,         scope: 'HUB',  description: 'Register the Hub\'s JWS public key, used to verify messages the Hub signs.'},
    {keyName: PermissionKey.PARTICIPANT_LIST,                scope: 'HUB',  description: 'View the list of registered participants.'},
    {keyName: PermissionKey.PARTICIPANT_ONBOARD,             scope: 'HUB',  description: 'Onboard a new FSP into the hub.'},
    {keyName: PermissionKey.PARTICIPANT_CURRENCY_ADD,        scope: 'HUB',  description: 'Enable an additional currency for an existing participant.'},
    {keyName: PermissionKey.PARTICIPANT_ENDPOINT_REGISTER,   scope: 'HUB',  description: 'Register or replace a participant\'s callback endpoint.'},
    {keyName: PermissionKey.PARTICIPANT_SIGNING_KEYS_UPDATE, scope: 'HUB',  description: 'View and change a participant\'s JWS policy: whether Pivotal signs as them, and how strictly their signatures are verified.'},
    {keyName: PermissionKey.PARTICIPANT_ACCESS_KEY_UPDATE,   scope: 'HUB',  description: 'Update the access public key used to verify a participant\'s signed requests.'},
    {keyName: PermissionKey.PARTICIPANT_PAYER_DISPLAY_NAME_UPDATE, scope: 'HUB', description: 'View and set the payer display name used on government-to-person transfers when the sender leaves it blank.'},
    {keyName: PermissionKey.PARTICIPANT_CERT_ENROLL,          scope: 'HUB',  description: 'Sign a participant\'s certificate request and issue a client certificate.'},
    {keyName: PermissionKey.PARTICIPANT_CERT_VIEW,            scope: 'HUB',  description: 'View and download participant client certificates and their status.'},
    {keyName: PermissionKey.PARTICIPANT_CERT_REVOKE,          scope: 'HUB',  description: 'Revoke a participant client certificate before it expires.'},
    {keyName: PermissionKey.AUDIT_TRANSACTIONS_LIST,         scope: 'BOTH', description: 'Query the audited transactions list.'},
    {keyName: PermissionKey.AUDIT_TRANSACTIONS_VIEW,         scope: 'BOTH', description: 'View a single audited transaction by transfer ID.'},
    {keyName: PermissionKey.AUDIT_DISPUTES_MAKE,             scope: 'BOTH', description: 'Report, assign, or submit dispute actions for the user’s participant or the Hub.'},
    {keyName: PermissionKey.AUDIT_DISPUTES_CHECK,            scope: 'DFSP', description: 'Approve or reject dispute actions for the user’s DFSP.'},
    {keyName: PermissionKey.AUDIT_DASHBOARD_VIEW,            scope: 'BOTH', description: 'View the transaction statistics dashboard.'},
    {keyName: PermissionKey.ADMIN_USERS_MANAGE,              scope: 'HUB',  description: 'Manage portal user accounts (list, create, update, reset password, deactivate).'},
    {keyName: PermissionKey.ADMIN_DFSP_USERS_MANAGE,         scope: 'DFSP', description: 'Manage portal user accounts within the same FSP.'},
    {keyName: PermissionKey.ADMIN_ROLES_MANAGE,              scope: 'HUB',  description: 'Manage portal roles and their granted permissions.'},
    {keyName: PermissionKey.ADMIN_PERMISSIONS_LIST,          scope: 'HUB',  description: 'Browse the read-only permission catalogue.'},
];

const ROLE_GRANTS: Record<string, string[]> = {
    [ADMIN_ROLE_CODE]: PERMISSION_SEEDS.map((p) => p.keyName),
    [DFSP_ADMIN_ROLE_CODE]: [
        PermissionKey.AUDIT_TRANSACTIONS_LIST,
        PermissionKey.AUDIT_TRANSACTIONS_VIEW,
        PermissionKey.AUDIT_DASHBOARD_VIEW,
        PermissionKey.ADMIN_DFSP_USERS_MANAGE,
    ],
    [DFSP_USER_ROLE_CODE]: [
        PermissionKey.AUDIT_TRANSACTIONS_LIST,
        PermissionKey.AUDIT_TRANSACTIONS_VIEW,
        PermissionKey.AUDIT_DASHBOARD_VIEW,
    ],
};

const MENU_SEEDS: MenuSeed[] = [
    { menuKey: 'hub-add-currency', groupLabel: 'Hub', label: 'Add Currency', route: '/views/hub-add-currency', sortOrder: 10, permissionKey: PermissionKey.HUB_CURRENCY_ADD },
    { menuKey: 'hub-list-participants', groupLabel: 'Hub', label: 'List Participants', route: '/views/hub-list-participants', sortOrder: 20, permissionKey: PermissionKey.PARTICIPANT_LIST },
    { menuKey: 'hub-add-signing-keys', groupLabel: 'Hub', label: 'Hub JWS Public Key', route: '/views/hub-add-signing-keys', sortOrder: 30, permissionKey: PermissionKey.HUB_SIGNING_KEYS_UPDATE },
    { menuKey: 'participant-onboarding', groupLabel: 'Participant', label: 'Onboard FSP', route: '/views/participant-onboarding', sortOrder: 10, permissionKey: PermissionKey.PARTICIPANT_ONBOARD },
    { menuKey: 'participant-add-new-currency', groupLabel: 'Participant', label: 'Add Currency', route: '/views/participant-add-new-currency', sortOrder: 20, permissionKey: PermissionKey.PARTICIPANT_CURRENCY_ADD },
    { menuKey: 'participant-register-endpoint', groupLabel: 'Participant', label: 'Register Endpoint', route: '/views/participant-register-endpoint', sortOrder: 30, permissionKey: PermissionKey.PARTICIPANT_ENDPOINT_REGISTER },
    { menuKey: 'participant-add-signing-keys', groupLabel: 'Participant', label: 'JWS Policy', route: '/views/participant-add-signing-keys', sortOrder: 40, permissionKey: PermissionKey.PARTICIPANT_SIGNING_KEYS_UPDATE },
    { menuKey: 'participant-certificates', groupLabel: 'Participant', label: 'Certificates', route: '/views/participant-certificates', sortOrder: 50, permissionKey: PermissionKey.PARTICIPANT_CERT_VIEW },
    { menuKey: 'transactions', groupLabel: 'Audit', label: 'Find Transactions', route: '/views/transactions', sortOrder: 10, permissionKey: PermissionKey.AUDIT_TRANSACTIONS_LIST },
    { menuKey: 'disputes', groupLabel: 'Audit', label: 'Disputes', route: '/views/disputes', sortOrder: 20, permissionKey: PermissionKey.DISPUTE_VIEW },
    { menuKey: 'admin-users', groupLabel: 'Admin', label: 'Users', route: '/views/admin-users', sortOrder: 10, permissionKey: PermissionKey.ADMIN_USERS_MANAGE },
    { menuKey: 'admin-roles', groupLabel: 'Admin', label: 'Roles', route: '/views/admin-roles', sortOrder: 20, permissionKey: PermissionKey.ADMIN_ROLES_MANAGE },
    { menuKey: 'admin-permissions', groupLabel: 'Admin', label: 'Permissions', route: '/views/admin-permissions', sortOrder: 30, permissionKey: PermissionKey.ADMIN_PERMISSIONS_LIST },
];

@Injectable()
export class RbacSeeder {

    private static readonly LOGGER = new Logger(RbacSeeder.name);

    constructor(
        @Inject(RoleRepository)
        private readonly roleRepository: RoleRepository,
        @Inject(PermissionRepository)
        private readonly permissionRepository: PermissionRepository,
        @Inject(RolePermissionRepository)
        private readonly rolePermissionRepository: RolePermissionRepository,
        @Inject(MenuRepository)
        private readonly menuRepository: MenuRepository,
        @Inject(MenuPermissionRepository)
        private readonly menuPermissionRepository: MenuPermissionRepository,
    ) {
    }

    async seed(): Promise<RbacSeedResult> {

        const roles = await this.seedRoles();
        const permissions = await this.seedPermissions();
        const rolePermissions = await this.seedRolePermissions();
        const menus = await this.seedMenus();
        const menuPermissions = await this.seedMenuPermissions();

        return { roles, permissions, rolePermissions, menus, menuPermissions };
    }

    private async seedRoles(): Promise<RbacStepResult> {

        if (await this.roleRepository.count(DbTarget.Write) > 0) {
            RbacSeeder.LOGGER.log('roles already populated; skipping.');
            return { inserted: 0, skipped: true };
        }

        for (const seed of ROLE_SEEDS) {
            await this.roleRepository.save(new Role(seed.code, seed.name, seed.scope, seed.description, true));
        }

        RbacSeeder.LOGGER.log(`Seeded ${ROLE_SEEDS.length} role(s): ${ROLE_SEEDS.map((r) => r.code).join(', ')}.`);
        return { inserted: ROLE_SEEDS.length, skipped: false };
    }

    private async seedPermissions(): Promise<RbacStepResult> {

        if (await this.permissionRepository.count(DbTarget.Write) > 0) {
            RbacSeeder.LOGGER.log('permissions already populated; skipping.');
            return { inserted: 0, skipped: true };
        }

        for (const seed of PERMISSION_SEEDS) {
            await this.permissionRepository.save(new Permission(seed.keyName, seed.scope, seed.description));
        }

        RbacSeeder.LOGGER.log(`Seeded ${PERMISSION_SEEDS.length} permission(s).`);
        return { inserted: PERMISSION_SEEDS.length, skipped: false };
    }

    private async seedRolePermissions(): Promise<RbacStepResult> {

        if (await this.rolePermissionRepository.count(DbTarget.Write) > 0) {
            RbacSeeder.LOGGER.log('role_permissions already populated; skipping.');
            return { inserted: 0, skipped: true };
        }

        let inserted = 0;

        for (const [roleCode, permissionKeys] of Object.entries(ROLE_GRANTS)) {

            const role = await this.roleRepository.findByCode(roleCode, DbTarget.Write);

            if (role == null) {
                throw new Error(`Cannot seed role_permissions: role '${roleCode}' not found.`);
            }

            for (const permissionKey of permissionKeys) {

                const permission = await this.permissionRepository.findByKeyName(permissionKey, DbTarget.Write);

                if (permission == null) {
                    throw new Error(`Cannot seed role_permissions: permission '${permissionKey}' not found.`);
                }

                await this.rolePermissionRepository.save(new RolePermission(role.id, permission.id));
                inserted += 1;
            }
        }

        RbacSeeder.LOGGER.log(`Seeded ${inserted} role_permission link(s).`);
        return { inserted, skipped: false };
    }

    private async seedMenus(): Promise<RbacStepResult> {

        if (await this.menuRepository.count(DbTarget.Write) > 0) {
            RbacSeeder.LOGGER.log('menus already populated; skipping.');
            return { inserted: 0, skipped: true };
        }

        for (const seed of MENU_SEEDS) {
            await this.menuRepository.save(new Menu(
                seed.menuKey,
                seed.groupLabel,
                seed.label,
                seed.route,
                seed.sortOrder,
            ));
        }

        RbacSeeder.LOGGER.log(`Seeded ${MENU_SEEDS.length} menu(s).`);
        return { inserted: MENU_SEEDS.length, skipped: false };
    }

    private async seedMenuPermissions(): Promise<RbacStepResult> {

        if (await this.menuPermissionRepository.count(DbTarget.Write) > 0) {
            RbacSeeder.LOGGER.log('menu_permissions already populated; skipping.');
            return { inserted: 0, skipped: true };
        }

        let inserted = 0;

        for (const seed of MENU_SEEDS) {

            const menu = await this.menuRepository.findByMenuKey(seed.menuKey, DbTarget.Write);

            if (menu == null) {
                throw new Error(`Cannot seed menu_permissions: menu '${seed.menuKey}' not found.`);
            }

            const permission = await this.permissionRepository.findByKeyName(seed.permissionKey, DbTarget.Write);

            if (permission == null) {
                throw new Error(`Cannot seed menu_permissions: permission '${seed.permissionKey}' not found.`);
            }

            await this.menuPermissionRepository.save(new MenuPermission(menu.id, permission.id));
            inserted += 1;
        }

        const disputesMenu = await this.menuRepository.findByMenuKey('disputes', DbTarget.Write);
        const hubView = await this.permissionRepository.findByKeyName(PermissionKey.DISPUTE_HUB_VIEW, DbTarget.Write);
        if (disputesMenu && hubView) {
            await this.menuPermissionRepository.save(new MenuPermission(disputesMenu.id, hubView.id));
            inserted += 1;
        }

        const usersMenu = await this.menuRepository.findByMenuKey('admin-users', DbTarget.Write);
        const dfspUsersPermission = await this.permissionRepository.findByKeyName(PermissionKey.ADMIN_DFSP_USERS_MANAGE, DbTarget.Write);

        if (usersMenu != null && dfspUsersPermission != null) {
            await this.menuPermissionRepository.save(new MenuPermission(usersMenu.id, dfspUsersPermission.id));
            inserted += 1;
        }


        RbacSeeder.LOGGER.log(`Seeded ${inserted} menu_permission link(s).`);
        return { inserted, skipped: false };
    }
}
