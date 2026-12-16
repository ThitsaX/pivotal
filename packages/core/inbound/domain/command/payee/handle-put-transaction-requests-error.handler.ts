// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject, Logger} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {
    RequestToPayRepository,
    RequestToPayRole,
    RequestToPayStatus,
} from '@core/outbound/domain';
import {ErrorInformationObject, FspiopPubSubSubjects, FspiopResponsePublisher} from '@shared/fspiop';
import {HandlePutTransactionRequestsErrorCommand} from './handle-put-transaction-requests-error.command';

@CommandHandler(HandlePutTransactionRequestsErrorCommand)
export class HandlePutTransactionRequestsErrorHandler
    implements ICommandHandler<
        HandlePutTransactionRequestsErrorCommand,
        HandlePutTransactionRequestsErrorCommand.Output
    > {

    private readonly logger = new Logger(HandlePutTransactionRequestsErrorHandler.name);

    constructor(
        @Inject(FspiopResponsePublisher)
        private readonly publisher: FspiopResponsePublisher,
        @Inject(RequestToPayRepository)
        private readonly requestToPayRepository: RequestToPayRepository,
    ) {
    }

    async execute(
        command: HandlePutTransactionRequestsErrorCommand,
    ): Promise<HandlePutTransactionRequestsErrorCommand.Output> {
        const {payeeFsp, transactionRequestId, error} = command.input;

        if (error == null) {
            return new HandlePutTransactionRequestsErrorCommand.Output();
        }

        const subject = FspiopPubSubSubjects.TransactionRequests.forError(
            payeeFsp,
            transactionRequestId,
        );

        await this.publisher.publishError(subject, error);
        await this.syncPayeeFailure(payeeFsp, transactionRequestId, error);

        return new HandlePutTransactionRequestsErrorCommand.Output();
    }

    /**
     * Apply a payer /error callback to the payee row even after the create waiter
     * has timed out. Create-time errors are also applied here; the outbound waiter
     * marks the same row FAILED when it is still listening.
     */
    private async syncPayeeFailure(
        payeeFsp: string,
        transactionRequestId: string,
        error: ErrorInformationObject,
    ): Promise<void> {
        const info = error.errorInformation;
        const errorCode = info?.errorCode?.trim() ?? '';
        const errorMessage = info?.errorDescription?.trim() ?? '';
        if (errorCode.length === 0 && errorMessage.length === 0) {
            return;
        }

        const entity = await this.requestToPayRepository.findByTransactionRequestId(
            payeeFsp,
            transactionRequestId,
            RequestToPayRole.Payee,
        );

        if (entity == null) {
            this.logger.warn(
                `No payee request_to_pay for ${transactionRequestId} @ ${payeeFsp}; skipping error sync.`,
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
                `Payee request_to_pay ${transactionRequestId} already terminal (${entity.status}); ignoring error ${errorCode}.`,
            );
            return;
        }

        entity.status = RequestToPayStatus.Failed;
        entity.openHomeId = null;
        entity.errorCode = errorCode.length > 0 ? errorCode : null;
        entity.errorMessage = errorMessage.length > 0 ? errorMessage : null;
        entity.updatedAt = new Date();
        await this.requestToPayRepository.save(entity);
        this.logger.log(
            `Synced payee request_to_pay ${transactionRequestId} → FAILED (${errorCode}).`,
        );
    }
}
