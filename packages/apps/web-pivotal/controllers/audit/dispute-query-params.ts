// SPDX-License-Identifier: Apache-2.0
import {BadRequestException} from '@nestjs/common';
import {DisputeResolution, DisputeStatus, DisputeType, FindTransactionsQuery} from '@core/audit/domain';
import {QueryParamsUtil} from '../query-params.util';

export interface DisputeQueryParams {
    payeeDispute?: string;
    payerDispute?: string;
    disputeResolutionStatus?: string;
    disputeResolution?: string;
    disputeType?: string;
}

export interface DisputeQueueQueryParams extends DisputeQueryParams {
    participantSide?: string;
    statuses?: string;
    transferId?: string;
    payerFsp?: string;
    payeeFsp?: string;
    transactionStartAtStart?: string;
    transactionStartAtEnd?: string;
}

const PARTICIPANT_SIDES = {Payer: 'payer', Payee: 'payee'} as const;

export function readDisputeQueueCriteria(
    query: DisputeQueueQueryParams,
    fspId: string | null,
    defaultStatus: 'open' | 'all',
): FindTransactionsQuery.Criteria {
    const {participantSide, statuses, transferId, payerFsp, payeeFsp, transactionStartAtStart, transactionStartAtEnd} = query;
    for (const value of [participantSide, statuses, transferId, payerFsp, payeeFsp, transactionStartAtStart, transactionStartAtEnd]) {
        if (value !== undefined && typeof value !== 'string') {
            throw new BadRequestException('Dispute filters must each have a single value.');
        }
    }
    const side = QueryParamsUtil.toOptionalEnum(participantSide, PARTICIPANT_SIDES, 'participantSide');
    const payer = QueryParamsUtil.toOptionalString(payerFsp);
    const payee = QueryParamsUtil.toOptionalString(payeeFsp);
    if (side !== undefined && fspId == null) {
        throw new BadRequestException('A participant-side filter requires a DFSP account.');
    }
    if ((side === 'payer' && payer !== undefined && payer !== fspId)
        || (side === 'payee' && payee !== undefined && payee !== fspId)) {
        throw new BadRequestException('The participant-side filter must match your DFSP.');
    }
    const stages = QueryParamsUtil.toOptionalString(statuses)?.split(',').map((value) => {
        const stage = QueryParamsUtil.toOptionalEnum(value, DisputeStatus, 'statuses');
        if (stage === undefined) {
            throw new BadRequestException('Every dispute status must have a value.');
        }
        return stage;
    });
    const filters = readDisputeFilters(query);
    return {

        payerFsp: side === 'payer' ? fspId ?? undefined : payer,
        payeeFsp: side === 'payee' ? fspId ?? undefined : payee,
        transactionStartAt: QueryParamsUtil.toDateRange(
            transactionStartAtStart,
            transactionStartAtEnd,
            'transactionStartAtStart',
            'transactionStartAtEnd',
            (start, end) => new FindTransactionsQuery.DateRange(start, end),
        ),
        disputeFilters: {
            ...filters,
            transferContains: QueryParamsUtil.toOptionalString(transferId),
            status: filters.status ?? (stages === undefined ? defaultStatus : undefined),
            statuses: stages,
        },
    };
}

export function readDisputeFilters(query: DisputeQueryParams): FindTransactionsQuery.DisputeFilters {
    const {payeeDispute, payerDispute, disputeResolutionStatus, disputeResolution, disputeType} = query;
    for (const value of [payeeDispute, payerDispute, disputeResolutionStatus, disputeResolution, disputeType]) {
        if (value !== undefined && typeof value !== 'string') {
            throw new BadRequestException('Dispute filters must each have a single value.');
        }
    }
    return {
        payeeDispute: QueryParamsUtil.toOptionalBoolean(payeeDispute, 'payeeDispute'),
        payerDispute: QueryParamsUtil.toOptionalBoolean(payerDispute, 'payerDispute'),
        status: QueryParamsUtil.toOptionalEnum(
            disputeResolutionStatus, {...DisputeStatus, Open: 'open', All: 'all'} as const, 'disputeResolutionStatus',
        ),
        resolution: QueryParamsUtil.toOptionalEnum(disputeResolution, DisputeResolution, 'disputeResolution'),
        type: QueryParamsUtil.toOptionalEnum(disputeType, DisputeType, 'disputeType'),
    };
}
