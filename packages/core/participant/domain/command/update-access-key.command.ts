// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAuditContext} from '@core/audit/activity';
export class UpdateAccessKeyCommand {
    constructor(public readonly input: UpdateAccessKeyCommand.Input) {
    }
}

export namespace UpdateAccessKeyCommand {

    export class Input {
        constructor(
            public readonly name: string,
            public readonly accessPublicKey: string,
            public readonly audit?: ActivityAuditContext,
        ) {
        }
    }

    export class Output {
        constructor(public readonly participantId: string) {
        }
    }
}
