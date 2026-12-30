// SPDX-License-Identifier: Apache-2.0
import {
    BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Inject, Param,
    Post, Query, Res, UploadedFiles, UseInterceptors,
} from '@nestjs/common';
import {QueryBus} from '@nestjs/cqrs';
import {ListCentralLedgerParticipantsQuery} from '@core/participant/domain';
import {FilesInterceptor} from '@nestjs/platform-express';
import {
    DisputeAction, DisputeActionInput, DisputeActor, DisputeEvidence, DisputeRepository, DisputeResolution,
    DisputeStatus, DisputeType, FindTransactionsQuery, TransactionReportGenerator, TransactionRepository,
} from '@core/audit/domain';
import {AccessTokenClaims, PermissionKey, RequiresAnyPermission, UserRepository} from '@core/auth/domain';
import {DbTarget} from '@shared/typeorm';
import {Type} from 'class-transformer';
import {ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsEnum, IsInt, IsOptional, IsString, Length, MaxLength, Min} from 'class-validator';
import type {Response} from 'express';
import {AuthUser} from '../../decorators';
import {QueryParamsUtil} from '../query-params.util';
import {DisputeQueueQueryParams, readDisputeQueueCriteria} from './dispute-query-params';

const MAX_FILES = 5;
const VIEW = [PermissionKey.DISPUTE_VIEW, PermissionKey.DISPUTE_HUB_VIEW];
const canViewQueue = (claims: AccessTokenClaims) => claims.permissions.includes(
    claims.fspId == null ? PermissionKey.DISPUTE_HUB_VIEW : PermissionKey.DISPUTE_VIEW,
);

class ExportBody {
    @IsOptional()
    @IsArray()
    @ArrayMinSize(1)
    @ArrayMaxSize(50)
    @ArrayUnique()
    @IsString({each: true})
    @Length(1, 128, {each: true})
    transferIds?: string[];

    @IsString()
    @MaxLength(100)
    timeZone!: string;
}
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const PAGE_SIZE = 50;

class DisputeActionBody implements DisputeActionInput {
    @IsEnum(DisputeAction)
    action!: DisputeAction;

    @Type(() => Number)
    @IsInt()
    @Min(0)
    version!: number;

    @IsOptional()
    @IsEnum(DisputeType)
    type?: DisputeType;

    @IsOptional()
    @IsEnum(DisputeResolution)
    resolution?: DisputeResolution;

    @IsOptional()
    @IsString()
    @MaxLength(500)
    note?: string;
}

class BatchBody extends DisputeActionBody {
    @IsString()
    @MaxLength(12000)
    selection!: string;
}

interface UploadedEvidence {
    originalname: string;
    buffer: Buffer;
}

const EVIDENCE_SIGNATURES = [
    {bytes: Buffer.from('89504e470d0a1a0a', 'hex'), contentType: 'image/png'},
    {bytes: Buffer.from('ffd8ff', 'hex'), contentType: 'image/jpeg'},
    {bytes: Buffer.from('%PDF-'), contentType: 'application/pdf'},
];

function readEvidence(file: UploadedEvidence): DisputeEvidence {
    const {buffer} = file;
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8').split(/[\\/]/).pop()?.trim();
    if (!name || name.length > 255 || /[\x00-\x1f\x7f]/.test(name) || buffer.length === 0) {
        throw new BadRequestException('Evidence must contain data and have a valid file name.');
    }
    const signature = EVIDENCE_SIGNATURES.find(({bytes}) => buffer.subarray(0, bytes.length).equals(bytes));
    const extension = name.split('.').pop()?.toLowerCase();
    const types: Record<string, string> = {png: 'image/png', jpeg: 'image/jpeg', jpg: 'image/jpeg', pdf: 'application/pdf'};
    if (!signature || types[extension ?? ''] !== signature.contentType) {
        throw new BadRequestException('Only PNG, JPG or PDF files can be attached.');
    }
    return {name, contentType: signature.contentType, content: buffer};
}

const uploads = FilesInterceptor('evidence', MAX_FILES, {
    limits: {fileSize: MAX_FILE_SIZE, files: MAX_FILES, fields: 8, fieldSize: 32 * 1024},
});

@Controller('audit/disputes')
export class DisputesAuditController {

    constructor(
        @Inject(DisputeRepository) private readonly disputes: DisputeRepository,
        @Inject(TransactionRepository) private readonly transactions: TransactionRepository,
        @Inject(QueryBus) private readonly bus: QueryBus,
        @Inject(UserRepository) private readonly users: UserRepository,
    ) {}

