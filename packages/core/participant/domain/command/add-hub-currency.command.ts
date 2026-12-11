// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAuditContext} from '@core/audit/activity';
import {FspiopCurrency} from '@shared/fspiop';

export class AddHubCurrencyCommand {
    constructor(public readonly input: AddHubCurrencyCommand.Input) {
    }
}

export namespace AddHubCurrencyCommand {

    export class Input {
        constructor(
            public readonly currency: FspiopCurrency,
            public readonly audit?: ActivityAuditContext,
        ) {
        }
    }

    export class Output {
        constructor(
            public readonly currency: FspiopCurrency,
        ) {
        }
    }
}
