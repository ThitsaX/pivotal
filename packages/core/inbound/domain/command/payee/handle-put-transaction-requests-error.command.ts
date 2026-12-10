// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ErrorInformationObject} from '@shared/fspiop';

export class HandlePutTransactionRequestsErrorCommand {
    constructor(public readonly input: HandlePutTransactionRequestsErrorCommand.Input) {
    }
}

export namespace HandlePutTransactionRequestsErrorCommand {
    export class Input {
        constructor(
            public readonly correlationId: string | null,
            public readonly payerFsp: string,
            public readonly payeeFsp: string,
            public readonly transactionRequestId: string,
            public readonly error: ErrorInformationObject,
        ) {
        }
    }

    export class Output {
    }
}