    @Get()
    @RequiresAnyPermission(...VIEW)
    async list(
        @AuthUser() claims: AccessTokenClaims,
        @Query() query: DisputeQueueQueryParams,
        @Query('cursor') token?: string,
        @Query('direction') direction?: string,
    ) {
        if (!canViewQueue(claims)) throw new ForbiddenException();
        const criteria = readDisputeQueueCriteria(query, claims.fspId, 'open');
        const position = QueryParamsUtil.toEnum(
            direction, FindTransactionsQuery.Cursor.Position, FindTransactionsQuery.Cursor.Position.First, 'direction',
        );
        const cursor = new FindTransactionsQuery.Cursor(position, token, PAGE_SIZE);
        const scope = claims.fspId == null ? undefined : new FindTransactionsQuery.AccessScope(claims.fspId);
        const page = await this.transactions.find(criteria, cursor, this.order(criteria), scope, DbTarget.Write);
        return {...page, records: await this.disputes.queueDetails(page.records, DisputesAuditController.actor(claims))};
    }

    private order(criteria: FindTransactionsQuery.Criteria) {
        const stages = criteria.disputeFilters?.statuses ?? [];
        const {Column, Direction} = FindTransactionsQuery.Order;
        const approvals = [DisputeStatus.ResolutionApproval, DisputeStatus.DebitCancelApproval];
        if (stages.length === 1 && approvals.includes(stages[0])) {
            return new FindTransactionsQuery.Order(Column.DisputeWaitingAt, Direction.Asc);
        }
        return new FindTransactionsQuery.Order();
    }

    @Get('status-counts')
    @RequiresAnyPermission(...VIEW)
    async statusCounts(@AuthUser() claims: AccessTokenClaims, @Query() query: DisputeQueueQueryParams) {
        if (!canViewQueue(claims)) throw new ForbiddenException();
        const criteria = readDisputeQueueCriteria(query, claims.fspId, 'all');
        const scope = claims.fspId == null ? undefined : new FindTransactionsQuery.AccessScope(claims.fspId);
        return this.transactions.countDisputesByStatus(criteria, scope);
    }

    @Post('export/list')
    @RequiresAnyPermission(...VIEW)
    async exportList(
        @AuthUser() claims: AccessTokenClaims, @Query() query: DisputeQueueQueryParams,
        @Body() body: ExportBody, @Res() response: Response,
    ) {
        if (!canViewQueue(claims)) throw new ForbiddenException();
        const criteria = readDisputeQueueCriteria(query, claims.fspId, 'open');
        criteria.disputeFilters!.transferIds = body.transferIds;
        const scope = claims.fspId == null ? undefined : new FindTransactionsQuery.AccessScope(claims.fspId);
        const actor = DisputesAuditController.actor(claims);
        let format: Intl.DateTimeFormat;
        try {
            format = new Intl.DateTimeFormat('en-GB', {dateStyle: 'medium', timeStyle: 'short', timeZone: body.timeZone});
        } catch {
            throw new BadRequestException('Invalid time zone.');
        }
        const participants: ListCentralLedgerParticipantsQuery.Output = await this.bus.execute(
            new ListCentralLedgerParticipantsQuery(),
        ).catch(() => []);
        const names = new Map(participants.map((p) => [p.name, p.description || p.name]));
        const author = (who: {actorName: string | null; actorFspId: string | null} | null) => !who ? null
            : who.actorName ?? (who.actorFspId ? (names.get(who.actorFspId) ?? who.actorFspId) + ' User' : 'Hub Operator');
        const timestamp = (value: unknown) => value ? format.format(new Date(String(value))) : null;
        const cells: unknown[][] = [[
            'Transfer ID', 'Initiated Timestamp', 'Payer DFSP', 'Payee DFSP', 'Amount', 'Currency', 'Payer Fee', 'Payee Fee', 'Dispute type',
            'Source', 'Resolution status', 'Resolution', 'Task Owner', 'Payee Dispute', 'Payer Dispute',
            'Submitted by', 'Submitted at',
            'Evidence files', 'Resolved at', 'Resolved by', 'Comments', 'Change log',
        ]];
        let cursor = new FindTransactionsQuery.Cursor(FindTransactionsQuery.Cursor.Position.First, undefined, 500);
        for (;;) {
            const page = await this.transactions.find(criteria, cursor, this.order(criteria), scope, DbTarget.Write);
            const details = await this.disputes.queueDetails(page.records, actor);
            for (const [index, entry] of details.entries()) {
                const row = page.records[index];
                const owner = row.disputeOwner as {fspId: string | null} | null;
                cells.push([
                    row.correlationId, timestamp(row.transactionStartAt), row.payerFsp, row.payeeFsp,
                    row.transferAmount, row.transferCurrency, row.payerFee, row.payeeFee, row.disputeType,
                    entry.reportedBy ? 'Reported by ' + entry.reportedBy : 'Possible dispute',
                    row.disputeResolutionStatus, row.disputeResolution, owner ? owner.fspId ?? 'Hub Operator' : null,
                    row.payeeDispute, row.payerDispute, author(entry.submittedBy), timestamp(entry.submittedAt),
                    entry.evidenceCount, timestamp(row.disputeResolvedAt),
                    author(entry.resolvedBy), entry.commentCount, entry.historyCount,
                ]);
            }
            if (cells.length > 1048576) throw new BadRequestException('Too many rows for Excel. Narrow the search.');
            if (!page.pageInfo.hasNext || !page.pageInfo.endCursor) break;
            cursor = new FindTransactionsQuery.Cursor(FindTransactionsQuery.Cursor.Position.Next, page.pageInfo.endCursor, 500);
        }
        response.attachment('Disputes.xlsx').send(TransactionReportGenerator.spreadsheet(cells));
    }

