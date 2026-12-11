// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {BadRequestException, ForbiddenException, Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {Repository} from 'typeorm';
import {PIVOTAL_DB_READ_CONNECTION_NAME} from '../domain/repository/pivotal-connection-name';
import {ActivityAction, ActivityOutcome, activityActions} from './activity-audit.actions';
import {ActivityChanges} from './activity-audit-changes';
import {ACTIVITY_AUDIT_HUB} from './activity-audit-context';
import {ActivityAuditEvent} from './activity-audit-event.entity';

export type ActivityAuditScope = {kind: 'hub'} | {kind: 'dfsp'; fspId: string};

export interface ActivityAuditFilters {
    from?: string;
    to?: string;
    cursor?: string;
    limit?: number;
    actionCode?: ActivityAction;
    resourceType?: string;
    resourceId?: string;
    outcome?: ActivityOutcome;
    actorUserId?: string;
    targetFspId?: string;
    transferId?: string;
}

export type ActivitySummary = Omit<ActivityAuditEvent, 'createdAt' | 'valueChanged'> & {
    createdAt: string;
    actorEmail: string | null;
};

export type ActivityDetail = ActivitySummary & {valueChanged: ActivityChanges | null};

export interface ActivityAuditPage {
    items: ActivitySummary[];
    nextCursor: string | null;
}

