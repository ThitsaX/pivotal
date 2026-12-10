// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {RequestToPayRequest, RequestToPayResponse} from '../dto';

export class PostRequestToPayCommand {
    constructor(public readonly input: PostRequestToPayCommand.Input) {
    }
}

export namespace PostRequestToPayCommand {
    export class Input {
        constructor(
            public readonly source: string,
            public readonly request: RequestToPayRequest,
        ) {
        }
    }

    export class Output {
        constructor(public readonly response: RequestToPayResponse) {
        }
    }
}
