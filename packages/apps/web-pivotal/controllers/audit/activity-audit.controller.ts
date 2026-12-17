// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Controller, ForbiddenException, Get, NotFoundException, Param, Query, UnauthorizedException} from '@nestjs/common';
import {Type} from 'class-transformer';
import {IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min} from 'class-validator';
import {
    ActivityAction,
    activityActor,
    ActivityAuditFilters,
    ActivityAuditRepository,
    ActivityAuditScope,
    ActivityOutcome,
    activityOutcomes,
    ACTIVITY_AUDIT_HUB,
} from '@core/audit/activity';
import {
    AccessTokenClaims,
    authError,
    AuthErrorCode,
    PermissionKey,
    RequiresPermission,
    RolePermissionRepository,
    RoleRepository,
    UserRepository,
} from '@core/auth/domain';
import {DbTarget} from '@shared/typeorm';
import {AuthUser} from '../../decorators';

class ActivityAuditQuery implements ActivityAuditFilters {
    @IsOptional() @IsString() @MaxLength(27)
    from?: string;

    @IsOptional() @IsString() @MaxLength(27)
    to?: string;

    @IsOptional() @IsString() @MaxLength(256)
    cursor?: string;

    @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
    limit?: number;

    @IsOptional() @IsIn(Object.values(ActivityAction))
    actionCode?: ActivityAction;

    @IsOptional() @IsString() @MaxLength(64)
    resourceType?: string;

    @IsOptional() @IsString() @MaxLength(128)
    resourceId?: string;

    @IsOptional() @IsIn(activityOutcomes)
    outcome?: ActivityOutcome;

    @IsOptional() @IsString() @MaxLength(19)
    actorUserId?: string;

    @IsOptional() @IsString() @MaxLength(128)
    targetFspId?: string;

    @IsOptional() @IsString() @MaxLength(128)
    transferId?: string;
}

@Controller('audit/activity')
@RequiresPermission(PermissionKey.AUDIT_ACTIVITY_VIEW)
export class ActivityAuditController {
    constructor(
        private readonly audit: ActivityAuditRepository,
        private readonly users: UserRepository,
        private readonly roles: RoleRepository,
        private readonly permissions: RolePermissionRepository,
    ) {
    }

    @Get()
    async list(@AuthUser() claims: AccessTokenClaims | undefined, @Query() filters: ActivityAuditQuery) {
        return this.audit.list(await this.viewerScope(claims), filters);
    }

    @Get(':id')
    async detail(@AuthUser() claims: AccessTokenClaims | undefined, @Param('id') id: string) {
        const event = await this.audit.findById(await this.viewerScope(claims), id);
        if (event == null) {
            throw new NotFoundException({code: 'ACTIVITY_AUDIT_NOT_FOUND', message: 'Activity audit event was not found.'});
        }
        return event;
    }

    private async viewerScope(claims: AccessTokenClaims | undefined): Promise<ActivityAuditScope> {
        const user = claims == null ? null : await this.users.findById(claims.sub, DbTarget.Write);
        if (claims != null && user?.tokensInvalidatedAt != null
            && Math.floor(user.tokensInvalidatedAt.getTime() / 1000) >= claims.iat) {
            throw new UnauthorizedException(authError(AuthErrorCode.TOKEN_REVOKED));
        }
        const role = user == null ? null : await this.roles.findById(user.roleId, DbTarget.Write);
        if (user?.isActive && role != null && role.code === claims?.role && user.fspId === claims.fspId) {
            const granted = await this.permissions.findPermissionKeysByRoleId(role.id, DbTarget.Write);
            const {fspId} = activityActor(user.id, role.scope, user.fspId);
            if (granted.includes(PermissionKey.AUDIT_ACTIVITY_VIEW) && fspId != null) {
                return fspId === ACTIVITY_AUDIT_HUB ? {kind: 'hub'} : {kind: 'dfsp', fspId};
            }
        }
        throw new ForbiddenException({code: 'AUTH_FORBIDDEN', message: 'Permission denied.'});
    }
}
