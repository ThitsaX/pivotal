// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAuditContext} from '@core/audit/activity';
export class DeleteRoleCommand {

    constructor(public readonly input: DeleteRoleCommand.Input) {
    }
}

export namespace DeleteRoleCommand {

    export class Input {
        constructor(
            public readonly roleId: string,
            public readonly audit?: ActivityAuditContext,
        ) {
        }
    }

    export class Output {
        constructor(public readonly deleted: boolean) {
        }
    }
}
