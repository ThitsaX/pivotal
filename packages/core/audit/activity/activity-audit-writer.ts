// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Injectable, Logger} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {PivotalException} from '@shared/foundation';
import {EntityManager, Repository} from 'typeorm';
import {PIVOTAL_DB_WRITE_CONNECTION_NAME} from '../domain/repository/pivotal-connection-name';
import {ActivityOutcome, activityActions, activityOutcomes} from './activity-audit.actions';
import {ActivitySnapshot, activityChanges} from './activity-audit-changes';
import {ActivityAuditContext} from './activity-audit-context';
import {ActivityAuditEvent} from './activity-audit-event.entity';

export class ActivityAuditStorageError extends PivotalException {
    constructor() {
        super('ACTIVITY_AUDIT_UNAVAILABLE', 'Activity audit storage is unavailable.');
    }
}

interface ActivityResult {
    outcome: ActivityOutcome;
    errorCode?: string;
    transferId?: string;
    changes?: {
        before: ActivitySnapshot | null;
        after: ActivitySnapshot | null;
        redactedFields?: readonly string[];
    };
}

const reasons: Record<ActivityOutcome, string | null> = {
    SUCCESS: null,
    FAILURE: 'The action failed.',
    DENIED: 'The actor was not authorised to perform the action.',
    UNKNOWN: 'An external effect may have occurred. The complete outcome could not be confirmed.',
};

@Injectable()
export class ActivityAuditWriter {
    private readonly logger = new Logger(ActivityAuditWriter.name);

    constructor(
        @InjectRepository(ActivityAuditEvent, PIVOTAL_DB_WRITE_CONNECTION_NAME)
        private readonly repository: Repository<ActivityAuditEvent>,
    ) {
    }

    async transaction<T>(context: ActivityAuditContext, work: (manager: EntityManager) => Promise<T>): Promise<T> {
        let commitStarted = false;
        try {
            const result = await this.repository.manager.transaction('READ COMMITTED', async (manager) => {
                const output = await work(manager);
                commitStarted = true;
                return output;
            });
            context.recorded = true;
            return result;
        } catch (error) {
            if (commitStarted) {
                // The commit acknowledgement can be lost. A second event might contradict a committed one.
                context.recorded = true;
                this.logger.error(`Could not confirm activity audit transaction commit for ${context.action}.`);
            }
            throw error;
        }
    }

    async record(context: ActivityAuditContext, result: ActivityResult): Promise<void> {
        if (context.recorded) {
            return;
        }
        context.recorded = true;
        try {
            await this.insert(context, result);
        } catch (error) {
            if (!(error instanceof ActivityAuditStorageError)) {
                this.logger.error(`Could not prepare activity audit event for ${context.action}.`);
            }
        }
    }

    async insert(context: ActivityAuditContext, result: ActivityResult, manager?: EntityManager): Promise<string> {
        if (!Object.prototype.hasOwnProperty.call(activityActions, context.action) || !activityOutcomes.includes(result.outcome)) {
            throw new TypeError('Invalid activity audit action or outcome.');
        }
        const {changes, outcome} = result;

        try {
            const valueChanged = changes == null ? null
                : JSON.stringify(activityChanges(context.action, changes.before, changes.after, changes.redactedFields));
            const errorCode = result.errorCode;
            const inserted = await (manager ?? this.repository.manager).query(
                `INSERT INTO activity_audit_events
                    (created_at, actor_user_id, fsp_id, action_code, resource_type, resource_id,
                     target_fsp_id, outcome, reason, error_code, transfer_id, value_changed)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    new Date(),
                    context.actor?.userId ?? null,
                    context.actor?.fspId ?? null,
                    context.action,
                    activityActions[context.action].resourceType,
                    context.resourceId,
                    context.targetFspId,
                    outcome,
                    reasons[outcome],
                    outcome !== 'SUCCESS' && errorCode && /^(?:[A-Z][A-Z0-9_]{0,127}|[0-9]{4})$/.test(errorCode)
                        ? errorCode : null,
                    result.transferId ?? null,
                    valueChanged,
                ],
            );
            const id: unknown = inserted.insertId;
            if (typeof id === 'string' && /^\d+$/.test(id)) {
                return id;
            }
            if (typeof id === 'number' && Number.isSafeInteger(id) && id > 0) {
                return String(id);
            }
            throw new Error('Unexpected generated activity audit identifier.');
        } catch {
            this.logger.error(`Could not insert activity audit event for ${context.action}.`);
            throw new ActivityAuditStorageError();
        }
    }
}
