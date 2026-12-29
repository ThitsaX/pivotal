// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {BadRequestException, ConflictException, Inject, NotFoundException} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {ActivityAction, ActivityAuditContext, ActivityAuditWriter} from '@core/audit/activity';
import {DbTarget} from '@shared/typeorm';
import {adminError, AdminErrorCode} from '../error';
import {PermissionKey} from '../model';
import {RolePermissionRepository, RoleRepository, UserRepository} from '../repository';
import {RefreshTokenRepository} from '../repository/refresh-token.repository';
import {UserManagementPolicy} from '../service';
import {DeactivateUserCommand} from './deactivate-user.command';

@CommandHandler(DeactivateUserCommand)
export class DeactivateUserHandler
    implements ICommandHandler<DeactivateUserCommand, DeactivateUserCommand.Output> {

    constructor(
        @Inject(UserRepository)
        private readonly userRepository: UserRepository,
        @Inject(RoleRepository)
        private readonly roleRepository: RoleRepository,
        @Inject(RolePermissionRepository)
        private readonly rolePermissionRepository: RolePermissionRepository,
        @Inject(RefreshTokenRepository)
        private readonly refreshTokenRepository: RefreshTokenRepository,
        @Inject(UserManagementPolicy)
        private readonly userManagementPolicy: UserManagementPolicy,
        private readonly auditWriter: ActivityAuditWriter,
    ) {
    }

    async execute(command: DeactivateUserCommand): Promise<DeactivateUserCommand.Output> {

        const audit = command.input.audit ?? new ActivityAuditContext(ActivityAction.UserDeactivate);
        return this.auditWriter.transaction(audit, async (manager) => {
            const {targetUserId, actingUserId} = command.input;
            const context = await this.userManagementPolicy.resolveManagementContext(actingUserId, manager);

            if (targetUserId === actingUserId) {
                throw new BadRequestException(adminError(AdminErrorCode.USER_SELF_LOCK));
            }

            const target = await this.userRepository.findById(targetUserId, DbTarget.Write, manager, 'pessimistic_write');

            if (target == null) {
                throw new NotFoundException(adminError(AdminErrorCode.USER_NOT_FOUND));
            }

            audit.target(target.id, target.fspId);
            const role = (await this.roleRepository.findById(target.roleId, DbTarget.Write, manager))!;

            this.userManagementPolicy.assertCanManageTargetRole(context, target, role);

            if (!target.isActive) {
                await this.auditWriter.insert(audit, {
                    outcome: 'SUCCESS', changes: {before: {isActive: false}, after: {isActive: false}},
                }, manager);
                return new DeactivateUserCommand.Output(target, role);
            }

            const grants = await this.rolePermissionRepository.findPermissionKeysByRoleId(target.roleId, DbTarget.Write, manager);

            if (grants.includes(PermissionKey.ADMIN_USERS_MANAGE)) {
                const others = await this.userRepository.countActiveUsersGrantingPermission(
                    PermissionKey.ADMIN_USERS_MANAGE,
                    target.id,
                    DbTarget.Write,
                    manager,
                );

                if (others === 0) {
                    throw new ConflictException(adminError(AdminErrorCode.USER_LAST_ADMIN));
                }
            }

            await this.userManagementPolicy.assertNotLastDfspManager(target, target.roleId, target.roleId, target.fspId, true, manager);

            await this.userRepository.deactivate(target.id, manager);
            await this.refreshTokenRepository.revokeAllForUser(target.id, manager);
            await this.userRepository.invalidateTokens(target.id, manager);

            const refreshed = (await this.userRepository.findById(target.id, DbTarget.Write, manager))!;
            await this.auditWriter.insert(audit, {
                outcome: 'SUCCESS', changes: {before: {isActive: true}, after: {isActive: refreshed.isActive}},
            }, manager);

            return new DeactivateUserCommand.Output(refreshed, role);
        });
    }
}