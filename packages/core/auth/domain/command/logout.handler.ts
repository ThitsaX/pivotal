// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {ActivityAction, activityActor, ActivityAuditContext, ActivityAuditWriter} from '@core/audit/activity';
import {DbTarget} from '@shared/typeorm';
import {RefreshTokenRepository, RoleRepository, UserRepository} from '../repository';
import {TokenService} from '../service';
import {LogoutCommand} from './logout.command';

@CommandHandler(LogoutCommand)
export class LogoutHandler implements ICommandHandler<LogoutCommand, LogoutCommand.Output> {

    constructor(
        private readonly refreshTokenRepository: RefreshTokenRepository,
        private readonly userRepository: UserRepository,
        private readonly roleRepository: RoleRepository,
        private readonly auditWriter: ActivityAuditWriter,
    ) {
    }

    async execute(command: LogoutCommand): Promise<LogoutCommand.Output> {
        const {refreshToken, allDevices} = command.input;
        const audit = command.input.audit ?? new ActivityAuditContext(ActivityAction.Logout);

        if (refreshToken == null) {
            await this.auditWriter.record(audit, {outcome: 'SUCCESS', changes: {before: {}, after: {}}});
            return new LogoutCommand.Output(false);
        }

        const tokenHash = TokenService.hashRefreshToken(refreshToken);
        return this.auditWriter.transaction(audit, async (manager) => {
            const token = await this.refreshTokenRepository.findByTokenHash(tokenHash, DbTarget.Write, manager);
            // Other session mutations lock the user before touching refresh tokens.
            const user = token == null ? null : await this.userRepository
                .findById(token.userId, DbTarget.Write, manager, 'pessimistic_write');
            const existing = token == null ? null : await this.refreshTokenRepository
                .findByTokenHash(tokenHash, DbTarget.Write, manager, 'pessimistic_write');

            if (existing != null) {
                audit.target(allDevices ? null : existing.familyId, user?.fspId ?? null);
                const now = new Date();
                if (user?.isActive && existing.revokedAt == null && existing.expiresAt > now
                    && existing.sessionExpiresAt != null && existing.sessionExpiresAt > now) {
                    const role = await this.roleRepository.findById(user.roleId, DbTarget.Write, manager);
                    audit.actor = activityActor(user.id, role?.scope, user.fspId);
                }

                if (allDevices) {
                    await this.refreshTokenRepository.revokeAllForUser(existing.userId, manager);
                } else if (existing.revokedAt == null) {
                    await this.refreshTokenRepository.markRevoked(existing.id, null, manager);
                }
            }

            await this.auditWriter.insert(audit, {outcome: 'SUCCESS', changes: {before: {}, after: {}}}, manager);
            return new LogoutCommand.Output(existing != null);
        });
    }
}
