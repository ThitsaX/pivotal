// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAuditContext} from '@core/audit/activity';
export class AddSigningKeysCommand {
    constructor(public readonly input: AddSigningKeysCommand.Input) {
    }
}

export namespace AddSigningKeysCommand {

    export class Input {
        constructor(
            public readonly name: string,
            public readonly jwsPublicKey: string,
            /** Absent for a peer: a participant Pivotal verifies but never signs as. */
            public readonly jwsPrivateKey: string | undefined,
            public readonly audit?: ActivityAuditContext,
        ) {
        }
    }

    export class Output {
        constructor(public readonly participantId: string) {
        }
    }
}
