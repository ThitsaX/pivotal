// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject} from '@nestjs/common';
import {IQueryHandler, QueryHandler} from '@nestjs/cqrs';
import {FspiopErrors, FspiopException} from '@shared/fspiop';
import {RequestToPayAttemptRepository, RequestToPayRepository} from '../component';
import {
    RequestToPayTransferLastAttempt,
    RequestToPayTransferPayee,
    RequestToPayTransferStatusResponse,
} from '../dto';
import {
    RequestToPay,
    RequestToPayAttempt,
    RequestToPayAttemptState,
    RequestToPayRole,
    RequestToPayStatus,
} from '../model';
import {GetRequestToPayTransferQuery} from './get-request-to-pay-transfer.query';

@QueryHandler(GetRequestToPayTransferQuery)
export class GetRequestToPayTransferHandler
    implements IQueryHandler<GetRequestToPayTransferQuery, GetRequestToPayTransferQuery.Output> {

    constructor(
        @Inject(RequestToPayRepository)
        private readonly requestRepository: RequestToPayRepository,
        @Inject(RequestToPayAttemptRepository)
        private readonly attemptRepository: RequestToPayAttemptRepository,
    ) {
    }

    async execute(
        query: GetRequestToPayTransferQuery,
    ): Promise<GetRequestToPayTransferQuery.Output> {
        const {source, transactionRequestId} = query.input;
        const entity = await this.requestRepository.findByTransactionRequestId(
            source,
            transactionRequestId,
            RequestToPayRole.Payer,
        );

        if (entity == null) {
            throw new FspiopException(
                FspiopErrors.TRANSACTION_REQUEST_ID_NOT_FOUND,
                `transactionRequestId '${transactionRequestId}' was not found.`,
            );
        }

        const refreshed = await this.expireIfNeeded(entity);
        const attempt = await this.attemptRepository.findLatestByRequestToPayId(refreshed.id);

        return new GetRequestToPayTransferQuery.Output(
            GetRequestToPayTransferHandler.toResponse(refreshed, attempt),
        );
    }

    private async expireIfNeeded(entity: RequestToPay): Promise<RequestToPay> {
        if (
            entity.status === RequestToPayStatus.Open
            && entity.expiration.getTime() <= Date.now()
        ) {
            entity.status = RequestToPayStatus.Expired;
            entity.openHomeId = null;
            entity.updatedAt = new Date();
            return this.requestRepository.save(entity);
        }

        return entity;
    }

    private static toResponse(
        entity: RequestToPay,
        attempt: RequestToPayAttempt | null,
    ): RequestToPayTransferStatusResponse {
        const payee = new RequestToPayTransferPayee();
        payee.fspId = entity.payeeFspId;
        payee.displayName = entity.payeeDisplayName ?? undefined;

        const response = new RequestToPayTransferStatusResponse();
        response.transactionRequestId = entity.transactionRequestId;
        response.status = entity.status;
        response.amount = entity.amount;
        response.currency = entity.currency;
        response.expiration = entity.expiration.toISOString();
        response.note = entity.note ?? undefined;
        response.payee = payee;
        response.lastAttempt = attempt == null
            ? undefined
            : GetRequestToPayTransferHandler.toLastAttempt(entity, attempt);
        return response;
    }

    private static toLastAttempt(
        entity: RequestToPay,
        attempt: RequestToPayAttempt,
    ): RequestToPayTransferLastAttempt {
        const lastAttempt = new RequestToPayTransferLastAttempt();
        lastAttempt.transferId = attempt.transferId ?? undefined;
        lastAttempt.homeTransactionId = attempt.homeTransactionId ?? undefined;
        lastAttempt.currentState = attempt.state;
        lastAttempt.transferAmount = GetRequestToPayTransferHandler.toTransferAmount(attempt);
        lastAttempt.completedTimestamp = attempt.state === RequestToPayAttemptState.Completed
            ? entity.completedAt?.toISOString()
            : undefined;
        return lastAttempt;
    }

    private static toTransferAmount(attempt: RequestToPayAttempt): string | undefined {
        const quote = attempt.quoteJson as {transferAmount?: {amount?: string}} | null;
        const amount = quote?.transferAmount?.amount?.trim();
        return amount != null && amount.length > 0 ? amount : undefined;
    }
}
