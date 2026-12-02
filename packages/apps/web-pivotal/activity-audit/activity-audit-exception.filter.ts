// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ArgumentsHost, Catch, ExceptionFilter, HttpStatus} from '@nestjs/common';
import {ActivityAuditStorageError, ActivityAuditWriter} from '@core/audit/activity';
import {PivotalExceptionFilter} from '@shared/foundation';
import type {Request} from 'express';

@Catch()
export class ActivityAuditExceptionFilter implements ExceptionFilter {
    private readonly responseFilter = new PivotalExceptionFilter();

    constructor(private readonly writer: ActivityAuditWriter) {
    }

    async catch(exception: unknown, host: ArgumentsHost): Promise<void> {
        const audit = host.switchToHttp().getRequest<Request>().activityAudit;
        if (audit != null && !(exception instanceof ActivityAuditStorageError)) {
            const {status, body} = PivotalExceptionFilter.translate(exception);
            await this.writer.record(audit, {
                outcome: audit.remoteEffectPossible ? 'UNKNOWN'
                    : status === HttpStatus.FORBIDDEN && audit.externalErrorCode == null ? 'DENIED' : 'FAILURE',
                errorCode: audit.externalErrorCode ?? body.code,
            });
        }

        this.responseFilter.catch(exception, host, audit == null);
    }
}
