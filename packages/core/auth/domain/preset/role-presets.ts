// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {PermissionKey} from '../model/permission-key';
import {RoleScope} from '../model/role-scope';

export interface RolePreset {
    key:            string;
    label:          string;
    description:    string;
    scope:          RoleScope;
    permissionKeys: string[];
}

export const ROLE_PRESETS: readonly RolePreset[] = [
    {
        key:         'full-admin',
        label:       'Full Admin',
        description: 'Every hub-side permission, plus audit. Equivalent to the seeded ADMIN role.',
        scope:       'HUB',
        permissionKeys: [
            PermissionKey.DISPUTE_HUB_VIEW,
            PermissionKey.HUB_CURRENCY_ADD,
            PermissionKey.HUB_SIGNING_KEYS_UPDATE,
            PermissionKey.PARTICIPANT_LIST,
            PermissionKey.PARTICIPANT_ONBOARD,
            PermissionKey.PARTICIPANT_CURRENCY_ADD,
            PermissionKey.PARTICIPANT_ENDPOINT_REGISTER,
            PermissionKey.PARTICIPANT_SIGNING_KEYS_UPDATE,
            PermissionKey.PARTICIPANT_ACCESS_KEY_UPDATE,
            PermissionKey.PARTICIPANT_PAYER_DISPLAY_NAME_UPDATE,
            PermissionKey.PARTICIPANT_CERT_ENROLL,
            PermissionKey.PARTICIPANT_CERT_VIEW,
            PermissionKey.PARTICIPANT_CERT_REVOKE,
            PermissionKey.AUDIT_TRANSACTIONS_LIST,
            PermissionKey.AUDIT_TRANSACTIONS_VIEW,
            PermissionKey.AUDIT_DISPUTES_MAKE,
            PermissionKey.AUDIT_DASHBOARD_VIEW,
            PermissionKey.ADMIN_USERS_MANAGE,
            PermissionKey.ADMIN_ROLES_MANAGE,
            PermissionKey.ADMIN_PERMISSIONS_LIST,
        ],
    },
    {
        key:         'hub-onboarder',
        label:       'Hub Onboarder',
        description: 'Onboard new FSPs and manage their endpoints, currencies, and signing keys. No admin or hub-currency rights.',
        scope:       'HUB',
        permissionKeys: [
            PermissionKey.PARTICIPANT_LIST,
            PermissionKey.PARTICIPANT_ONBOARD,
            PermissionKey.PARTICIPANT_CURRENCY_ADD,
            PermissionKey.PARTICIPANT_ENDPOINT_REGISTER,
            PermissionKey.PARTICIPANT_SIGNING_KEYS_UPDATE,
            PermissionKey.PARTICIPANT_ACCESS_KEY_UPDATE,
            PermissionKey.PARTICIPANT_PAYER_DISPLAY_NAME_UPDATE,
            // Enrolls and inspects, but cannot revoke. Withdrawing a certificate cuts a DFSP off
            // mid-operation, which is a different decision from onboarding one.
            PermissionKey.PARTICIPANT_CERT_ENROLL,
            PermissionKey.PARTICIPANT_CERT_VIEW,
        ],
    },
    {
        key:         'hub-settlement-currency',
        label:       'Hub Settlement & Currency',
        description: 'Add hub-level settlement currencies and manage participant currency + signing-key configuration.',
        scope:       'HUB',
        permissionKeys: [
            PermissionKey.HUB_CURRENCY_ADD,
            PermissionKey.HUB_SIGNING_KEYS_UPDATE,
            PermissionKey.PARTICIPANT_LIST,
            PermissionKey.PARTICIPANT_CURRENCY_ADD,
            PermissionKey.PARTICIPANT_SIGNING_KEYS_UPDATE,
        ],
    },
    {
        key:         'hub-compliance-audit',
        label:       'Hub Compliance / Audit',
        description: 'Read-only audit visibility across all FSPs. No write rights.',
        scope:       'HUB',
        permissionKeys: [
            PermissionKey.AUDIT_TRANSACTIONS_LIST,
            PermissionKey.AUDIT_TRANSACTIONS_VIEW,
        ],
    },
    {
        key:         'hub-dispute-maker',
        label:       'Hub Dispute Maker',
        description: 'Review and assign reported disputes.',
        scope:       'HUB',
        permissionKeys: [
            PermissionKey.DISPUTE_HUB_VIEW,
            PermissionKey.AUDIT_TRANSACTIONS_LIST,
            PermissionKey.AUDIT_TRANSACTIONS_VIEW,
            PermissionKey.AUDIT_DISPUTES_MAKE,
        ],
    },
    {
        key:         'dfsp-dispute-maker',
        label:       'DFSP Dispute Maker',
        description: 'Report disputes and submit resolution or debit cancellation records for one FSP.',
        scope:       'DFSP',
        permissionKeys: [
            PermissionKey.DISPUTE_VIEW,
            PermissionKey.DISPUTE_RESOLVE_SUBMIT,
            PermissionKey.DISPUTE_CANCEL_SUBMIT,
            PermissionKey.AUDIT_TRANSACTIONS_LIST,
            PermissionKey.AUDIT_TRANSACTIONS_VIEW,
            PermissionKey.AUDIT_DISPUTES_MAKE,
        ],
    },
    {
        key:         'dfsp-dispute-checker',
        label:       'DFSP Dispute Checker',
        description: 'Review and approve or reject submitted dispute actions for one FSP.',
        scope:       'DFSP',
        permissionKeys: [
            PermissionKey.DISPUTE_VIEW,
            PermissionKey.DISPUTE_RESOLVE_APPROVE,
            PermissionKey.DISPUTE_CANCEL_APPROVE,
            PermissionKey.AUDIT_TRANSACTIONS_LIST,
            PermissionKey.AUDIT_TRANSACTIONS_VIEW,
            PermissionKey.AUDIT_DISPUTES_CHECK,
        ],
    },
    {
        key:         'dfsp-operator',
        label:       'DFSP Operator',
        description: 'Audit visibility scoped to a single FSP. Equivalent to the seeded DFSP_USER role.',
        scope:       'DFSP',
        permissionKeys: [
            PermissionKey.AUDIT_TRANSACTIONS_LIST,
            PermissionKey.AUDIT_TRANSACTIONS_VIEW,
            PermissionKey.AUDIT_DASHBOARD_VIEW,
        ],
    },
    {
        key:         'dfsp-admin',
        label:       'DFSP Administrator',
        description: 'Audit visibility and user management scoped to a single FSP. Equivalent to the seeded DFSP_ADMIN role.',
        scope:       'DFSP',
        permissionKeys: [
            PermissionKey.AUDIT_TRANSACTIONS_LIST,
            PermissionKey.AUDIT_TRANSACTIONS_VIEW,
            PermissionKey.AUDIT_DASHBOARD_VIEW,
            PermissionKey.ADMIN_DFSP_USERS_MANAGE,
        ],
    },
    {
        key:         'user-role-manager',
        label:       'User & Role Manager',
        description: 'Manage portal users, roles, and the permission catalogue. No hub-operations or audit rights.',
        scope:       'HUB',
        permissionKeys: [
            PermissionKey.ADMIN_USERS_MANAGE,
            PermissionKey.ADMIN_ROLES_MANAGE,
            PermissionKey.ADMIN_PERMISSIONS_LIST,
        ],
    },
];
