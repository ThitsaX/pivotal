// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAuditContext} from '@core/audit/activity';
import {Role, User} from '../model';

export class CreateUserCommand {

    constructor(public readonly input: CreateUserCommand.Input) {
    }
}

export namespace CreateUserCommand {

    export class Input {
        constructor(
            public readonly actingUserId: string,
            public readonly email:        string,
            public readonly roleId:       string,
            public readonly fspId:        string | null,
            public readonly audit?: ActivityAuditContext,
        ) {
        }
    }

    export class Output {
        constructor(
            public readonly user:         User,
            public readonly role:         Role,
            public readonly tempPassword: string,
        ) {
        }
    }
}
