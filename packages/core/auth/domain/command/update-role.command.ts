// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAuditContext} from '@core/audit/activity';
import {Role} from '../model';

export class UpdateRoleCommand {

    constructor(public readonly input: UpdateRoleCommand.Input) {
    }
}

export namespace UpdateRoleCommand {

    export class Input {
        constructor(
            public readonly roleId:      string,
            public readonly name?:       string,
            public readonly description?: string | null,
            public readonly audit?: ActivityAuditContext,
        ) {
        }
    }

    export class Output {
        constructor(public readonly role: Role) {
        }
    }
}
