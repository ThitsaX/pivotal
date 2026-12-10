// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {RequestToPayTransferResponse} from '../dto';

export class PutRequestToPayTransferCommand {
    constructor(public readonly input: PutRequestToPayTransferCommand.Input) {
    }
}

export namespace PutRequestToPayTransferCommand {
    export class Input {
        constructor(
            public readonly source: string,
            public readonly transactionRequestId: string,
            public readonly acceptQuote: boolean,
        ) {
        }
    }

    export class Output {
        constructor(public readonly response: RequestToPayTransferResponse) {
        }
    }
}
