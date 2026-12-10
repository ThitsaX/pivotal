// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {RequestToPayTransferStatusResponse} from '../dto';

export class GetRequestToPayTransferQuery {
    constructor(public readonly input: GetRequestToPayTransferQuery.Input) {
    }
}

export namespace GetRequestToPayTransferQuery {
    export class Input {
        constructor(
            public readonly source: string,
            public readonly transactionRequestId: string,
        ) {
        }
    }

    export class Output {
        constructor(public readonly response: RequestToPayTransferStatusResponse) {
        }
    }
}
