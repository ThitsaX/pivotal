// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {TransactionRequestsPostRequest} from '@shared/fspiop';

/**
 * Hub → Payer Pivotal: POST /transactionRequests.
 */
export class HandlePostTransactionRequestsCommand {
    constructor(public readonly input: HandlePostTransactionRequestsCommand.Input) {
    }
}

export namespace HandlePostTransactionRequestsCommand {
    export class Input {
        constructor(
            public readonly correlationId: string | null,
            public readonly payerFsp: string,
            public readonly payeeFsp: string,
            public readonly request: TransactionRequestsPostRequest,
        ) {
        }
    }

    export class Output {
    }
}
