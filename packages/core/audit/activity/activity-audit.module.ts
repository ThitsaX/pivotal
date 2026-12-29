// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';
import {
    PIVOTAL_DB_READ_CONNECTION_NAME,
    PIVOTAL_DB_WRITE_CONNECTION_NAME,
} from '../domain/repository/pivotal-connection-name';
import {ActivityAuditEvent} from './activity-audit-event.entity';
import {ActivityAuditRepository} from './activity-audit.repository';
import {ActivityAuditWriter} from './activity-audit-writer';

@Module({
    imports: [
        TypeOrmModule.forFeature([ActivityAuditEvent], PIVOTAL_DB_WRITE_CONNECTION_NAME),
        TypeOrmModule.forFeature([ActivityAuditEvent], PIVOTAL_DB_READ_CONNECTION_NAME),
    ],
    providers: [ActivityAuditWriter, ActivityAuditRepository],
    exports: [ActivityAuditWriter, ActivityAuditRepository],
})
export class ActivityAuditModule {
}
