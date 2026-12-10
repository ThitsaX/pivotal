// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {RequestToPayResponse} from '../dto';

export class GetRequestToPayQuery {
    constructor(public readonly input: GetRequestToPayQuery.Input) {
    }
}

export namespace GetRequestToPayQuery {
    export class Input {
        constructor(
            public readonly source: string,
            public readonly transactionRequestId: string,
        ) {
        }
    }

    export class Output {
        constructor(public readonly response: RequestToPayResponse) {
        }
    }
}
