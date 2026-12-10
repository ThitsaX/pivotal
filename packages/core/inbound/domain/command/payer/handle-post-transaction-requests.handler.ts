// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject, Logger} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {ConnectorPostTransactionRequestsPublisher} from '@core/connector/publisher';
import {
    RequestToPay,
    RequestToPayRepository,
    RequestToPayRole,
    RequestToPayStatus,
} from '@core/outbound/domain';
import {Currency, TransactionRequestsPostRequest} from '@shared/fspiop';
import {HandlePostTransactionRequestsCommand} from './handle-post-transaction-requests.command';

@CommandHandler(HandlePostTransactionRequestsCommand)
export class HandlePostTransactionRequestsHandler
    implements ICommandHandler<HandlePostTransactionRequestsCommand, HandlePostTransactionRequestsCommand.Output> {

    private readonly logger = new Logger(HandlePostTransactionRequestsHandler.name);

    constructor(
        @Inject(ConnectorPostTransactionRequestsPublisher)
        private readonly publisher: ConnectorPostTransactionRequestsPublisher,
        @Inject(RequestToPayRepository)
        private readonly requestToPayRepository: RequestToPayRepository,
    ) {
    }

    async execute(
        command: HandlePostTransactionRequestsCommand,
    ): Promise<HandlePostTransactionRequestsCommand.Output> {
        const {correlationId, payerFsp, payeeFsp, request} = command.input;
        const connectorCorrelationId = correlationId?.trim() || request.transactionRequestId;

        await this.persistPayerRow(payerFsp, payeeFsp, request);

        await this.publisher.publish(
            new ConnectorPostTransactionRequestsPublisher.Message(
                connectorCorrelationId,
                payerFsp,
                payeeFsp,
                request,
            ),
        );

        return new HandlePostTransactionRequestsCommand.Output();
    }

    private async persistPayerRow(
        payerFsp: string,
        payeeFsp: string,
        request: TransactionRequestsPostRequest,
    ): Promise<void> {
        const existing = await this.requestToPayRepository.findByTransactionRequestId(
            payerFsp,
            request.transactionRequestId,
            RequestToPayRole.Payer,
        );

        if (existing != null) {
            this.logger.log(
                `Payer request_to_pay already exists for ${request.transactionRequestId}; skipping insert.`,
            );
            return;
        }

        const now = new Date();
        const entity = new RequestToPay();
        entity.role = RequestToPayRole.Payer;
        entity.fspId = payerFsp;
        entity.homeId = null;
        entity.transactionRequestId = request.transactionRequestId;
        entity.payerFspId = request.payer.fspId?.trim() || payerFsp;
        entity.payerIdType = request.payer.partyIdType;
        entity.payerIdValue = request.payer.partyIdentifier;
        entity.payerIdSubValue = request.payer.partySubIdOrType?.trim() || null;
        entity.payeeFspId = request.payee.partyIdInfo.fspId?.trim() || payeeFsp;
        entity.payeeIdType = request.payee.partyIdInfo.partyIdType;
        entity.payeeIdValue = request.payee.partyIdInfo.partyIdentifier;
        entity.payeeDisplayName = request.payee.name?.trim() || null;
        entity.amount = request.amount.amount;
        entity.currency = request.amount.currency as Currency;
        entity.note = request.note?.trim() || null;
        entity.expiration = request.expiration != null
            ? new Date(request.expiration)
            : new Date(Date.now() + 24 * 60 * 60 * 1000);
        entity.transactionRequestState = null;
        entity.status = RequestToPayStatus.Open;
        entity.reason = null;
        entity.errorCode = null;
        entity.errorMessage = null;
        entity.requestHash = null;
        entity.openHomeId = null;
        entity.completedTransferId = null;
        entity.completedAt = null;
        entity.createdAt = now;
        entity.updatedAt = now;

        await this.requestToPayRepository.save(entity);
    }
}
