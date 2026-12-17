// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import * as assert from 'node:assert/strict';
import {it} from 'node:test';
import {CommandBus, QueryBus} from '@nestjs/cqrs';
import {ActivityAction, ActivityAuditContext, ActivityAuditWriter} from '@core/audit/activity';
import {GetReportDownloadUrlQuery, S3ReportStorage} from '@core/audit/domain';
import type {Request, Response} from 'express';
import {TransactionReportsAuditController} from '../../../../packages/apps/web-pivotal/controllers/audit/transaction-reports.controller';

it('audits serving the report after retrieval and before sending bytes', async () => {
    const calls: string[] = [];
    const context = new ActivityAuditContext(ActivityAction.ReportDownload);
    const request = {headers: {}, get: () => undefined, activityAudit: context} as unknown as Request;
    const response = {
        setHeader: () => undefined,
        send: () => calls.push('sent'),
    } as unknown as Response;
    const controller = new TransactionReportsAuditController(
        {} as CommandBus,
        {execute: () => new GetReportDownloadUrlQuery.Output('1', true, 'READY', null, 'file.zip', null, 'orange')} as unknown as QueryBus,
        {download: async () => {
            calls.push('retrieved');
            return {bytes: Buffer.from('archive'), contentType: 'application/zip'};
        }} as unknown as S3ReportStorage,
        {record: async (audit: ActivityAuditContext) => {
            assert.equal(audit.action, ActivityAction.ReportDownload);
            assert.equal(audit.resourceId, '1');
            assert.equal(audit.targetFspId, 'orange');
            calls.push('audited');
        }} as unknown as ActivityAuditWriter,
    );

    await controller.downloadReport(undefined, '1', request, response);
    assert.deepEqual(calls, ['retrieved', 'audited', 'sent']);
});
