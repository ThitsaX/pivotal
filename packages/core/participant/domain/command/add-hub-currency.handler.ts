// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {ActivityAction, ActivityAuditContext, ActivityAuditWriter} from '@core/audit/activity';
import {CentralLedgerFacade} from '@shared/central-ledger';
import {AddHubCurrencyCommand} from './add-hub-currency.command';
import {trackLedgerWrites} from './participant-audit';

@CommandHandler(AddHubCurrencyCommand)
export class AddHubCurrencyHandler
    implements ICommandHandler<AddHubCurrencyCommand, AddHubCurrencyCommand.Output> {

    constructor(
        @Inject(CentralLedgerFacade)
        private readonly centralLedgerFacade: CentralLedgerFacade,
        private readonly auditWriter: ActivityAuditWriter,
    ) {
    }

    async execute(command: AddHubCurrencyCommand): Promise<AddHubCurrencyCommand.Output> {
        const audit = command.input.audit ?? new ActivityAuditContext(ActivityAction.HubCurrencyAdd);
        const {currency} = command.input;
        await this.centralLedgerFacade.addHubCurrency(currency, trackLedgerWrites(audit));
        audit.target(currency);
        await this.auditWriter.record(audit, {
            outcome: 'SUCCESS', changes: {before: null, after: {currency}},
        });

        return new AddHubCurrencyCommand.Output(command.input.currency);
    }
}