interface ActivityCursor {
    at: string;
    id: string;
    from: string;
    to: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_MS = 31 * DAY_MS;
const MAX_PAGE_SIZE = 100;

const dfspActions = Object.entries(activityActions)
    .filter(([, definition]) => definition.dfspVisible)
    .map(([action]) => action);

const filterColumns = {
    actionCode: 'action_code',
    resourceType: 'resource_type',
    resourceId: 'resource_id',
    outcome: 'outcome',
    targetFspId: 'target_fsp_id',
    transferId: 'transfer_id',
} as const;

function invalidQuery(): BadRequestException {
    return new BadRequestException({
        code: 'ACTIVITY_AUDIT_QUERY_INVALID',
        message: 'Supply valid activity filters and a UTC time range of at most 31 days.',
    });
}

export function isActivityAuditId(value: unknown): value is string {
    return typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;
}

function utcTimestamp(value: unknown): string {
    if (typeof value !== 'string') {
        throw invalidQuery();
    }
    const match = /^([1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?Z$/.exec(value);
    if (match == null) {
        throw invalidQuery();
    }
    const fraction = (match[2] ?? '').padEnd(6, '0');
    const millis = `${match[1]}.${fraction.slice(0, 3)}Z`;
    const date = new Date(millis);
    if (Number.isNaN(date.getTime()) || date.toISOString() !== millis) {
        throw invalidQuery();
    }
    return `${match[1]}.${fraction}Z`;
}

function sqlTimestamp(value: string): string {
    return value.replace('T', ' ').slice(0, -1);
}

function decodeCursor(value: string): ActivityCursor {
    if (!/^[\w-]{1,256}$/.test(value)) {
        throw invalidQuery();
    }
    try {
        const {at, id, from, to} = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as ActivityCursor;
        if (!isActivityAuditId(id)) {
            throw invalidQuery();
        }
        return {id, at: utcTimestamp(at), from: utcTimestamp(from), to: utcTimestamp(to)};
    } catch {
        throw invalidQuery();
    }
}

@Injectable()
export class ActivityAuditRepository {
    constructor(
        @InjectRepository(ActivityAuditEvent, PIVOTAL_DB_READ_CONNECTION_NAME)
        private readonly repository: Repository<ActivityAuditEvent>,
    ) {
    }

    async list(scope: ActivityAuditScope, filters: ActivityAuditFilters): Promise<ActivityAuditPage> {
        if (scope.kind === 'dfsp' && filters.targetFspId !== undefined && filters.targetFspId !== scope.fspId) {
            throw new ForbiddenException({
                code: 'AUTH_FSP_SCOPE_VIOLATION',
                message: 'The affected FSP must match the caller’s FSP.',
            });
        }

        const cursor = filters.cursor === undefined ? undefined : decodeCursor(filters.cursor);
        const to = utcTimestamp(filters.to ?? cursor?.to ?? new Date().toISOString());
        const from = utcTimestamp(filters.from ?? cursor?.from ?? new Date(Date.parse(to) - DAY_MS).toISOString());
        const limit = filters.limit ?? 20;
        if (from > to || Date.parse(to) - Date.parse(from) > MAX_RANGE_MS
            || !Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
            throw invalidQuery();
        }
        if (cursor != null && (cursor.from !== from || cursor.to !== to || cursor.at < from || cursor.at > to)) {
            throw invalidQuery();
        }

        const query = this.select(scope)
            .andWhere('e.created_at BETWEEN :from AND :to', {from: sqlTimestamp(from), to: sqlTimestamp(to)});

        for (const [filter, column] of Object.entries(filterColumns)) {
            const value = filters[filter as keyof typeof filterColumns];
            if (value !== undefined) {
                query.andWhere(`e.${column} = :${filter}`, {[filter]: value});
            }
        }
        if (filters.actorUserId !== undefined) {
            if (!isActivityAuditId(filters.actorUserId)) {
                throw invalidQuery();
            }
            query.andWhere('e.actor_user_id = CAST(:actorUserId AS SIGNED)', {actorUserId: filters.actorUserId});
        }
        if (cursor != null) {
            query.andWhere(
                '(e.created_at < :cursorAt OR (e.created_at = :cursorAt AND e.id < CAST(:cursorId AS SIGNED)))',
                {cursorAt: sqlTimestamp(cursor.at), cursorId: cursor.id},
            );
        }

        const items = await query.orderBy('e.created_at', 'DESC').addOrderBy('e.id', 'DESC')
            .limit(limit + 1).getRawMany<ActivitySummary>();
        const hasMore = items.length > limit;
        if (hasMore) {
            items.pop();
        }
        const last = items[items.length - 1];
        const nextCursor = hasMore
            ? Buffer.from(JSON.stringify({at: last.createdAt, id: last.id, from, to})).toString('base64url')
            : null;
        return {items, nextCursor};
    }

    async findById(scope: ActivityAuditScope, id: string): Promise<ActivityDetail | null> {
        if (!isActivityAuditId(id)) {
            throw invalidQuery();
        }
        const row = await this.select(scope).addSelect('e.value_changed', 'valueChanged')
            .andWhere('e.id = CAST(:id AS SIGNED)', {id}).getRawOne<ActivityDetail>();
        return row ?? null;
    }

    private select(scope: ActivityAuditScope) {
        const query = this.repository.createQueryBuilder('e')
            .leftJoin('users', 'u', 'u.id = e.actor_user_id')
            .select('CAST(e.id AS CHAR)', 'id')
            .addSelect("DATE_FORMAT(e.created_at, '%Y-%m-%dT%H:%i:%s.%fZ')", 'createdAt')
            .addSelect('CAST(e.actor_user_id AS CHAR)', 'actorUserId')
            .addSelect('u.email', 'actorEmail')
            .addSelect('e.fsp_id', 'fspId')
            .addSelect('e.action_code', 'actionCode')
            .addSelect('e.resource_type', 'resourceType')
            .addSelect('e.resource_id', 'resourceId')
            .addSelect('e.target_fsp_id', 'targetFspId')
            .addSelect('e.outcome', 'outcome')
            .addSelect('e.reason', 'reason')
            .addSelect('e.error_code', 'errorCode')
            .addSelect('e.transfer_id', 'transferId');

        if (scope.kind === 'dfsp') {
            query.where('e.target_fsp_id = :viewerFsp', {viewerFsp: scope.fspId})
                .andWhere('e.fsp_id IN (:hub, :viewerFsp)', {hub: ACTIVITY_AUDIT_HUB})
                .andWhere('e.action_code IN (:...dfspActions)', {dfspActions});
        }
        return query;
    }
}