    @Get(':transferId')
    @RequiresAnyPermission(...VIEW, PermissionKey.AUDIT_TRANSACTIONS_VIEW)
    async get(
        @Param('transferId') transferId: string,
        @AuthUser() claims: AccessTokenClaims,
    ): ReturnType<DisputeRepository['get']> {
        return this.disputes.get(transferId, DisputesAuditController.actor(claims));
    }

    @Post('batch/actions')
    @RequiresAnyPermission(...VIEW)
    @UseInterceptors(uploads)
    async batch(
        @AuthUser() claims: AccessTokenClaims, @Body() body: BatchBody, @UploadedFiles() files?: UploadedEvidence[],
    ) {
        if (!canViewQueue(claims)) throw new ForbiddenException();
        let rows: Array<{transferId: string; version: number}>;
        try {
            rows = JSON.parse(body.selection);
        } catch {
            throw new BadRequestException('Invalid selection.');
        }
        if (!Array.isArray(rows) || !rows.length || rows.length > PAGE_SIZE
            || rows.some((row) => typeof row?.transferId !== 'string' || !row.transferId || row.transferId.length > 128
                || !Number.isSafeInteger(row.version) || row.version < 0)
            || new Set(rows.map((row) => row.transferId)).size !== rows.length
            || ![DisputeAction.Approve, DisputeAction.Reject, DisputeAction.SubmitResolution,
                DisputeAction.SubmitDebitCancel].includes(body.action)) {
            throw new BadRequestException('Invalid dispute action or selection.');
        }
        const actor = DisputesAuditController.actor(claims);
        actor.email = (await this.users.findById(claims.sub, DbTarget.Write))?.email;
        return this.disputes.applyBatch(rows, actor, body, (files ?? []).map(readEvidence), true);
    }

    @Post(':transferId')
    @HttpCode(204)
    @RequiresAnyPermission(...VIEW, PermissionKey.AUDIT_TRANSACTIONS_VIEW)
    @UseInterceptors(uploads)
    async apply(
        @Param('transferId') transferId: string,
        @AuthUser() claims: AccessTokenClaims,
        @Body() body: DisputeActionBody,
        @UploadedFiles() files?: UploadedEvidence[],
    ): Promise<void> {
        const actor = DisputesAuditController.actor(claims);
        if (!canViewQueue(claims)) throw new ForbiddenException();
        actor.email = (await this.users.findById(claims.sub, DbTarget.Write))?.email;
        await this.disputes.apply(transferId, actor, body, (files ?? []).map(readEvidence));
    }

    @Get(':transferId/evidence/:evidenceId')
    @RequiresAnyPermission(...VIEW, PermissionKey.AUDIT_TRANSACTIONS_VIEW)
    async evidence(
        @Param('transferId') transferId: string,
        @Param('evidenceId') evidenceId: string,
        @AuthUser() claims: AccessTokenClaims,
        @Res() response: Response,
    ): Promise<void> {
        if (!/^\d{1,19}$/.test(evidenceId)) {
            throw new BadRequestException('Invalid evidence ID.');
        }
        const file = await this.disputes.download(transferId, evidenceId, DisputesAuditController.actor(claims));
        response.setHeader('Cache-Control', 'private, no-store');
        response.setHeader('X-Content-Type-Options', 'nosniff');
        response.attachment(file.name).type(file.contentType).send(file.content);
    }

    private static actor(claims: AccessTokenClaims): DisputeActor {
        return {
            id: claims.sub,
            fspId: claims.fspId,
            role: claims.role,
            grants: claims.permissions,
            maker: claims.permissions.includes(PermissionKey.AUDIT_DISPUTES_MAKE),
            checker: claims.permissions.includes(PermissionKey.AUDIT_DISPUTES_CHECK),
        };
    }
}
