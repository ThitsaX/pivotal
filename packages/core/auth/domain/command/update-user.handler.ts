// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {BadRequestException, ConflictException, Inject, NotFoundException} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {ActivityAction, ActivityAuditContext, ActivityAuditWriter} from '@core/audit/activity';
import {DbTarget} from '@shared/typeorm';
import {EntityManager} from 'typeorm';
import {adminError, AdminErrorCode} from '../error';
import {PermissionKey} from '../model';
import {RolePermissionRepository, RoleRepository, UserRepository, UserUpdate} from '../repository';
import {RefreshTokenRepository} from '../repository/refresh-token.repository';
import {UserManagementPolicy} from '../service';
import {UpdateUserCommand} from './update-user.command';

@CommandHandler(UpdateUserCommand)
export class UpdateUserHandler implements ICommandHandler<UpdateUserCommand, UpdateUserCommand.Output> {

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

    async execute(command: UpdateUserCommand): Promise<UpdateUserCommand.Output> {

        const audit = command.input.audit ?? new ActivityAuditContext(ActivityAction.UserUpdate);
        return this.auditWriter.transaction(audit, async (manager) => {
            const {targetUserId, actingUserId, roleId, fspId, isActive} = command.input;
            const context = await this.userManagementPolicy.resolveManagementContext(actingUserId, manager);

            const target = await this.userRepository.findById(targetUserId, DbTarget.Write, manager, 'pessimistic_write');

            if (target == null) {
                throw new NotFoundException(adminError(AdminErrorCode.USER_NOT_FOUND));
            }

            audit.target(target.id, target.fspId);
            const targetRole = await this.roleRepository.findById(target.roleId, DbTarget.Write, manager);

            if (targetRole == null) {
                throw new BadRequestException(adminError(AdminErrorCode.USER_ROLE_NOT_FOUND));
            }

            this.userManagementPolicy.assertCanManageTargetRole(context, target, targetRole);

            const requestedFspId = fspId === undefined ? target.fspId : (fspId?.trim() || null);
            const effectiveFspId = context.globalManager ? requestedFspId : context.managementFspId;
            if (effectiveFspId !== target.fspId) {
                audit.action = ActivityAction.UserFspUpdate;
            }

            const isSelf = targetUserId === actingUserId;
            const roleChange = roleId != null && roleId !== target.roleId;
            const deactivation = isActive === false && target.isActive;

            if (isSelf && (roleChange || deactivation)) {
                throw new BadRequestException(adminError(AdminErrorCode.USER_SELF_LOCK));
            }

            const newRole = roleChange
                ? await this.roleRepository.findById(roleId!, DbTarget.Write, manager, 'pessimistic_read')
                : targetRole;

            if (newRole == null) {
                throw new BadRequestException(adminError(AdminErrorCode.USER_ROLE_NOT_FOUND));
            }

            await this.userManagementPolicy.assertCanAssignRole(context, newRole);

            if (newRole.scope === 'HUB' && effectiveFspId != null) {
                throw new BadRequestException(adminError(AdminErrorCode.USER_ADMIN_FORBIDS_FSP_ID));
            }

            if (newRole.scope === 'DFSP' && effectiveFspId == null) {
                throw new BadRequestException(adminError(AdminErrorCode.USER_DFSP_REQUIRES_FSP_ID));
            }

            if (deactivation || roleChange) {
                await this.assertNotLastAdmin(target.id, target.roleId, roleChange ? newRole.id : target.roleId, deactivation, manager);
            }

            await this.userManagementPolicy.assertNotLastDfspManager(
                target,
                target.roleId,
                newRole.id,
                effectiveFspId,
                deactivation,
                manager,
            );

            const patch: UserUpdate = {};

            if (roleChange) {
                patch.roleId = newRole.id;
            }

            if (effectiveFspId !== target.fspId) {
                patch.fspId = effectiveFspId;
            }

            if (isActive !== undefined && isActive !== target.isActive) {
                patch.isActive = isActive;
            }

            const before = {role: targetRole.code, fspId: target.fspId, isActive: target.isActive};
            if (Object.keys(patch).length > 0) {
                await this.userRepository.update(target.id, patch, manager);
            }

            await this.userRepository.invalidateTokens(target.id, manager);

            if (deactivation) {
                await this.refreshTokenRepository.revokeAllForUser(target.id, manager);
            }

            const updated = (await this.userRepository.findById(target.id, DbTarget.Write, manager))!;
            audit.target(updated.id, updated.fspId);
            await this.auditWriter.insert(audit, {
                outcome: 'SUCCESS',
                changes: {before, after: {role: newRole.code, fspId: updated.fspId, isActive: updated.isActive}},
            }, manager);

            return new UpdateUserCommand.Output(updated, newRole);
        });
    }

    private async assertNotLastAdmin(
        targetUserId:    string,
        currentRoleId:   string,
        nextRoleId:      string,
        deactivating:    boolean,
        manager:         EntityManager,
    ): Promise<void> {

        const currentKeys = await this.rolePermissionRepository.findPermissionKeysByRoleId(currentRoleId, DbTarget.Write, manager);
        const targetHoldsAdminToday = currentKeys.includes(PermissionKey.ADMIN_USERS_MANAGE);

        if (!targetHoldsAdminToday) {
            return;
        }

        if (!deactivating && currentRoleId !== nextRoleId) {
            const nextKeys = await this.rolePermissionRepository.findPermissionKeysByRoleId(nextRoleId, DbTarget.Write, manager);
            if (nextKeys.includes(PermissionKey.ADMIN_USERS_MANAGE)) {
                return;
            }
        }

        const others = await this.userRepository.countActiveUsersGrantingPermission(
            PermissionKey.ADMIN_USERS_MANAGE,
            targetUserId,
            DbTarget.Write,
            manager,
        );

        if (others === 0) {
            throw new ConflictException(adminError(AdminErrorCode.USER_LAST_ADMIN));
        }
    }
}