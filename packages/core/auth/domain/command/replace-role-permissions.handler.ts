// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {BadRequestException, ConflictException, Inject, NotFoundException} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {ActivityAction, ActivityAuditContext, ActivityAuditWriter} from '@core/audit/activity';
import {DbTarget} from '@shared/typeorm';
import {adminError, AdminErrorCode} from '../error';
import {ADMIN_ROLE_CODE, DFSP_ADMIN_ROLE_CODE} from '../model';
import {PermissionRepository, RolePermissionRepository, RoleRepository, UserRepository} from '../repository';
import {ReplaceRolePermissionsCommand} from './replace-role-permissions.command';

const ADMIN_KEY_PREFIX = 'admin.';
const ADMIN_PERMISSION_LOCKED_ROLE_CODES = new Set([ADMIN_ROLE_CODE, DFSP_ADMIN_ROLE_CODE]);

@CommandHandler(ReplaceRolePermissionsCommand)
export class ReplaceRolePermissionsHandler
    implements ICommandHandler<ReplaceRolePermissionsCommand, ReplaceRolePermissionsCommand.Output> {

    constructor(
        @Inject(RoleRepository)
        private readonly roleRepository: RoleRepository,
        @Inject(PermissionRepository)
        private readonly permissionRepository: PermissionRepository,
        @Inject(RolePermissionRepository)
        private readonly rolePermissionRepository: RolePermissionRepository,
        @Inject(UserRepository)
        private readonly userRepository: UserRepository,
        private readonly auditWriter: ActivityAuditWriter,
    ) {
    }

    async execute(command: ReplaceRolePermissionsCommand): Promise<ReplaceRolePermissionsCommand.Output> {

        const audit = command.input.audit ?? new ActivityAuditContext(ActivityAction.RolePermissionsUpdate);
        return this.auditWriter.transaction(audit, async (manager) => {
            const {roleId, permissionKeys} = command.input;

            const role = await this.roleRepository.findById(roleId, DbTarget.Write, manager, 'pessimistic_write');

            if (role == null) {
                throw new NotFoundException(adminError(AdminErrorCode.ROLE_NOT_FOUND));
            }

            audit.target(role.id);
            const dedupedKeys = Array.from(new Set(permissionKeys));

            const resolved = await this.permissionRepository.findByKeyNames(dedupedKeys, DbTarget.Write, manager);

            if (resolved.length !== dedupedKeys.length) {
                throw new BadRequestException(adminError(AdminErrorCode.PERMISSION_NOT_FOUND));
            }

            const mismatched = resolved.filter((p) => p.scope !== 'BOTH' && p.scope !== role.scope);

            if (mismatched.length > 0) {
                throw new BadRequestException(adminError(AdminErrorCode.ROLE_PERMISSION_SCOPE_MISMATCH));
            }

            const currentKeys = await this.rolePermissionRepository.findPermissionKeysByRoleId(role.id, DbTarget.Write, manager);
            if (role.isSystem && ADMIN_PERMISSION_LOCKED_ROLE_CODES.has(role.code)) {
                const currentAdminKeys = currentKeys.filter((k) => k.startsWith(ADMIN_KEY_PREFIX));
                const nextKeySet = new Set(dedupedKeys);
                const removedAdminKey = currentAdminKeys.find((k) => !nextKeySet.has(k));

                if (removedAdminKey != null) {
                    throw new ConflictException(adminError(AdminErrorCode.ROLE_CANNOT_REMOVE_ADMIN_KEY));
                }
            }

            const permissionIds = resolved.map((p) => p.id);

            await this.rolePermissionRepository.replaceForRole(role.id, permissionIds, manager);
            await this.userRepository.invalidateTokensForRole(role.id, manager);

            const finalKeys = resolved.map((p) => p.keyName).sort();
            await this.auditWriter.insert(audit, {
                outcome: 'SUCCESS',
                changes: {before: {permissions: [...currentKeys].sort()}, after: {permissions: finalKeys}},
            }, manager);

            return new ReplaceRolePermissionsCommand.Output(role.id, finalKeys);
        });
    }
}
