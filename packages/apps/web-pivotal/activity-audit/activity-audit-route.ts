// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {createParamDecorator, ExecutionContext, SetMetadata} from '@nestjs/common';
import {ActivityAction, ActivityAuditContext} from '@core/audit/activity';
import type {Request} from 'express';

declare module 'express' {
    interface Request {
        activityAudit?: ActivityAuditContext;
    }
}

export const ACTIVITY_AUDIT_ACTION = Symbol('activityAuditAction');

export const AuditAction = (action: ActivityAction) => SetMetadata(ACTIVITY_AUDIT_ACTION, action);

export const AuditContext = createParamDecorator(
    (_data: unknown, context: ExecutionContext): ActivityAuditContext | undefined =>
        context.switchToHttp().getRequest<Request>().activityAudit,
);
