// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject, Logger, UnauthorizedException} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {ActivityAction, activityActor, ActivityAuditContext, ActivityAuditStorageError, ActivityAuditWriter} from '@core/audit/activity';
import {DbTarget} from '@shared/typeorm';
import {EntityManager} from 'typeorm';
import {authError, AuthErrorCode} from '../error';
import {RefreshToken} from '../model';
import {RefreshTokenRepository, RolePermissionRepository, RoleRepository, UserRepository} from '../repository';
import {
    AUTH_DOMAIN_REQUIRED_SETTINGS,
    AuthDomainSettings,
    PasswordService,
    TokenService,
} from '../service';
import {LoginCommand} from './login.command';

@CommandHandler(LoginCommand)
export class LoginHandler implements ICommandHandler<LoginCommand, LoginCommand.Output> {

    private static readonly LOGGER = new Logger(LoginHandler.name);

    constructor(
        @Inject(UserRepository)
        private readonly userRepository: UserRepository,
        @Inject(RoleRepository)
        private readonly roleRepository: RoleRepository,
        @Inject(RolePermissionRepository)
        private readonly rolePermissionRepository: RolePermissionRepository,
        @Inject(RefreshTokenRepository)
        private readonly refreshTokenRepository: RefreshTokenRepository,
        @Inject(PasswordService)
        private readonly passwordService: PasswordService,
        @Inject(TokenService)
        private readonly tokenService: TokenService,
        @Inject(AUTH_DOMAIN_REQUIRED_SETTINGS)
        private readonly settings: AuthDomainSettings,
        private readonly auditWriter: ActivityAuditWriter,
    ) {
    }

    async execute(command: LoginCommand): Promise<LoginCommand.Output> {

        const audit = command.input.audit ?? new ActivityAuditContext(ActivityAction.Login);
        const result = await this.auditWriter.transaction(audit, (manager) => this.login(command, audit, manager));

        // Rejected credentials may have updated the lockout counters. Return the error after commit.
        if (result instanceof UnauthorizedException) {
            throw result;
        }
        return result;
    }

    private async login(
        command: LoginCommand,
        audit: ActivityAuditContext,
        manager: EntityManager,
    ): Promise<LoginCommand.Output | UnauthorizedException> {
        const {email, password} = command.input;
        const user = await this.userRepository.findByEmail(email, DbTarget.Write, manager, 'pessimistic_write');

        if (user == null) {
            return this.reject(audit, authError(AuthErrorCode.INVALID_CREDENTIALS), manager);
        }
        if (!user.isActive) {
            return this.reject(audit, authError(AuthErrorCode.USER_INACTIVE), manager);
        }

        const now = new Date();
        if (user.lockedUntil != null && user.lockedUntil > now) {
            return this.reject(audit, this.accountLockedError(this.remainingLockoutMinutes(user.lockedUntil, now)), manager);
        }

        const before = {failedLoginAttempts: user.failedLoginAttempts, lockedUntil: user.lockedUntil};
        if (!await this.passwordService.verify(password, user.passwordHash)) {
            // Account state identifies the affected record. It does not identify the caller.
            audit.target(user.id, user.fspId);
            const attempts = before.failedLoginAttempts + 1;
            await this.userRepository.incrementFailedAttempts(user.id, manager);
            const lockoutMinutes = this.settings.loginLockoutDurationMinutes();
            let lockedUntil = before.lockedUntil;
            let error = authError(AuthErrorCode.INVALID_CREDENTIALS);
            if (attempts >= this.settings.loginLockoutThreshold()) {
                lockedUntil = new Date(Math.floor(now.getTime() / 1000) * 1000 + lockoutMinutes * 60_000);
                await this.userRepository.lockUntil(user.id, lockedUntil, manager);
                audit.action = ActivityAction.AttemptLock;
                error = this.accountLockedError(lockoutMinutes);
            }

            return this.reject(audit, error, manager, {before, after: {failedLoginAttempts: attempts, lockedUntil}});
        }

        const role = await this.roleRepository.findById(user.roleId, DbTarget.Write, manager);
        if (role == null) {
            LoginHandler.LOGGER.error('A verified login refers to a missing role.');
            audit.actor = activityActor(user.id, undefined, user.fspId);
            return this.reject(audit, authError(AuthErrorCode.UNKNOWN_ROLE), manager);
        }

        audit.actor = activityActor(user.id, role.scope, user.fspId);
        audit.target(user.id, user.fspId);
        await this.userRepository.recordSuccessfulLogin(user.id, manager);
        const permissions = await this.rolePermissionRepository.findPermissionKeysByRoleId(role.id, DbTarget.Write, manager);

        const familyId = RefreshToken.newFamilyId();
        const issued = this.tokenService.issueRefreshToken();
        const accessToken = await this.tokenService.signAccessToken({
            userId:             user.id,
            roleCode:           role.code,
            fspId:              user.fspId,
            mustChangePassword: user.mustChangePassword,
            permissions,
            sessionExpiresAt: issued.sessionExpiresAt,
        });

        const refreshTokenEntity = new RefreshToken(
            user.id,
            familyId,
            issued.hash,
            issued.expiresAt,
            issued.sessionExpiresAt,
        );
        await this.refreshTokenRepository.save(refreshTokenEntity, manager);
        await this.auditWriter.insert(audit, {
            outcome: 'SUCCESS',
            changes: {before, after: {failedLoginAttempts: 0, lockedUntil: null}},
        }, manager);

        return new LoginCommand.Output(
            accessToken,
            issued.plaintext,
            issued.expiresAt,
            {
                id:                 user.id,
                email:              user.email,
                roleCode:           role.code,
                fspId:              user.fspId,
                mustChangePassword: user.mustChangePassword,
            },
            permissions,
            issued.sessionExpiresAt,
            familyId,
        );
    }

    private async reject(
        audit: ActivityAuditContext,
        error: {code: string; message: string},
        manager: EntityManager,
        changes?: {
            before: {failedLoginAttempts: number; lockedUntil: Date | null};
            after: {failedLoginAttempts: number; lockedUntil: Date | null};
        },
    ): Promise<UnauthorizedException> {
        const rejection = new UnauthorizedException(error);
        try {
            await this.auditWriter.insert(audit, {outcome: 'FAILURE', errorCode: error.code, changes}, manager);
            return rejection;
        } catch (error) {
            if (!(error instanceof ActivityAuditStorageError)) {
                throw error;
            }
            // Roll back any counter updates and preserve the original authentication response.
            audit.recorded = true;
            throw rejection;
        }
    }

    private accountLockedError(lockoutMinutes: number): {code: string; message: string} {

        const unit = lockoutMinutes === 1 ? 'minute' : 'minutes';

        return {
            code:    AuthErrorCode.ACCOUNT_LOCKED,
            message: `Your account has been temporarily locked due to multiple failed login attempts. Please try again after ${lockoutMinutes} ${unit} or contact your administrator.`,
        };
    }

    private remainingLockoutMinutes(lockedUntil: Date, now: Date): number {

        return Math.max(1, Math.ceil((lockedUntil.getTime() - now.getTime()) / 60_000));
    }
}
