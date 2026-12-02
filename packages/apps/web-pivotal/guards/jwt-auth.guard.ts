// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {ActivityAction, activityActor, ActivityAuditContext} from '@core/audit/activity';
import {DbTarget} from '@shared/typeorm';
import {
    AccessTokenClaims,
    authError,
    AuthErrorCode,
    IS_PUBLIC_KEY,
    RoleRepository,
    TokenService,
    UserRepository,
} from '@core/auth/domain';
import type {Request} from 'express';
import {ACTIVITY_AUDIT_ACTION} from '../activity-audit/activity-audit-route';

declare module 'express' {
    interface Request {
        authUser?: AccessTokenClaims;
    }
}

@Injectable()
export class JwtAuthGuard implements CanActivate {

    private static readonly BEARER_PREFIX = 'Bearer ';

    constructor(
        @Inject(TokenService)
        private readonly tokenService: TokenService,
        @Inject(UserRepository)
        private readonly userRepository: UserRepository,
        @Inject(Reflector)
        private readonly reflector: Reflector,
        private readonly roles: RoleRepository,
    ) {
    }

    async canActivate(context: ExecutionContext): Promise<boolean> {

        const request = context.switchToHttp().getRequest<Request>();
        const action = this.reflector.get<ActivityAction>(ACTIVITY_AUDIT_ACTION, context.getHandler());
        if (action != null) {
            request.activityAudit = new ActivityAuditContext(action);
        }

        const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
            context.getHandler(),
            context.getClass(),
        ]);

        if (isPublic) {
            return true;
        }

        const header = request.headers['authorization'];

        if (typeof header !== 'string' || !header.startsWith(JwtAuthGuard.BEARER_PREFIX)) {
            throw new UnauthorizedException({code: 'AUTH_MISSING_TOKEN', message: 'Missing or malformed Authorization header.'});
        }

        const token = header.slice(JwtAuthGuard.BEARER_PREFIX.length).trim();
        const claims = await this.tokenService.verifyAccessToken(token);

        if (claims == null) {
            throw new UnauthorizedException({code: 'AUTH_INVALID_TOKEN', message: 'Invalid or expired access token.'});
        }

        const user = await this.userRepository.findById(claims.sub, action == null ? DbTarget.Read : DbTarget.Write);

        if (user == null || !user.isActive) {
            throw new UnauthorizedException(authError(AuthErrorCode.USER_INACTIVE));
        }

        if (user.tokensInvalidatedAt != null
            && Math.floor(user.tokensInvalidatedAt.getTime() / 1000) >= claims.iat) {
            throw new UnauthorizedException(authError(AuthErrorCode.TOKEN_REVOKED));
        }

        request.authUser = claims;
        if (request.activityAudit != null) {
            const role = await this.roles.findById(user.roleId, DbTarget.Write);
            request.activityAudit.actor = activityActor(user.id, role?.scope, user.fspId);
        }
        return true;
    }
}
