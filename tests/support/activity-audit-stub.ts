// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAuditContext, ActivityAuditWriter} from '@core/audit/activity';
import {EntityManager} from 'typeorm';

export function withMockTransaction<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return work({} as EntityManager);
}

export const auditWriterStub = {
    async transaction<T>(audit: ActivityAuditContext, work: (manager: EntityManager) => Promise<T>): Promise<T> {
        const output = await withMockTransaction(work);
        audit.recorded = true;
        return output;
    },
    async insert(): Promise<string> {
        return '1';
    },
    async record(): Promise<void> {
        return;
    },
} as unknown as ActivityAuditWriter;
