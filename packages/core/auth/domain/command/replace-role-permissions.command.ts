// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAuditContext} from '@core/audit/activity';
export class ReplaceRolePermissionsCommand {

    constructor(public readonly input: ReplaceRolePermissionsCommand.Input) {
    }
}

export namespace ReplaceRolePermissionsCommand {

    export class Input {
        constructor(
            public readonly roleId:         string,
            public readonly permissionKeys: string[],
            public readonly audit?: ActivityAuditContext,
        ) {
        }
    }

    export class Output {
        constructor(
            public readonly roleId:         string,
            public readonly permissionKeys: string[],
        ) {
        }
    }
}
