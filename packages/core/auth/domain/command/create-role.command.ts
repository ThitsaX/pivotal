// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAuditContext} from '@core/audit/activity';
import {Role, RoleScope} from '../model';

export class CreateRoleCommand {

    constructor(public readonly input: CreateRoleCommand.Input) {
    }
}

export namespace CreateRoleCommand {

    export class Input {
        constructor(
            public readonly code:         string,
            public readonly name:         string,
            public readonly scope:        RoleScope,
            public readonly description:  string | null,
            public readonly audit?: ActivityAuditContext,
        ) {
        }
    }

    export class Output {
        constructor(public readonly role: Role) {
        }
    }
}
