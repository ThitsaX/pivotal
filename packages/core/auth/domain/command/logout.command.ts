// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAuditContext} from '@core/audit/activity';
export class LogoutCommand {

    constructor(public readonly input: LogoutCommand.Input) {
    }
}

export namespace LogoutCommand {

    export class Input {
        constructor(
            public readonly refreshToken: string | null,
            public readonly allDevices: boolean = false,
            public readonly audit?: ActivityAuditContext,
        ) {
        }
    }

    export class Output {
        constructor(public readonly revoked: boolean) {
        }
    }
}
