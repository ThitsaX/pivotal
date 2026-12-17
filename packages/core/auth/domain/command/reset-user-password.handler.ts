// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject, NotFoundException} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {ActivityAction, ActivityAuditContext, ActivityAuditWriter} from '@core/audit/activity';
import {DbTarget} from '@shared/typeorm';
import {adminError, AdminErrorCode} from '../error';
import {RoleRepository, UserRepository} from '../repository';
import {RefreshTokenRepository} from '../repository/refresh-token.repository';
import {PasswordService, TempPasswordService, UserManagementPolicy} from '../service';
import {ResetUserPasswordCommand} from './reset-user-password.command';

@CommandHandler(ResetUserPasswordCommand)
export class ResetUserPasswordHandler
    implements ICommandHandler<ResetUserPasswordCommand, ResetUserPasswordCommand.Output> {

    constructor(
        @Inject(UserRepository)
        private readonly userRepository: UserRepository,
        @Inject(RoleRepository)
        private readonly roleRepository: RoleRepository,
        @Inject(RefreshTokenRepository)
        private readonly refreshTokenRepository: RefreshTokenRepository,
        @Inject(PasswordService)
        private readonly passwordService: PasswordService,
        @Inject(TempPasswordService)
        private readonly tempPasswordService: TempPasswordService,
        @Inject(UserManagementPolicy)
        private readonly userManagementPolicy: UserManagementPolicy,
        private readonly auditWriter: ActivityAuditWriter,
    ) {
    }

    async execute(command: ResetUserPasswordCommand): Promise<ResetUserPasswordCommand.Output> {

        const audit = command.input.audit ?? new ActivityAuditContext(ActivityAction.UserPasswordReset);
        return this.auditWriter.transaction(audit, async (manager) => {
            const {targetUserId, actingUserId} = command.input;
            const context = await this.userManagementPolicy.resolveManagementContext(actingUserId, manager);

            const user = await this.userRepository.findById(targetUserId, DbTarget.Write, manager, 'pessimistic_write');

            if (user == null) {
                throw new NotFoundException(adminError(AdminErrorCode.USER_NOT_FOUND));
            }

            audit.target(user.id, user.fspId);
            const role = (await this.roleRepository.findById(user.roleId, DbTarget.Write, manager))!;

            this.userManagementPolicy.assertCanManageTargetRole(context, user, role);

            const tempPassword = this.tempPasswordService.generate();
            const passwordHash = await this.passwordService.hash(tempPassword);

            const before = {mustChangePassword: user.mustChangePassword};
            await this.userRepository.updatePasswordHash(user.id, passwordHash, true, manager);
            await this.refreshTokenRepository.revokeAllForUser(user.id, manager);
            await this.userRepository.invalidateTokens(user.id, manager);

            const refreshed = (await this.userRepository.findById(user.id, DbTarget.Write, manager))!;
            await this.auditWriter.insert(audit, {
                outcome: 'SUCCESS',
                changes: {before, after: {mustChangePassword: refreshed.mustChangePassword}, redactedFields: ['password']},
            }, manager);

            return new ResetUserPasswordCommand.Output(refreshed, role, tempPassword);
        });
    }
}