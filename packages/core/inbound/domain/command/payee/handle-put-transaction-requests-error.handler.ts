// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {FspiopPubSubSubjects, FspiopResponsePublisher} from '@shared/fspiop';
import {HandlePutTransactionRequestsErrorCommand} from './handle-put-transaction-requests-error.command';

@CommandHandler(HandlePutTransactionRequestsErrorCommand)
export class HandlePutTransactionRequestsErrorHandler
    implements ICommandHandler<
        HandlePutTransactionRequestsErrorCommand,
        HandlePutTransactionRequestsErrorCommand.Output
    > {

    constructor(
        @Inject(FspiopResponsePublisher)
        private readonly publisher: FspiopResponsePublisher,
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

        return new HandlePutTransactionRequestsErrorCommand.Output();
    }
}
