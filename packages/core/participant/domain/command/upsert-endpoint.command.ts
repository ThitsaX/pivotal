// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAuditContext} from '@core/audit/activity';
export class UpsertEndpointCommand {
    constructor(public readonly input: UpsertEndpointCommand.Input) {
    }
}

export namespace UpsertEndpointCommand {

    export class Input {
        constructor(
            public readonly name: string,
            public readonly endpoint: string,
            public readonly audit?: ActivityAuditContext,
        ) {
        }
    }

    export class Output {
        constructor(public readonly participantId: string) {
        }
    }
}
