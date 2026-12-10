// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {RequestToPayTransferRequest, RequestToPayTransferResponse} from '../dto';

export class PostRequestToPayTransferCommand {
    constructor(public readonly input: PostRequestToPayTransferCommand.Input) {
    }
}

export namespace PostRequestToPayTransferCommand {
    export class Input {
        constructor(
            public readonly source: string,
            public readonly request: RequestToPayTransferRequest,
        ) {
        }
    }

    export class Output {
        constructor(public readonly response: RequestToPayTransferResponse) {
        }
    }
}
