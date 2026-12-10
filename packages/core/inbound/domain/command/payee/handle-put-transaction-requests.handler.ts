// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject, Logger} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {
    RequestToPayRepository,
    RequestToPayRole,
    RequestToPayStatus,
} from '@core/outbound/domain';
import {
    FspiopPubSubSubjects,
    FspiopResponsePublisher,
    TransactionRequestState,
    TransactionRequestsIDPutResponse,
} from '@shared/fspiop';
import {HandlePutTransactionRequestsCommand} from './handle-put-transaction-requests.command';

@CommandHandler(HandlePutTransactionRequestsCommand)
export class HandlePutTransactionRequestsHandler
    implements ICommandHandler<HandlePutTransactionRequestsCommand, HandlePutTransactionRequestsCommand.Output> {

    private readonly logger = new Logger(HandlePutTransactionRequestsHandler.name);

    constructor(
        @Inject(FspiopResponsePublisher)
        private readonly publisher: FspiopResponsePublisher,
        @Inject(RequestToPayRepository)
        private readonly requestToPayRepository: RequestToPayRepository,
    ) {
    }

    async execute(
        command: HandlePutTransactionRequestsCommand,
    ): Promise<HandlePutTransactionRequestsCommand.Output> {
        const {payeeFsp, transactionRequestId, response} = command.input;

        if (response == null) {
            return new HandlePutTransactionRequestsCommand.Output();
        }

        // Waiter is the payee (who POSTed the transaction request on outbound).
        const subject = FspiopPubSubSubjects.TransactionRequests.forSuccess(
            payeeFsp,
            transactionRequestId,
        );

        await this.publisher.publishSuccess<TransactionRequestsIDPutResponse>(subject, response);
        await this.syncPayeeRow(payeeFsp, transactionRequestId, response);

        return new HandlePutTransactionRequestsCommand.Output();
    }

    /**
     * Keep the payee RequestToPay row aligned with late TR callbacks
     * (payer decline → REJECTED, transfer complete → ACCEPTED/COMPLETED).
     * Create-time RECEIVED/PENDING still maps to OPEN.
     */
    private async syncPayeeRow(
        payeeFsp: string,
        transactionRequestId: string,
        response: TransactionRequestsIDPutResponse,
    ): Promise<void> {
        const entity = await this.requestToPayRepository.findByTransactionRequestId(
            payeeFsp,
            transactionRequestId,
            RequestToPayRole.Payee,
        );

        if (entity == null) {
            this.logger.warn(
                `No payee request_to_pay for ${transactionRequestId} @ ${payeeFsp}; skipping status sync.`,
            );
            return;
        }

        if (
            entity.status === RequestToPayStatus.Completed
            || entity.status === RequestToPayStatus.Rejected
            || entity.status === RequestToPayStatus.Failed
            || entity.status === RequestToPayStatus.Expired
        ) {
            this.logger.log(
                `Payee request_to_pay ${transactionRequestId} already terminal (${entity.status}); ignoring ${response.transactionRequestState}.`,
            );
            return;
        }

        entity.transactionRequestState = response.transactionRequestState;
        entity.updatedAt = new Date();

        switch (response.transactionRequestState) {
            case TransactionRequestState.Received:
            case TransactionRequestState.Pending:
                entity.status = RequestToPayStatus.Open;
                break;
            case TransactionRequestState.Rejected:
                entity.status = RequestToPayStatus.Rejected;
                entity.openHomeId = null;
                entity.reason = 'PAYER_REJECTED';
                break;
            case TransactionRequestState.Accepted:
                // Late ACCEPTED after payer transfer completes.
                entity.status = RequestToPayStatus.Completed;
                entity.openHomeId = null;
                entity.completedAt = new Date();
                if (response.transactionId != null && response.transactionId.trim() !== '') {
                    entity.completedTransferId = response.transactionId.trim();
                }
                break;
            default:
                this.logger.warn(
                    `Unhandled transactionRequestState ${response.transactionRequestState} for ${transactionRequestId}.`,
                );
                return;
        }

        await this.requestToPayRepository.save(entity);
        this.logger.log(
            `Synced payee request_to_pay ${transactionRequestId} → ${entity.status} (${response.transactionRequestState}).`,
        );
    }
}
