// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {TransactionRequestsIDPutResponse} from '@shared/fspiop';

/**
 * Hub → Payee Pivotal: PUT /transactionRequests/{id} callback (RECEIVED / REJECTED / …).
 */
export class HandlePutTransactionRequestsCommand {
    constructor(public readonly input: HandlePutTransactionRequestsCommand.Input) {
    }
}

export namespace HandlePutTransactionRequestsCommand {
    export class Input {
        constructor(
            public readonly correlationId: string | null,
            public readonly payerFsp: string,
            public readonly payeeFsp: string,
            public readonly transactionRequestId: string,
            public readonly response: TransactionRequestsIDPutResponse | null,
        ) {
        }
    }

    export class Output {
    }
}
