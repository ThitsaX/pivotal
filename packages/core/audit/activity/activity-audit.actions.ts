// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.

export const ActivityAction = {
    UserCreate: 'USER.CREATE',
    UserUpdate: 'USER.UPDATE',
    UserFspUpdate: 'USER.FSP_UPDATE',
    UserDeactivate: 'USER.DEACTIVATE',
    UserPasswordReset: 'USER.PASSWORD_RESET',
    RoleCreate: 'ROLE.CREATE',
    RoleUpdate: 'ROLE.UPDATE',
    RoleDelete: 'ROLE.DELETE',
    RolePermissionsUpdate: 'ROLE.PERMISSIONS_UPDATE',
    Login: 'AUTH.LOGIN',
    Logout: 'AUTH.LOGOUT',
    PasswordChange: 'AUTH.PASSWORD_CHANGE',
    AttemptLock: 'AUTH.ATTEMPT_LOCK',
    AccessKeyUpdate: 'PARTICIPANT.ACCESS_KEY_UPDATE',
    JwsPolicyUpdate: 'PARTICIPANT.JWS_POLICY_UPDATE',
    CertificateEnroll: 'CERTIFICATE.ENROLL',
    CertificateRevoke: 'CERTIFICATE.REVOKE',
    Onboard: 'PARTICIPANT.ONBOARD',
    FspCurrencyAdd: 'PARTICIPANT.CURRENCY_ADD',
    EndpointUpdate: 'PARTICIPANT.ENDPOINT_UPDATE',
    HubCurrencyAdd: 'HUB.CURRENCY_ADD',
    HubSigningKeyUpdate: 'HUB.SIGNING_KEY_UPDATE',
    FspSigningKeysUpdate: 'PARTICIPANT.SIGNING_KEYS_UPDATE',
    SigningKeyGenerate: 'PARTICIPANT.SIGNING_KEY_GENERATE',
    ReportRequest: 'REPORT.REQUEST',
    ReportDownloadUrlIssue: 'REPORT.DOWNLOAD_URL_ISSUE',
    ReportDownload: 'REPORT.DOWNLOAD',
} as const;

export type ActivityAction = typeof ActivityAction[keyof typeof ActivityAction];

interface ActionDefinition {
    resourceType: string;
    dfspVisible?: boolean;
    fields?: readonly string[];
    redactedFields?: readonly string[];
}

const userFields = ['role', 'fspId', 'isActive'];
const lockFields = ['failedLoginAttempts', 'lockedUntil'];
const passwordFields = ['mustChangePassword'];
const roleFields = ['code', 'name', 'scope'];
const certificateFields = ['status', 'fingerprint', 'validFrom', 'validTo'];

export const activityActions: Readonly<Record<ActivityAction, ActionDefinition>> = {
    [ActivityAction.UserCreate]: {
        resourceType: 'USER', dfspVisible: true, fields: ['email', ...userFields, ...passwordFields],
        redactedFields: ['password'],
    },
    [ActivityAction.UserUpdate]: {resourceType: 'USER', dfspVisible: true, fields: userFields},
    [ActivityAction.UserFspUpdate]: {resourceType: 'USER', fields: userFields},
    [ActivityAction.UserDeactivate]: {resourceType: 'USER', dfspVisible: true, fields: ['isActive']},
    [ActivityAction.UserPasswordReset]: {
        resourceType: 'USER', dfspVisible: true, fields: passwordFields, redactedFields: ['password'],
    },
    [ActivityAction.RoleCreate]: {resourceType: 'ROLE', fields: roleFields, redactedFields: ['description']},
    [ActivityAction.RoleUpdate]: {resourceType: 'ROLE', fields: roleFields, redactedFields: ['description']},
    [ActivityAction.RoleDelete]: {resourceType: 'ROLE', fields: roleFields, redactedFields: ['description']},
    [ActivityAction.RolePermissionsUpdate]: {resourceType: 'ROLE', fields: ['permissions']},
    [ActivityAction.Login]: {resourceType: 'USER', dfspVisible: true, fields: lockFields},
    [ActivityAction.Logout]: {resourceType: 'SESSION', dfspVisible: true},
    [ActivityAction.PasswordChange]: {
        resourceType: 'USER', dfspVisible: true, fields: passwordFields, redactedFields: ['password'],
    },
    [ActivityAction.AttemptLock]: {resourceType: 'USER', fields: lockFields},
    [ActivityAction.AccessKeyUpdate]: {
        resourceType: 'PARTICIPANT', dfspVisible: true, redactedFields: ['accessPublicKey'],
    },
    [ActivityAction.JwsPolicyUpdate]: {
        resourceType: 'PARTICIPANT', dfspVisible: true, fields: ['jwsSignEnabled', 'jwsVerifyMode', 'jwsSignActivatedAt'],
    },
    [ActivityAction.CertificateEnroll]: {
        resourceType: 'CERTIFICATE', dfspVisible: true, fields: [...certificateFields, 'retiredCertificates'],
    },
    [ActivityAction.CertificateRevoke]: {
        resourceType: 'CERTIFICATE', dfspVisible: true, fields: ['status', 'revokedAt'], redactedFields: ['note'],
    },
    [ActivityAction.Onboard]: {
        resourceType: 'PARTICIPANT', dfspVisible: true, fields: ['name', 'currencies', 'callbackEndpoints'],
        redactedFields: ['accessPublicKey', 'jwsPublicKey', 'jwsPrivateKey'],
    },
    [ActivityAction.FspCurrencyAdd]: {resourceType: 'PARTICIPANT', dfspVisible: true, fields: ['currencies']},
    [ActivityAction.EndpointUpdate]: {resourceType: 'PARTICIPANT', dfspVisible: true, fields: ['callbackEndpoints']},
    [ActivityAction.HubCurrencyAdd]: {resourceType: 'CURRENCY', fields: ['currency']},
    [ActivityAction.HubSigningKeyUpdate]: {resourceType: 'SIGNING_KEY', redactedFields: ['jwsPublicKey', 'jwsPrivateKey']},
    [ActivityAction.FspSigningKeysUpdate]: {resourceType: 'SIGNING_KEY', redactedFields: ['jwsPublicKey', 'jwsPrivateKey']},
    [ActivityAction.SigningKeyGenerate]: {resourceType: 'SIGNING_KEY', fields: ['size'], redactedFields: ['jwsPrivateKey']},
    [ActivityAction.ReportRequest]: {resourceType: 'REPORT', fields: ['status', 'fileType']},
    [ActivityAction.ReportDownloadUrlIssue]: {resourceType: 'REPORT'},
    [ActivityAction.ReportDownload]: {resourceType: 'REPORT'},
};

export const activityOutcomes = ['SUCCESS', 'FAILURE', 'DENIED', 'UNKNOWN'] as const;
export type ActivityOutcome = typeof activityOutcomes[number];
