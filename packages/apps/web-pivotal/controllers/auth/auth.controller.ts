// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAction, ActivityAuditContext} from '@core/audit/activity';
import {
    Body,
    Controller,
    HttpCode,
    HttpStatus,
    Inject,
    Post,
    Req,
    Res,
    UnauthorizedException,
} from '@nestjs/common';
import {CommandBus} from '@nestjs/cqrs';
import {
    AUTH_DOMAIN_REQUIRED_SETTINGS,
    AuthDomainSettings,
    authError,
    AuthErrorCode,
    ChangePasswordCommand,
    LoginCommand,
    LogoutCommand,
    Public,
    RefreshTokensCommand,
} from '@core/auth/domain';
import type {Request, Response} from 'express';
import {AuditAction, AuditContext} from '../../activity-audit/activity-audit-route';
import {ChangePasswordDto, LoginDto, LoginResponseDto, RefreshResponseDto, AuthUserDto} from '../../dto/auth';

const REFRESH_COOKIE_NAME = 'pivotal_refresh_token';

@Controller('auth')
export class AuthController {

    constructor(
        @Inject(CommandBus)
        private readonly commandBus: CommandBus,
        @Inject(AUTH_DOMAIN_REQUIRED_SETTINGS)
        private readonly settings: AuthDomainSettings,
    ) {
    }

    @Public()
    @Post('login')
    @AuditAction(ActivityAction.Login)
    @HttpCode(HttpStatus.OK)
    async login(
        @Body() dto: LoginDto,
        @Res({passthrough: true}) response: Response,
        @AuditContext() audit?: ActivityAuditContext,
    ): Promise<LoginResponseDto> {

        const output = await this.commandBus.execute<LoginCommand, LoginCommand.Output>(
            new LoginCommand(new LoginCommand.Input(dto.email, dto.password, audit)),
        );

        this.setRefreshCookie(response, output.refreshToken, output.refreshTokenExpiresAt);

        return new LoginResponseDto(
            output.accessToken,
            this.accessTokenExpiresIn(output.sessionExpiresAt),
            new AuthUserDto(
                output.user.id,
                output.user.email,
                output.user.roleCode,
                output.user.fspId,
            ),
            output.permissions,
            output.user.mustChangePassword,
            this.settings.sessionIdleTimeoutMinutes(),
            output.sessionExpiresAt.toISOString(),
            output.sessionId,
        );
    }

    @Public()
    @Post('refresh')
    @HttpCode(HttpStatus.OK)
    async refresh(@Req() request: Request, @Res({passthrough: true}) response: Response): Promise<RefreshResponseDto> {

        const refreshToken = this.readRefreshCookie(request);

        if (refreshToken == null) {
            throw new UnauthorizedException(authError(AuthErrorCode.INVALID_REFRESH_TOKEN));
        }

        let output: RefreshTokensCommand.Output;

        try {
            output = await this.commandBus.execute<RefreshTokensCommand, RefreshTokensCommand.Output>(
                new RefreshTokensCommand(new RefreshTokensCommand.Input(refreshToken)),
            );
        } catch (error) {
            this.clearRefreshCookie(response);
            throw error;
        }

        this.setRefreshCookie(response, output.refreshToken, output.refreshTokenExpiresAt);

        return new RefreshResponseDto(
            output.accessToken,
            this.accessTokenExpiresIn(output.sessionExpiresAt),
            output.permissions,
            output.mustChangePassword,
            this.settings.sessionIdleTimeoutMinutes(),
            output.sessionExpiresAt.toISOString(),
            output.sessionId,
        );
    }

    @Public()
    @Post('logout')
    @AuditAction(ActivityAction.Logout)
    @HttpCode(HttpStatus.NO_CONTENT)
    async logout(
        @Req() request: Request,
        @Res({passthrough: true}) response: Response,
        @AuditContext() audit?: ActivityAuditContext,
    ): Promise<void> {

        const refreshToken = this.readRefreshCookie(request);

        await this.commandBus.execute<LogoutCommand, LogoutCommand.Output>(
            new LogoutCommand(new LogoutCommand.Input(refreshToken, false, audit)),
        );

        this.clearRefreshCookie(response);
    }

    @Post('change-password')
    @AuditAction(ActivityAction.PasswordChange)
    @HttpCode(HttpStatus.NO_CONTENT)
    async changePassword(
        @Req() request: Request,
        @Res({passthrough: true}) response: Response,
        @Body() dto: ChangePasswordDto,
        @AuditContext() audit?: ActivityAuditContext,
    ): Promise<void> {

        const claims = request.authUser;

        if (claims == null) {
            throw new UnauthorizedException(authError(AuthErrorCode.INVALID_CREDENTIALS));
        }

        await this.commandBus.execute<ChangePasswordCommand, ChangePasswordCommand.Output>(
            new ChangePasswordCommand(new ChangePasswordCommand.Input(claims.sub, dto.currentPassword, dto.newPassword, audit)),
        );

        // All refresh tokens are revoked by the handler; clear the cookie too.
        this.clearRefreshCookie(response);
    }

    private accessTokenExpiresIn(deadline: Date): number {
        return Math.max(0, Math.min(this.settings.accessTokenTtlSeconds(), Math.floor((deadline.getTime() - Date.now()) / 1000)));
    }

    private readRefreshCookie(request: Request): string | null {

        const cookies = (request as Request & {cookies?: Record<string, string>}).cookies;
        const value = cookies?.[REFRESH_COOKIE_NAME];

        if (value == null || value.trim().length === 0) {
            return null;
        }

        return value;
    }

    private setRefreshCookie(response: Response, value: string, expiresAt: Date): void {

        response.cookie(REFRESH_COOKIE_NAME, value, {
            httpOnly: true,
            secure:   true,
            sameSite: 'strict',
            path:     '/auth',
            expires:  expiresAt,
        });
    }

    private clearRefreshCookie(response: Response): void {

        response.clearCookie(REFRESH_COOKIE_NAME, {
            httpOnly: true,
            secure:   true,
            sameSite: 'strict',
            path:     '/auth',
        });
    }
}
